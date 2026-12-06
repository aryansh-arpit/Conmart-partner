from decimal import Decimal

from sqlalchemy import select

from app.engine import apply_parsed
from app.models import CatalogProduct, Order, TryOrderLine
from app.parse import ParsedOrder
from app.testshop.checkout import quote, save_test_order
from app.testshop.cities import judge_pin
from tests.conftest import login


def test_pincode_map_keeps_other_cities_closed():
    lucknow = judge_pin("226010")
    assert lucknow["status"] == "ok"
    assert lucknow["city"]["name"] == "Lucknow"
    assert judge_pin("208001")["status"] == "soon"
    assert judge_pin("110001")["status"] == "unknown"


def test_quote_uses_catalog_prices_not_a_client_amount():
    lines = [{"price_paise": 38500, "qty": 2}]
    priced = quote(lines, {"min_paise": 49900, "delivery_paise": 4900}, coupon_bps=150)
    assert priced["ok"] is True
    assert priced["subtotal"] == 77000
    assert priced["discount"] == 1155
    assert priced["total"] == 77000 - 1155 + 4900


def test_checkout_saves_a_test_order_and_skips_commission(settings):
    from app.main import create_app
    from fastapi.testclient import TestClient

    app = create_app(settings)
    with TestClient(app) as client:
        factory = app.state.session_factory
        with factory() as session:
            session.add(
                CatalogProduct(
                    product_id="cement-1",
                    sku="CEM",
                    name="ACC cement 50 kg",
                    price_sell_paise=38500,
                    store_visible=1,
                    active=1,
                    pending=0,
                    category_id="cat",
                )
            )
            session.commit()
        client.post("/try/pin", data={"pincode": "226010"}, follow_redirects=False)
        added = client.post("/try/cart/add", data={"product_id": "cement-1", "qty": "2"}, follow_redirects=False)
        assert added.status_code == 303
        page = client.get("/try/checkout")
        assert page.status_code == 200
        assert "Cash on delivery (test)" in page.text
        assert "noindex" in page.text
        placed = client.post(
            "/try/checkout",
            data={"name": "Ravi Contractor", "phone": "9876543210", "address": "14 Hazratganj site road", "coupon": "YUSUF50"},
            follow_redirects=False,
        )
        assert placed.status_code == 303
        assert placed.headers["location"].startswith("/try/done/")
        with factory() as session:
            order = session.scalar(select(Order).where(Order.source == "test"))
            assert order is not None
            assert order.external_id.startswith("TEST-")
            assert order.note == "Cash on delivery (test)"
            assert order.commission_state == "none"
            assert order.grand_total_paise == 77000 - 1155 + 4900
            lines = session.scalars(select(TryOrderLine).where(TryOrderLine.order_id == order.id)).all()
            assert lines[0].qty == 2
            parsed = ParsedOrder(
                event="order.delivered",
                order_id=order.external_id,
                status="completed",
                raw_status="6",
                coupon_code="YUSUF50",
                subtotal=Decimal("770"),
                discount=Decimal("11.55"),
                delivery_fee=Decimal("49"),
                delivery_tax=None,
                tip=None,
                grand_total=Decimal("807.45"),
                city="Lucknow",
                occurred_at=None,
            )
            result = apply_parsed(session, parsed, app.state.notifier, rate=Decimal("0.01"))
            assert result.outcome == "test_ignored"
            assert order.commission_state == "none"
        desk = login(client)
        listing = desk.get("/orders")
        assert "TEST-" in listing.text
        assert "TEST" in listing.text

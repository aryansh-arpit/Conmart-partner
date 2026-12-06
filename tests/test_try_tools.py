"""Calculator maths, quote leads, and who can open the quotes list."""

import re

import pytest
from starlette.responses import Response

from app.auth import write_session
from app.models import CatalogProduct, CategoryCache, QuoteRequest
from app.testshop.calc import concrete, kg_per_m, paint, paint_area_sqft, tiles, tmt_lengths
from app.testshop.cities import CITIES
from app.testshop.i18n import delivery_claim
from app.testshop.leads import reset_limits


def test_concrete_vectors():
    one = concrete(1, "M20", 0)
    assert one["bags_exact"] == pytest.approx(8.06, abs=0.01)
    assert one["sand_m3"] == pytest.approx(0.42, abs=0.01)
    assert one["agg_m3"] == pytest.approx(0.84, abs=0.01)
    slab = concrete(5 * 4 * 0.125, "M20", 3)
    assert slab["ordered_m3"] == pytest.approx(2.575, abs=0.001)
    assert slab["bags"] == 21
    assert slab["bags_exact"] == pytest.approx(20.76, abs=0.05)
    assert slab["sand_m3"] == pytest.approx(1.08, abs=0.02)
    assert slab["agg_m3"] == pytest.approx(2.16, abs=0.02)
    m15 = concrete(5 * 4 * 0.125, "M15", 3)
    assert m15["bags"] == 17


def test_wastage_is_applied_once():
    plain = concrete(1, "M20", 0)
    with_waste = concrete(1, "M20", 3)
    assert with_waste["ordered_m3"] == pytest.approx(plain["ordered_m3"] * 1.03, abs=0.001)
    assert with_waste["bags_exact"] == pytest.approx(plain["bags_exact"] * 1.03, abs=0.02)


def test_tmt_weight_and_column():
    assert round(kg_per_m(12), 3) == 0.889
    assert round(kg_per_m(12) * 12, 2) == 10.67
    assert round(1000 / (kg_per_m(12) * 12)) == 94
    assert round(kg_per_m(8) * 12, 2) == 4.74
    assert round(1000 / (kg_per_m(8) * 12)) == 211
    column = tmt_lengths([(16, 4 * 3.2), (8, 24)], 0)
    assert column["kg"] == pytest.approx(29.7, abs=0.2)
    plus = tmt_lengths([(16, 4 * 3.2), (8, 24)], 5)
    assert plus["kg"] == pytest.approx(31.2, abs=0.2)


def test_tiles_round_up_after_wastage():
    result = tiles(10 * 12, 10, 16, tiles_per_box=4)
    assert result["ordered_sqft"] == pytest.approx(132, abs=0.01)
    assert result["boxes"] == 9
    assert result["tiles"] == 36


def test_paint_room_and_small_opening():
    openings = [21, 16]
    area = paint_area_sqft(12, 10, 10, openings, ceiling=False)
    assert area == pytest.approx(403, abs=0.1)
    result = paint(area, 140, 2, 1)
    assert result["litres"] == pytest.approx(2.9, abs=0.05)
    assert result["tins"] == 3
    kept = paint_area_sqft(12, 10, 10, [4], ceiling=False)
    assert kept == pytest.approx(440, abs=0.1)


def test_delivery_claim_uses_the_city_row():
    lucknow = next(city for city in CITIES if city["slug"] == "lucknow")
    kanpur = next(city for city in CITIES if city["slug"] == "kanpur")
    assert delivery_claim(lucknow, "en") == "Delivery within 20 km in Lucknow"
    assert delivery_claim(kanpur, "en") == "Delivery within 15 km in Kanpur"


def _token(page) -> str:
    found = re.search(r'name="form_token" value="([^"]+)"', page.text)
    assert found
    return found.group(1)


def _sign_in(client, role: str) -> None:
    response = Response()
    write_session(response, client.app.state.settings, role=role, name="Desk")
    raw = response.headers["set-cookie"]
    token = raw.split(";", 1)[0].split("=", 1)[1]
    client.cookies.set("conmart_session", token)


def test_quote_saves_a_test_lead_and_sends_nothing(client):
    reset_limits()
    client.app.state.notifier = _Boom()
    form = client.get("/try/quote")
    assert "wa.me" not in form.text
    assert "GST invoice" in form.text
    assert "Delivery within 20 km in Lucknow" in form.text
    assert "Genuine brands" not in form.text
    saved = client.post(
        "/try/quote",
        data={
            "form_token": _token(form),
            "name": "Raju",
            "phone": "9876543210",
            "pincode": "226010",
            "items": "UltraTech cement 50 bags",
            "website": "",
        },
    )
    assert saved.status_code == 200
    assert "Nothing was sent" in saved.text
    assert "wa.me" not in saved.text
    with client.app.state.session_factory() as session:
        row = session.query(QuoteRequest).one()
        assert row.is_test == 1
        assert row.phone == "9876543210"
        assert row.city_slug == "lucknow"
        assert row.outside_area == 0
        assert row.public_id.startswith("RFQ-lucknow-")


def test_quote_file_uses_the_bill_upload_limit(client, tmp_path, monkeypatch):
    reset_limits()
    monkeypatch.setattr(client.app.state.settings, "bill_upload_dir", str(tmp_path))
    form = client.get("/try/quote")
    ok = client.post(
        "/try/quote",
        data={"form_token": _token(form), "name": "Raju", "phone": "9876543210", "pincode": "226010", "items": "Tiles 20 boxes"},
        files={"upload": ("list.pdf", b"%PDF-1.4\n", "application/pdf")},
    )
    assert ok.status_code == 200
    with client.app.state.session_factory() as session:
        row = session.query(QuoteRequest).one()
        assert row.stored_name.endswith(".pdf")
    form = client.get("/try/quote")
    big = client.post(
        "/try/quote",
        data={"form_token": _token(form), "name": "Raju", "phone": "9876543210", "pincode": "226010", "items": "More cement"},
        files={"upload": ("big.jpg", b"\xff\xd8\xff" + b"0" * (8 * 1024 * 1024), "image/jpeg")},
    )
    assert big.status_code == 400
    assert "8 MB" in big.text


def test_whatsapp_link_only_when_configured(client):
    form = client.get("/try/quote?items=cement%2050")
    assert "wa.me" not in form.text
    client.app.state.settings.whatsapp_number = "919800000000"
    form = client.get("/try/quote?items=cement 50 bags")
    assert "https://wa.me/919800000000?text=" in form.text


def test_quotes_are_for_owner_and_accounts(client):
    reset_limits()
    form = client.get("/try/quote")
    client.post(
        "/try/quote",
        data={"form_token": _token(form), "name": "Raju", "phone": "9876543210", "pincode": "226010", "items": "Paint 10 tins"},
    )
    guest = client.get("/quotes", follow_redirects=False)
    assert guest.status_code == 303
    assert guest.headers["location"].startswith("/login")
    _sign_in(client, "warehouse")
    blocked = client.get("/quotes", follow_redirects=False)
    assert blocked.status_code == 303
    assert blocked.headers["location"] == "/purchase"
    _sign_in(client, "accountant")
    page = client.get("/quotes")
    assert page.status_code == 200
    assert "TEST" in page.text
    assert "Paint 10 tins" in page.text
    _sign_in(client, "admin")
    owner = client.get("/quotes")
    assert owner.status_code == 200
    assert ">Quotes<" in owner.text or "Quotes" in owner.text


def test_calculator_page_and_cart_quantity(client):
    with client.app.state.session_factory() as session:
        session.add(CategoryCache(category_id="cement", name="Cement"))
        session.add(CategoryCache(category_id="paint", name="Paint"))
        session.add(CatalogProduct(product_id="ultra", sku="UT", name="UltraTech Cement", category_id="cement", price_sell_paise=38000, active=1, pending=0, store_visible=1))
        session.add(CatalogProduct(product_id="ambuja", sku="AM", name="Ambuja Cement", category_id="cement", price_sell_paise=37000, active=1, pending=0, store_visible=1))
        session.add(CatalogProduct(product_id="ap", sku="AP", name="Asian Paints", category_id="paint", price_sell_paise=45000, active=1, pending=0, store_visible=1))
        session.commit()
    hub = client.get("/try/calculators")
    assert hub.status_code == 200
    cement = client.get("/try/calculators/cement?length=5&width=4&thickness=0.125&unit=m&grade=M20&wastage=3&count=1")
    assert "21" in cement.text
    assert "UltraTech" in cement.text
    assert "Ambuja" in cement.text
    added = client.post("/try/calculators/cement/add", data={"product_id": "ultra", "qty": "21"}, follow_redirects=True)
    assert added.status_code == 200
    assert "21" in added.text
    tmt = client.get("/try/calculators/tmt?diameter=12&length=12&unit=m&wastage=0&count=1")
    assert "Request quote" in tmt.text
    category = client.get("/try/c/Cement")
    assert "/try/calculators/cement" in category.text
    client.app.state.settings.free_delivery_threshold_inr = None
    client.app.state.settings.delivery_fee_inr = None
    hidden = client.get("/try/cart")
    assert "free delivery" not in hidden.text.lower()
    client.app.state.settings.free_delivery_threshold_inr = 20000
    client.app.state.settings.delivery_fee_inr = 49
    shown = client.get("/try/cart")
    assert "free delivery" in shown.text.lower()
    assert "₹49" in shown.text


class _Boom:
    def __getattr__(self, name):
        raise AssertionError(name)

"""The panel HTML must not name the upstream vendor or show a webhook URL."""

import re

from sqlalchemy import select

from app.models import Order, Partner, WebhookEvent
from app.samples import order_event
from tests.conftest import login

BANNED = ("hyperzod", "webhook")

PAGES = [
    "/",
    "/partners",
    "/partners/new",
    "/orders",
    "/orders/new",
    "/payouts",
    "/events",
    "/purchase",
    "/purchase/bills/new",
    "/purchase/bills",
    "/purchase/products",
    "/purchase/suppliers",
    "/purchase/reports",
    "/purchase/ledger",
    "/purchase/reconcile",
    "/purchase/audit",
    "/purchase/stock",
    "/purchase/po",
    "/purchase/grn",
    "/purchase/godowns",
    "/staff",
]


def _assert_clean(path: str, text: str) -> None:
    lowered = text.lower()
    for word in BANNED:
        assert word not in lowered, f"{path} contains {word}"


def _csrf(client) -> str:
    page = client.get("/")
    return re.search(r'name="csrf" value="([^"]+)"', page.text).group(1)


def test_panel_pages_hide_vendor_name_and_webhook(client):
    login_page = client.get("/login")
    assert login_page.status_code == 200
    _assert_clean("/login", login_page.text)

    login(client)
    with client.app.state.session_factory() as session:
        partner_id = session.scalar(select(Partner.id).where(Partner.code == "YUSUF50"))
    for path in [*PAGES, f"/partners/{partner_id}"]:
        response = client.get(path)
        assert response.status_code == 200, path
        _assert_clean(path, response.text)

    posted = client.post(
        "/webhooks/hyperzod?secret=hook-secret",
        json=order_event("order.completed", 6, order_id=9100),
    )
    assert posted.status_code == 200
    with client.app.state.session_factory() as session:
        order_id = session.scalar(select(Order.id).where(Order.external_id == "9100"))
        event_id = session.scalar(select(WebhookEvent.id).where(WebhookEvent.order_id == "9100"))
    for path in (f"/orders/{order_id}", "/events", f"/events/{event_id}"):
        response = client.get(path)
        assert response.status_code == 200, path
        _assert_clean(path, response.text)

    client.app.state.settings.warehouse_password = "wh-pass"
    client.post("/logout", data={"csrf": _csrf(client)})
    signed = client.post(
        "/login",
        data={"password": "wh-pass", "desk": "warehouse", "name": "Raju"},
        follow_redirects=True,
    )
    assert signed.status_code == 200
    _assert_clean("/purchase", signed.text)
    for path in ("/purchase", "/purchase/grn", "/purchase/stock", "/purchase/godowns"):
        response = client.get(path)
        assert response.status_code == 200, path
        _assert_clean(path, response.text)
    for path in ("/purchase/bills", "/purchase/payments", "/purchase/ledger", "/staff"):
        blocked = client.get(path, follow_redirects=False)
        assert blocked.status_code == 303, path
        assert blocked.headers["location"].startswith("/purchase")

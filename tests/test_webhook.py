from sqlalchemy import func, select

from app.models import LedgerEntry, Message, Order, Partner, WebhookEvent
from app.money import from_paise
from app.samples import order_event, yusuf_lifecycle
from tests.conftest import login

WHEN = "2026-09-27T12:00:00.000000Z"


def _post(client, payload, secret="hook-secret"):
    return client.post(f"/webhooks/hyperzod?secret={secret}", json=payload)


def _rows(client, model):
    with client.app.state.session_factory() as session:
        return session.scalars(select(model)).all()


def test_secret_is_required_and_health_is_open(client):
    assert client.get("/health").json()["ok"] is True
    denied = client.get("/webhooks/hyperzod")
    assert denied.status_code == 401
    assert client.get("/webhooks/hyperzod?secret=hook-secret").status_code == 200
    rejected = _post(client, order_event("order.completed", 6), secret="nope")
    assert rejected.status_code == 401
    assert _rows(client, WebhookEvent) == []
    home = client.get("/", follow_redirects=False)
    assert home.status_code == 303
    assert home.headers["location"].startswith("/login")


def test_completed_order_credits_once_and_logs_dry_run_whatsapp(client):
    created = _post(client, order_event("order.created", 1, when=WHEN))
    assert created.status_code == 200
    assert created.json()["result"] == "recorded"

    first = _post(client, order_event("order.completed", 6, when=WHEN))
    body = first.json()
    assert body["result"] == "credited"
    assert body["net_value"] == "9850.00"
    assert body["commission"] == "98.50"
    assert body["balance"] == "98.50"
    assert "₹9,850" in body["message"]
    assert "₹98.50" in body["message"]
    assert "Payment Monday, 28 Sep ko UPI par." in body["message"]
    assert "YUSUF50" in body["message"]

    second = _post(client, order_event("order.completed", 6, when=WHEN))
    assert second.json()["result"] == "already_credited"
    assert second.json()["message"] is None

    with client.app.state.session_factory() as session:
        assert session.scalar(select(func.count()).select_from(WebhookEvent)) == 3
        credits = session.scalars(select(LedgerEntry)).all()
        assert len(credits) == 1
        assert credits[0].kind == "credit"
        assert credits[0].amount_paise == 9850
        order = session.scalar(select(Order))
        assert order.status == "completed"
        assert order.delivery_fee_paise == 9000
        assert from_paise(order.net_paise) == from_paise(985000)
        messages = session.scalars(select(Message)).all()
        assert len(messages) == 1
        assert messages[0].status == "dry_run"
        assert "no phone" in messages[0].detail
        partner = session.scalar(select(Partner).where(Partner.code == "YUSUF50"))
        assert partner.phone is None
        assert partner.upi_id is None
        assert partner.city == "Lucknow"


def test_lifecycle_then_cancel_reverses_once(client):
    for payload in yusuf_lifecycle(order_id=9002, when=WHEN):
        response = _post(client, payload)
        assert response.status_code == 200
    assert _post(client, order_event("order.completed", 6, order_id=9002, when=WHEN)).json()["result"] == "already_credited"
    cancelled = _post(client, order_event("order.cancelled", 7, order_id=9002, when=WHEN))
    assert cancelled.json()["result"] == "reversed"
    assert cancelled.json()["balance"] == "0.00"
    assert "adjust ho gaya" in cancelled.json()["message"]
    again = _post(client, order_event("order.cancelled", 7, order_id=9002, when=WHEN))
    assert again.json()["result"] == "already_reversed"

    with client.app.state.session_factory() as session:
        amounts = [row.amount_paise for row in session.scalars(select(LedgerEntry).order_by(LedgerEntry.id))]
        assert amounts == [9850, -9850]
        assert session.scalar(select(func.count()).select_from(Message)) == 2


def test_cancel_before_delivery_does_not_credit_and_later_delivery_does(client):
    assert _post(client, order_event("order.created", 1, order_id=9003, when=WHEN)).json()["result"] == "recorded"
    early = _post(client, order_event("order.cancelled", 7, order_id=9003, when=WHEN))
    assert early.json()["result"] == "cancelled_before_credit"
    done = _post(client, order_event("order.completed", 6, order_id=9003, when=WHEN))
    assert done.json()["result"] == "credited"
    assert done.json()["balance"] == "98.50"


def test_late_accepted_event_does_not_undo_a_credit(client):
    _post(client, order_event("order.completed", 6, order_id=9004, when=WHEN))
    late = _post(client, order_event("order.accepted", 2, order_id=9004, when=WHEN))
    assert late.json()["result"] == "ignored_status"
    with client.app.state.session_factory() as session:
        order = session.scalar(select(Order).where(Order.external_id == "9004"))
        assert order.status == "completed"
        assert order.commission_state == "credited"
        assert len(session.scalars(select(LedgerEntry)).all()) == 1


def test_unknown_code_is_stored_without_a_ledger(client):
    response = _post(client, order_event("order.completed", 6, order_id=9005, coupon="NOBODY1", when=WHEN))
    assert response.json()["result"] == "unknown_partner"
    with client.app.state.session_factory() as session:
        assert session.scalars(select(LedgerEntry)).all() == []
        order = session.scalar(select(Order).where(Order.external_id == "9005"))
        assert order.partner_id is None
        assert order.coupon_code == "NOBODY1"


def test_paused_partner_is_not_credited(client):
    login(client)
    page = client.get("/partners")
    # Yusuf is the only partner; open the detail from the list link.
    with client.app.state.session_factory() as session:
        partner = session.scalar(select(Partner).where(Partner.code == "YUSUF50"))
        partner_id = partner.id
    detail = client.get(f"/partners/{partner_id}")
    import re

    token = re.search(r'name="csrf" value="([^"]+)"', detail.text).group(1)
    saved = client.post(
        f"/partners/{partner_id}",
        data={
            "csrf": token,
            "name": "Yusuf",
            "code": "YUSUF50",
            "phone": "",
            "trade": "Electrician",
            "area": "",
            "pincode": "",
            "city": "Lucknow",
            "upi_id": "",
            "status": "paused",
        },
        follow_redirects=False,
    )
    assert saved.status_code == 303
    response = _post(client, order_event("order.completed", 6, order_id=9006, when=WHEN))
    assert response.json()["result"] == "partner_inactive"
    with client.app.state.session_factory() as session:
        assert session.scalars(select(LedgerEntry)).all() == []
    assert "Yusuf" in page.text


def test_manual_order_uses_the_same_commission_rules(client):
    import re

    login(client)
    page = client.get("/orders/new")
    token = re.search(r'name="csrf" value="([^"]+)"', page.text).group(1)
    saved = client.post(
        "/orders/new",
        data={
            "csrf": token,
            "order_id": "MANUAL-1",
            "code": "YUSUF50",
            "status": "completed",
            "subtotal": "10000",
            "discount": "150",
            "delivery_fee": "90",
            "grand_total": "",
            "occurred_on": "2026-09-27",
            "city": "Lucknow",
            "note": "Entered by hand",
        },
        follow_redirects=False,
    )
    assert saved.status_code == 303
    with client.app.state.session_factory() as session:
        order = session.scalar(select(Order).where(Order.external_id == "MANUAL-1"))
        assert order is not None
        assert order.source == "manual"
        assert order.commission_state == "credited"
        assert order.net_paise == 985000
        assert order.credited_paise == 9850


def test_header_secret_is_accepted(client):
    response = client.post(
        "/webhooks/hyperzod",
        json=order_event("order.completed", 6, order_id=9007, when=WHEN),
        headers={"X-Webhook-Secret": "hook-secret"},
    )
    assert response.status_code == 200
    assert response.json()["result"] == "credited"

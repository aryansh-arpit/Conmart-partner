import re

from sqlalchemy import select

from app.models import LedgerEntry, Message, Partner
from app.money import from_paise
from app.samples import order_event
from tests.conftest import login

WHEN = "2026-09-27T12:00:00.000000Z"


def test_mark_paid_reduces_balance_and_logs_statement(client):
    credited = client.post(
        "/webhooks/hyperzod?secret=hook-secret",
        json=order_event("order.completed", 6, when=WHEN),
    )
    assert credited.json()["result"] == "credited"
    login(client)
    page = client.get("/payouts?week=2026-09-27")
    assert page.status_code == 200
    assert "YUSUF50" in page.text
    assert "98.50" in page.text
    token = re.search(r'name="csrf" value="([^"]+)"', page.text).group(1)
    partner_id = re.search(r'name="partner_id" value="(\d+)"', page.text).group(1)
    week_start = re.search(r'name="week_start" value="([^"]+)"', page.text).group(1)
    paid = client.post(
        "/payouts/paid",
        data={"csrf": token, "partner_id": partner_id, "week_start": week_start, "amount": "98.50", "utr": "UTR123"},
        follow_redirects=False,
    )
    assert paid.status_code == 303
    with client.app.state.session_factory() as session:
        partner = session.scalar(select(Partner).where(Partner.code == "YUSUF50"))
        total = sum(row.amount_paise for row in session.scalars(select(LedgerEntry).where(LedgerEntry.partner_id == partner.id)))
        assert from_paise(total) == from_paise(0)
        statement = session.scalar(select(Message).where(Message.kind == "payout"))
        assert statement is not None
        assert statement.status == "dry_run"
        assert "Weekly Statement" in statement.body
        assert "UTR123" in statement.body
        assert "₹98.50" in statement.body
    again = client.post(
        "/payouts/paid",
        data={"csrf": token, "partner_id": partner_id, "week_start": week_start, "amount": "10", "utr": ""},
        follow_redirects=False,
    )
    assert again.status_code == 303
    assert "already" in again.headers["location"].lower() or "already" in again.headers["location"]
    csv_response = client.get("/payouts.csv?week=2026-09-27")
    assert csv_response.status_code == 200
    assert "YUSUF50" in csv_response.text
    assert "UTR123" in csv_response.text


def test_payout_cannot_exceed_balance(client):
    client.post(
        "/webhooks/hyperzod?secret=hook-secret",
        json=order_event("order.completed", 6, order_id=9100, when=WHEN),
    )
    login(client)
    page = client.get("/payouts?week=2026-09-27")
    token = re.search(r'name="csrf" value="([^"]+)"', page.text).group(1)
    partner_id = re.search(r'name="partner_id" value="(\d+)"', page.text).group(1)
    week_start = re.search(r'name="week_start" value="([^"]+)"', page.text).group(1)
    over = client.post(
        "/payouts/paid",
        data={"csrf": token, "partner_id": partner_id, "week_start": week_start, "amount": "500", "utr": ""},
        follow_redirects=False,
    )
    assert over.status_code == 303
    assert "more than" in over.headers["location"].lower() or "more" in over.headers["location"]
    with client.app.state.session_factory() as session:
        total = sum(row.amount_paise for row in session.scalars(select(LedgerEntry)))
        assert total == 9850

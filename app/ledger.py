"""Ledger writes, balances, and outbound message rows."""

from __future__ import annotations

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.messaging import Outbound
from app.models import LedgerEntry, Message
from app.money import from_paise


def balance_paise(session: Session, partner_id: int) -> int:
    value = session.scalar(
        select(func.coalesce(func.sum(LedgerEntry.amount_paise), 0)).where(
            LedgerEntry.partner_id == partner_id
        )
    )
    return int(value or 0)


def balance_rupees(session: Session, partner_id: int):
    return from_paise(balance_paise(session, partner_id))


def add_ledger(
    session: Session,
    *,
    partner_id: int,
    kind: str,
    amount_paise: int,
    idempotency_key: str,
    occurred_on: date,
    note: str,
    order_id: int | None = None,
    payout_id: int | None = None,
) -> LedgerEntry | None:
    entry = LedgerEntry(
        partner_id=partner_id,
        order_id=order_id,
        payout_id=payout_id,
        kind=kind,
        amount_paise=amount_paise,
        idempotency_key=idempotency_key,
        note=note[:300],
        occurred_on=occurred_on,
    )
    try:
        with session.begin_nested():
            session.add(entry)
            session.flush()
    except IntegrityError:
        return None
    return entry


def record_message(
    session: Session,
    notifier,
    *,
    partner_id: int | None,
    phone: str | None,
    kind: str,
    body: str,
    variables: dict,
    ref: str = "",
) -> Message:
    result = notifier.send(Outbound(phone=phone, body=body, kind=kind, variables=variables))
    row = Message(
        partner_id=partner_id,
        kind=kind,
        phone=phone or "",
        body=body,
        status=result.status,
        detail=result.detail[:1000],
        payload_json=None if result.provider_payload is None else _dump(result.provider_payload),
        ref=ref[:80],
    )
    session.add(row)
    session.flush()
    return row


def _dump(payload: dict) -> str:
    import json

    return json.dumps(payload, default=str)[:8000]

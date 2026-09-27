"""Weekly UPI payouts. Marking paid writes a negative ledger entry."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.dates import today_ist, week_label
from app.hinglish import empty_week_message, payout_message
from app.ledger import add_ledger, balance_paise, record_message
from app.messaging import template_variables
from app.models import LedgerEntry, Message, Order, Partner, Payout
from app.money import format_inr, from_paise, quantize_rupees, to_paise


def week_movement_paise(session: Session, partner_id: int, start: date, end: date) -> int:
    rows = session.scalars(
        select(LedgerEntry).where(
            LedgerEntry.partner_id == partner_id,
            LedgerEntry.occurred_on >= start,
            LedgerEntry.occurred_on <= end,
            LedgerEntry.kind.in_(("credit", "reversal", "adjustment")),
        )
    ).all()
    return sum(row.amount_paise for row in rows)


def payout_for(session: Session, partner_id: int, week_start: date) -> Payout | None:
    return session.scalar(
        select(Payout).where(Payout.partner_id == partner_id, Payout.week_start == week_start)
    )


def statement_parts(session: Session, partner_id: int, start: date, end: date):
    rows = session.scalars(
        select(LedgerEntry)
        .where(
            LedgerEntry.partner_id == partner_id,
            LedgerEntry.occurred_on >= start,
            LedgerEntry.occurred_on <= end,
            LedgerEntry.kind.in_(("credit", "reversal", "adjustment")),
        )
        .order_by(LedgerEntry.id)
    ).all()
    lines: list[str] = []
    cancelled = 0
    total_net = 0
    index = 0
    for entry in rows:
        if entry.kind == "reversal":
            cancelled += 1
            continue
        if entry.kind == "adjustment" and entry.order_id is None:
            lines.append(f"Adjustment – {entry.note} → {format_inr(from_paise(entry.amount_paise))}")
            continue
        if entry.kind != "credit" or not entry.order_id:
            continue
        order = session.get(Order, entry.order_id)
        if order is None or order.status != "completed" or order.commission_state != "credited":
            continue
        index += 1
        when = entry.occurred_on
        date_label = f"{when.day} {when.strftime('%b')}"
        net = format_inr(from_paise(order.net_paise))
        commission = format_inr(from_paise(entry.amount_paise))
        lines.append(f"{index}. {order.external_id} – {date_label} – Net {net} → {commission}")
        total_net += order.net_paise or 0
        if index == 15:
            lines.append("…aur orders admin desk par hain.")
            break
    return lines, cancelled, from_paise(total_net)


def mark_paid(
    session: Session,
    partner: Partner,
    week_start: date,
    week_end: date,
    amount: Decimal,
    utr: str,
    notifier,
) -> str:
    amount = quantize_rupees(amount)
    if amount <= 0:
        raise ValueError("Enter an amount greater than zero.")
    if payout_for(session, partner.id, week_start):
        raise ValueError("This partner is already marked paid for that week.")
    owed = balance_paise(session, partner.id)
    paying = to_paise(amount)
    if paying > owed:
        raise ValueError("That amount is more than the pending balance.")
    payout = Payout(
        partner_id=partner.id,
        week_start=week_start,
        week_end=week_end,
        amount_paise=paying,
        utr=(utr or "").strip()[:80],
        paid_on=today_ist(),
    )
    try:
        with session.begin_nested():
            session.add(payout)
            session.flush()
    except IntegrityError as exc:
        raise ValueError("This partner is already marked paid for that week.") from exc
    added = add_ledger(
        session,
        partner_id=partner.id,
        payout_id=payout.id,
        kind="payout",
        amount_paise=-paying,
        idempotency_key=f"payout:{payout.id}",
        occurred_on=today_ist(),
        note=f"UPI payout {week_label(week_start, week_end)}",
    )
    if added is None:
        raise ValueError("This payout was already recorded.")
    lines, cancelled, total_net = statement_parts(session, partner.id, week_start, week_end)
    week_commission = from_paise(week_movement_paise(session, partner.id, week_start, week_end))
    # week_movement now includes the payout because payout kind is excluded, so it is still the week net.
    body = payout_message(
        name=partner.name,
        code=partner.code,
        week_start=week_start,
        week_end=week_end,
        lines=lines,
        cancelled_count=cancelled,
        total_net=total_net,
        week_commission=week_commission,
        amount_paid=amount,
        upi=partner.upi_id,
        utr=payout.utr,
        paid_on=payout.paid_on,
    )
    record_message(
        session,
        notifier,
        partner_id=partner.id,
        phone=partner.phone,
        kind="payout",
        body=body,
        ref=f"payout:{payout.id}",
        variables=template_variables(
            code=partner.code,
            order_value=total_net,
            commission=week_commission,
            balance=from_paise(balance_paise(session, partner.id)),
            payout_when=f"{payout.paid_on.day} {payout.paid_on.strftime('%b %Y')}",
            name=partner.name,
            week=week_label(week_start, week_end),
            orders="; ".join(lines)[:900],
            upi=partner.upi_id or "",
            utr=payout.utr,
            paid_on=f"{payout.paid_on.day} {payout.paid_on.strftime('%b %Y')}",
        ),
    )
    return body


def send_empty_note(session: Session, partner: Partner, week_start: date, week_end: date, notifier) -> str:
    ref = f"empty:{partner.id}:{week_start.isoformat()}"
    existing = session.scalar(select(Message).where(Message.ref == ref))
    if existing:
        raise ValueError("That no-order note was already sent.")
    body = empty_week_message(partner.name, partner.code, week_start, week_end)
    record_message(
        session,
        notifier,
        partner_id=partner.id,
        phone=partner.phone,
        kind="weekly_empty",
        body=body,
        ref=ref,
        variables=template_variables(
            code=partner.code,
            order_value=Decimal("0"),
            commission=Decimal("0"),
            balance=from_paise(balance_paise(session, partner.id)),
            payout_when="—",
            name=partner.name,
            week=week_label(week_start, week_end),
            orders="",
            upi=partner.upi_id or "",
        ),
    )
    return body

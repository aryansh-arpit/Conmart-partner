"""Order lifecycle: credit on delivery, reverse on cancel/refund, ignore repeats."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.commission import Figures, compute_figures
from app.dates import ist_date, payout_phrase, utcnow
from app.hinglish import adjustment_message, credit_message, reversal_message
from app.ledger import add_ledger, balance_rupees, record_message
from app.messaging import template_variables
from app.models import Order, Partner
from app.money import from_paise, to_paise
from app.parse import ParsedOrder

PROTECTED = {"completed", "cancelled", "refunded"}


@dataclass
class ApplyResult:
    outcome: str
    order_id: str | None = None
    coupon: str | None = None
    net: Decimal | None = None
    commission: Decimal | None = None
    balance: Decimal | None = None
    message: str | None = None
    warnings: list[str] = field(default_factory=list)
    figures: Figures | None = None


def apply_parsed(
    session: Session,
    parsed: ParsedOrder,
    notifier,
    *,
    rate: Decimal,
    source: str = "webhook",
    note: str = "",
) -> ApplyResult:
    figures = compute_figures(parsed, rate)
    if not parsed.order_id:
        return ApplyResult("no_order_id", warnings=figures.warnings, figures=figures)

    order = _get_or_create(session, parsed.order_id, source)
    if order.source == "test":
        return ApplyResult(
            "test_ignored",
            order_id=order.external_id,
            warnings=["Test checkout is stored here only and does not pay commission."],
        )
    if note:
        order.note = note[:300]
    if parsed.coupon_code:
        order.coupon_code = parsed.coupon_code
    if parsed.city:
        order.city = parsed.city
    order.last_event = parsed.event
    order.raw_status = parsed.raw_status
    order.updated_at = utcnow()
    partner = _resolve_partner(session, order, parsed)

    occurred_on = ist_date(parsed.occurred_at)
    base = ApplyResult(
        outcome="recorded",
        order_id=order.external_id,
        coupon=order.coupon_code,
        net=figures.net,
        commission=figures.commission,
        warnings=figures.warnings,
        figures=figures,
    )

    if parsed.status in {"cancelled", "refunded"}:
        return _reverse(session, order, partner, parsed, figures, notifier, occurred_on, base)
    if parsed.status == "completed":
        return _credit(session, order, partner, parsed, figures, notifier, occurred_on, base)
    if parsed.status == "unknown":
        if order.status not in PROTECTED:
            _remember_amounts(order, parsed, figures)
        base.outcome = "ignored_status" if order.status in PROTECTED else "unknown_status"
        return base
    if order.status in PROTECTED:
        base.outcome = "ignored_status"
        return base
    order.status = parsed.status
    _remember_amounts(order, parsed, figures)
    if not order.coupon_code:
        base.outcome = "no_coupon"
        return base
    if partner is None:
        base.outcome = "unknown_partner"
        return base
    base.outcome = "recorded"
    return base


def _get_or_create(session: Session, external_id: str, source: str) -> Order:
    existing = session.scalar(select(Order).where(Order.external_id == external_id))
    if existing:
        return existing
    order = Order(external_id=external_id, source=source, status="pending", commission_state="none")
    try:
        with session.begin_nested():
            session.add(order)
            session.flush()
    except IntegrityError:
        found = session.scalar(select(Order).where(Order.external_id == external_id))
        if found is None:
            raise
        return found
    return order


def _resolve_partner(session: Session, order: Order, parsed: ParsedOrder) -> Partner | None:
    matched = None
    if parsed.coupon_code:
        matched = session.scalar(select(Partner).where(Partner.code == parsed.coupon_code))
    linked = session.get(Partner, order.partner_id) if order.partner_id else None
    if matched and linked and matched.id != linked.id and order.commission_state == "credited":
        order.attention = "A later event used a different coupon. The original partner was kept."
        return linked
    if matched and order.commission_state == "none":
        order.partner_id = matched.id
        return matched
    if linked:
        return linked
    if matched:
        order.partner_id = matched.id
    return matched


def _remember_amounts(order: Order, parsed: ParsedOrder, figures: Figures) -> None:
    if parsed.subtotal is not None:
        order.subtotal_paise = to_paise(parsed.subtotal)
    if figures.discount_used is not None:
        order.discount_paise = to_paise(figures.discount_used)
    if parsed.delivery_fee is not None:
        order.delivery_fee_paise = to_paise(parsed.delivery_fee)
    if parsed.delivery_tax is not None:
        order.delivery_tax_paise = to_paise(parsed.delivery_tax)
    if parsed.grand_total is not None:
        order.grand_total_paise = to_paise(parsed.grand_total)
    if figures.net is not None:
        order.net_paise = to_paise(figures.net)
    if figures.commission is not None:
        order.commission_paise = to_paise(figures.commission)
    order.discount_assumed = 1 if figures.discount_assumed else 0


def _credit(session, order, partner, parsed, figures, notifier, occurred_on, base: ApplyResult) -> ApplyResult:
    _remember_amounts(order, parsed, figures)
    order.status = "completed"
    if order.completed_on is None:
        order.completed_on = occurred_on
    if figures.net is None or figures.commission is None:
        order.attention = "Completed event had no usable amount. Enter it manually."
        base.outcome = "missing_amount"
        return base
    if partner is None:
        base.outcome = "unknown_partner" if order.coupon_code else "no_coupon"
        return base
    if partner.status != "active":
        order.attention = f"Partner is {partner.status}, so this delivery was not credited."
        base.outcome = "partner_inactive"
        return base
    if figures.discount_assumed:
        order.attention = next(
            (item for item in figures.warnings if "Assumed" in item),
            "Discount was assumed.",
        )
    commission_paise = to_paise(figures.commission)
    when = payout_phrase(occurred_on)
    if order.commission_state == "credited" and order.credited_paise == commission_paise:
        base.outcome = "already_credited"
        base.balance = balance_rupees(session, partner.id)
        return base
    if order.commission_state == "credited":
        delta = commission_paise - order.credited_paise
        previous = from_paise(order.credited_paise)
        added = add_ledger(
            session,
            partner_id=partner.id,
            order_id=order.id,
            kind="adjustment",
            amount_paise=delta,
            idempotency_key=f"adjust:{order.external_id}:{commission_paise}",
            occurred_on=occurred_on,
            note=f"Order {order.external_id} commission updated",
        )
        if added is None:
            base.outcome = "already_credited"
            base.balance = balance_rupees(session, partner.id)
            return base
        order.credited_paise = commission_paise
        if commission_paise == 0:
            order.commission_state = "reversed"
        session.flush()
        balance = balance_rupees(session, partner.id)
        body = adjustment_message(
            partner.code, order.external_id, figures.commission, previous, balance, when
        )
        record_message(
            session,
            notifier,
            partner_id=partner.id,
            phone=partner.phone,
            kind="adjustment",
            body=body,
            variables=template_variables(
                code=partner.code,
                order_value=figures.net,
                commission=figures.commission,
                balance=balance,
                payout_when=when,
                order_id=order.external_id,
                name=partner.name,
            ),
        )
        base.outcome = "adjusted"
        base.balance = balance
        base.message = body
        return base

    if commission_paise == 0:
        order.credited_paise = 0
        base.outcome = "zero_commission"
        return base

    generation = (order.credit_generation or 0) + 1
    added = add_ledger(
        session,
        partner_id=partner.id,
        order_id=order.id,
        kind="credit",
        amount_paise=commission_paise,
        idempotency_key=f"credit:{order.external_id}:{generation}",
        occurred_on=occurred_on,
        note=f"Order {order.external_id} delivered",
    )
    if added is None:
        base.outcome = "already_credited"
        base.balance = balance_rupees(session, partner.id)
        return base
    order.credit_generation = generation
    order.commission_state = "credited"
    order.credited_paise = commission_paise
    session.flush()
    balance = balance_rupees(session, partner.id)
    body = credit_message(partner.code, figures.net, figures.commission, balance, when)
    record_message(
        session,
        notifier,
        partner_id=partner.id,
        phone=partner.phone,
        kind="commission",
        body=body,
        variables=template_variables(
            code=partner.code,
            order_value=figures.net,
            commission=figures.commission,
            balance=balance,
            payout_when=when,
            order_id=order.external_id,
            name=partner.name,
        ),
    )
    base.outcome = "credited"
    base.balance = balance
    base.message = body
    return base


def _reverse(session, order, partner, parsed, figures, notifier, occurred_on, base: ApplyResult) -> ApplyResult:
    order.status = parsed.status
    order.updated_at = utcnow()
    if order.commission_state != "credited" or order.credited_paise == 0 or partner is None:
        base.outcome = "already_reversed" if order.commission_state == "reversed" else "cancelled_before_credit"
        if partner:
            base.balance = balance_rupees(session, partner.id)
        return base
    amount = order.credited_paise
    added = add_ledger(
        session,
        partner_id=partner.id,
        order_id=order.id,
        kind="reversal",
        amount_paise=-amount,
        idempotency_key=f"reversal:{order.external_id}:{order.credit_generation}",
        occurred_on=occurred_on,
        note=f"Order {order.external_id} {parsed.status}",
    )
    if added is None:
        base.outcome = "already_reversed"
        base.balance = balance_rupees(session, partner.id)
        return base
    order.commission_state = "reversed"
    order.credited_paise = 0
    if parsed.partial:
        order.attention = (
            "A partial return fully reversed commission. "
            "Add a manual adjustment if some items stayed delivered."
        )
    session.flush()
    balance = balance_rupees(session, partner.id)
    when = payout_phrase(occurred_on)
    body = reversal_message(
        partner.code,
        order.external_id,
        from_paise(amount),
        balance,
        when,
        parsed.status,
    )
    record_message(
        session,
        notifier,
        partner_id=partner.id,
        phone=partner.phone,
        kind="reversal",
        body=body,
        variables=template_variables(
            code=partner.code,
            order_value=from_paise(order.net_paise),
            commission=from_paise(amount),
            balance=balance,
            payout_when=when,
            order_id=order.external_id,
            name=partner.name,
        ),
    )
    base.outcome = "reversed"
    base.commission = from_paise(amount)
    base.balance = balance
    base.message = body
    return base

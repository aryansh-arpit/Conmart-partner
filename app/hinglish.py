"""WhatsApp copy. Tone follows the partner program notes."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.dates import week_label
from app.money import format_inr

PROGRAM = "Kaarigar Partner"


def credit_message(
    code: str,
    net: Decimal,
    commission: Decimal,
    balance: Decimal,
    payout_when: str,
) -> str:
    return (
        f"{PROGRAM}: Aapke code {code} se {format_inr(net)} ka order deliver hua. "
        f"Commission: {format_inr(commission)}. "
        f"Aapka kul balance: {format_inr(balance)}. "
        f"Payment {payout_when} ko UPI par."
    )


def reversal_message(
    code: str,
    order_id: str,
    commission: Decimal,
    balance: Decimal,
    payout_when: str,
    reason: str,
) -> str:
    why = "refund" if reason == "refunded" else "cancel"
    return (
        f"{PROGRAM}: Aapke code {code} ka order {order_id} {why} ho gaya. "
        f"Commission {format_inr(commission)} adjust ho gaya. "
        f"Aapka kul balance: {format_inr(balance)}. "
        f"Payment {payout_when} ko UPI par."
    )


def adjustment_message(
    code: str,
    order_id: str,
    new_commission: Decimal,
    previous: Decimal,
    balance: Decimal,
    payout_when: str,
) -> str:
    return (
        f"{PROGRAM}: Aapke code {code} ke order {order_id} ka commission update hua: "
        f"{format_inr(new_commission)} (pehle {format_inr(previous)}). "
        f"Aapka kul balance: {format_inr(balance)}. "
        f"Payment {payout_when} ko UPI par."
    )


def payout_message(
    name: str,
    code: str,
    week_start: date,
    week_end: date,
    lines: list[str],
    cancelled_count: int,
    total_net: Decimal,
    week_commission: Decimal,
    amount_paid: Decimal,
    upi: str | None,
    utr: str | None,
    paid_on: date,
) -> str:
    delivered = "\n".join(lines) if lines else "Is hafte koi delivered order nahi."
    upi_text = upi or "UPI ID missing — Conmart ko batayein"
    utr_text = utr or "—"
    paid_label = f"{paid_on.day} {paid_on.strftime('%b %Y')}"
    extra = ""
    if amount_paid != week_commission:
        extra = f"\nBheji gayi rakam: {format_inr(amount_paid)}"
    return (
        f"*{PROGRAM} – Weekly Statement*\n"
        f"👤 {name} | Code: *{code}*\n"
        f"📅 Hafta: {week_label(week_start, week_end)} (Mon–Sun)\n\n"
        "*Delivered orders:*\n"
        f"{delivered}\n\n"
        f"Cancelled/Returned (commission nahi): {cancelled_count} order(s)\n\n"
        f"Kul delivered net value: {format_inr(total_net)}\n"
        f"*Is hafte ka commission (1%): {format_inr(week_commission)}*"
        f"{extra}\n\n"
        f"✅ UPI par bheja gaya: {upi_text}\n"
        f"🔖 UTR / Reference: {utr_text}\n"
        f"🗓️ Payment date: {paid_label}\n\n"
        "Kuch galat lage to isi number par jaldi batayein. Shukriya, aise hi code share karte rahiye! 🙌"
    )


def empty_week_message(name: str, code: str, week_start: date, week_end: date) -> str:
    start = f"{week_start.day} {week_start.strftime('%b')}"
    end = f"{week_end.day} {week_end.strftime('%b')}"
    return (
        f"{PROGRAM}: Namaste {name} ji, is hafte ({start} – {end}) aapke code {code} par koi delivered order nahi hai, "
        f"isliye payout ₹0 hai. Apna code customers ke saath share karte rahiye. "
        f"Har delivered order par 1% aapka! 💪"
    )

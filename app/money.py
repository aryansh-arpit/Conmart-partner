"""Rupee formatting and paise storage."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

TWOPLACES = Decimal("0.01")
HUNDRED = Decimal("100")


def D(value) -> Decimal:
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def quantize_rupees(value: Decimal) -> Decimal:
    return D(value).quantize(TWOPLACES, rounding=ROUND_HALF_UP)


def to_paise(value: Decimal | int | str) -> int:
    return int((quantize_rupees(D(value)) * HUNDRED).to_integral_value(rounding=ROUND_HALF_UP))


def from_paise(value: int | None) -> Decimal:
    if not value:
        return Decimal("0.00")
    return (Decimal(int(value)) / HUNDRED).quantize(TWOPLACES)


def group_indian(rupees: int) -> str:
    sign = "-" if rupees < 0 else ""
    s = str(abs(rupees))
    if len(s) <= 3:
        return sign + s
    head, tail = s[:-3], s[-3:]
    parts = [tail]
    while head:
        parts.append(head[-2:])
        head = head[:-2]
    return sign + ",".join(reversed(parts))


def format_inr(value: Decimal | int | str | None) -> str:
    """₹9,850 or ₹98.50 or ₹450. Whole rupees omit paise, matching the partner messages."""
    if value is None:
        return "—"
    q = quantize_rupees(D(value))
    sign = "-" if q < 0 else ""
    q = abs(q)
    paise = int((q * HUNDRED).to_integral_value(rounding=ROUND_HALF_UP))
    rupees, frac = divmod(paise, 100)
    grouped = group_indian(rupees)
    if frac:
        return f"{sign}₹{grouped}.{frac:02d}"
    return f"{sign}₹{grouped}"


def format_plain(value: Decimal | int | str | None) -> str:
    """Amount without the rupee symbol, for MSG91 template variables."""
    text = format_inr(value)
    return text.replace("₹", "")

"""Commission is 1% of goods value after discount. Delivery fee is excluded."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal

from app.fieldmap import ASSUME_COUPON_DISCOUNT_RATE
from app.money import D, quantize_rupees
from app.parse import ParsedOrder

RATE = Decimal("0.01")


@dataclass
class Figures:
    net: Decimal | None
    commission: Decimal | None
    discount_used: Decimal | None
    discount_assumed: bool
    warnings: list[str] = field(default_factory=list)


def commission_on(net: Decimal, rate: Decimal = RATE) -> Decimal:
    return quantize_rupees(D(net) * D(rate))


def compute_figures(parsed: ParsedOrder, rate: Decimal = RATE) -> Figures:
    warnings = list(parsed.warnings)
    assumed = False
    discount_used: Decimal | None = parsed.discount

    if parsed.subtotal is not None:
        if discount_used is None and parsed.coupon_code and ASSUME_COUPON_DISCOUNT_RATE is not None:
            discount_used = quantize_rupees(parsed.subtotal * ASSUME_COUPON_DISCOUNT_RATE)
            assumed = True
            warnings.append(
                "No discount field found. Assumed the partner coupon is "
                f"{ASSUME_COUPON_DISCOUNT_RATE * 100}% of subtotal. "
                "Turn this off in fieldmap.ASSUME_COUPON_DISCOUNT_RATE if subtotal is already net."
            )
        elif discount_used is None:
            discount_used = Decimal("0.00")
            warnings.append("No discount field found. Used 0.")
        net = parsed.subtotal - discount_used
        if net < 0:
            net = Decimal("0")
        net = quantize_rupees(net)
    elif parsed.grand_total is not None:
        extra = (parsed.delivery_fee or Decimal("0")) + (parsed.delivery_tax or Decimal("0")) + (
            parsed.tip or Decimal("0")
        )
        net = parsed.grand_total - extra
        if net < 0:
            net = Decimal("0")
        net = quantize_rupees(net)
        warnings.append("Subtotal missing. Net is grand total minus delivery fee, delivery tax and tip.")
        discount_used = parsed.discount
    else:
        warnings.append("No subtotal or grand total, so commission was not calculated.")
        return Figures(None, None, discount_used, False, warnings)

    return Figures(
        net=net,
        commission=commission_on(net, rate),
        discount_used=discount_used,
        discount_assumed=assumed,
        warnings=warnings,
    )

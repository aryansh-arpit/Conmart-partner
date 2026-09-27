from datetime import date
from decimal import Decimal

from app.commission import commission_on, compute_figures
from app.dates import next_payout_monday, payout_phrase
from app.hinglish import credit_message
from app.money import format_inr, group_indian
from app.parse import ParsedOrder


def _parsed(**kwargs) -> ParsedOrder:
    base = dict(
        event="order.completed",
        order_id="1",
        status="completed",
        raw_status="6",
        coupon_code="YUSUF50",
        subtotal=None,
        discount=None,
        delivery_fee=None,
        delivery_tax=None,
        tip=None,
        grand_total=None,
        city="Lucknow",
        occurred_at=None,
    )
    base.update(kwargs)
    return ParsedOrder(**base)


def test_program_example_is_98_50():
    figures = compute_figures(
        _parsed(subtotal=Decimal("10000"), discount=Decimal("150"), delivery_fee=Decimal("90"), grand_total=Decimal("9940"))
    )
    assert figures.net == Decimal("9850.00")
    assert figures.commission == Decimal("98.50")
    assert figures.discount_assumed is False


def test_delivery_fee_is_excluded_when_subtotal_exists():
    figures = compute_figures(
        _parsed(subtotal=Decimal("1000"), discount=Decimal("15"), delivery_fee=Decimal("50"), grand_total=Decimal("1035"))
    )
    assert figures.net == Decimal("985.00")
    assert figures.commission == Decimal("9.85")


def test_fallback_uses_grand_total_minus_delivery():
    figures = compute_figures(_parsed(grand_total=Decimal("9940"), delivery_fee=Decimal("90"), delivery_tax=Decimal("0")))
    assert figures.net == Decimal("9850.00")
    assert figures.commission == Decimal("98.50")


def test_missing_discount_with_coupon_assumes_one_and_half_percent():
    figures = compute_figures(_parsed(subtotal=Decimal("10000"), discount=None, coupon_code="YUSUF50"))
    assert figures.discount_assumed is True
    assert figures.discount_used == Decimal("150.00")
    assert figures.commission == Decimal("98.50")


def test_explicit_zero_discount_is_not_assumed():
    figures = compute_figures(_parsed(subtotal=Decimal("10000"), discount=Decimal("0"), coupon_code="YUSUF50"))
    assert figures.discount_assumed is False
    assert figures.net == Decimal("10000.00")
    assert figures.commission == Decimal("100.00")


def test_discount_larger_than_subtotal_floors_at_zero():
    figures = compute_figures(_parsed(subtotal=Decimal("100"), discount=Decimal("150")))
    assert figures.net == Decimal("0.00")
    assert figures.commission == Decimal("0.00")


def test_half_up_rounding():
    assert commission_on(Decimal("100.50")) == Decimal("1.01")
    assert commission_on(Decimal("100.49")) == Decimal("1.00")


def test_indian_grouping_and_message_example():
    assert group_indian(9850) == "9,850"
    assert group_indian(100000) == "1,00,000"
    assert group_indian(10000000) == "1,00,00,000"
    assert format_inr(Decimal("9850")) == "₹9,850"
    assert format_inr(Decimal("98.50")) == "₹98.50"
    assert format_inr(Decimal("450")) == "₹450"
    assert format_inr(Decimal("-98.50")) == "-₹98.50"
    text = credit_message("YUSUF50", Decimal("9850"), Decimal("98.50"), Decimal("450"), "Monday")
    assert text == (
        "Kaarigar Partner: Aapke code YUSUF50 se ₹9,850 ka order deliver hua. "
        "Commission: ₹98.50. "
        "Aapka kul balance: ₹450. "
        "Payment Monday ko UPI par."
    )


def test_payout_monday_is_after_the_monday_sunday_week():
    sunday = date(2026, 9, 27)
    assert sunday.weekday() == 6
    assert next_payout_monday(sunday) == date(2026, 9, 28)
    assert payout_phrase(sunday) == "Monday, 28 Sep"
    monday = date(2026, 9, 28)
    assert next_payout_monday(monday) == date(2026, 10, 5)

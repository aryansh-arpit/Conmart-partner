from decimal import Decimal

from app.parse import parse_webhook
from app.samples import HYPERZOD_DOCS_SAMPLE, order_event


def test_public_hyperzod_sample_extracts_amounts_and_ignores_currency_code():
    parsed = parse_webhook(HYPERZOD_DOCS_SAMPLE)
    assert parsed.event == "order.created"
    assert parsed.order_id == "2317"
    assert parsed.status == "pending"
    assert parsed.raw_status == "1"
    assert parsed.coupon_code is None
    assert parsed.subtotal == Decimal("55.00")
    assert parsed.discount == Decimal("0.00")
    assert parsed.delivery_fee == Decimal("4.00")
    assert parsed.delivery_tax == Decimal("0.16")
    assert parsed.grand_total == Decimal("59.16")
    assert parsed.city is None


def test_merchant_delivery_amount_is_not_the_order_fee():
    body = HYPERZOD_DOCS_SAMPLE
    body["payload"]["merchant"]["delivery_amount"] = 999
    parsed = parse_webhook(body)
    assert parsed.delivery_fee == Decimal("4.00")


def test_nested_coupon_and_completed_event_win_over_numeric_status():
    body = order_event("order.completed", status=1, order_id=9001)
    parsed = parse_webhook(body)
    assert parsed.status == "completed"
    assert parsed.coupon_code == "YUSUF50"
    assert parsed.subtotal == Decimal("10000.00")
    assert parsed.discount == Decimal("150.00")
    assert parsed.delivery_fee == Decimal("90.00")
    assert parsed.city == "Lucknow"


def test_coupon_string_and_status_label():
    parsed = parse_webhook(
        {
            "event": "order.updated",
            "payload": {
                "order_id": "A-15",
                "order_status_label": "Delivered",
                "cart": {"coupon_code": "yusuf50", "sub_total_amount": "10000", "discount_amount": "150"},
            },
        }
    )
    assert parsed.coupon_code == "YUSUF50"
    assert parsed.status == "completed"
    assert parsed.order_id == "A-15"
    assert parsed.subtotal == Decimal("10000.00")


def test_numeric_completed_without_event_name():
    parsed = parse_webhook({"order_id": 77, "order_status": 6, "cart": {"sub_total_amount": 100}})
    assert parsed.status == "completed"
    assert parsed.order_id == "77"


def test_unknown_status_code_does_not_guess():
    parsed = parse_webhook({"event": "order.updated", "payload": {"order_id": 9, "order_status": 42}})
    assert parsed.status == "unknown"

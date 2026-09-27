"""Sample Hyperzod-shaped payloads for tests and scripts/simulate_order.py.

The public docs show this envelope (event + payload + cart.raw_calculation)
but do not include a coupon. The coupon object here is a likely place to look;
change fieldmap.py if a live payload uses another key.
"""

from __future__ import annotations

from datetime import datetime, timezone


def order_event(
    event: str,
    status: int,
    order_id: str | int = 9001,
    coupon: str = "YUSUF50",
    subtotal: int = 10000,
    discount: int | None = 150,
    delivery: int = 90,
    delivery_tax: int = 0,
    when: str | None = None,
    include_coupon: bool = True,
) -> dict:
    goods = subtotal - (discount or 0)
    grand = goods + delivery + delivery_tax
    cart: dict = {
        "sub_total_amount": subtotal,
        "delivery_fee": delivery,
        "delivery_tax": delivery_tax,
        "total_amount": grand,
        "raw_calculation": {
            "sub_total_amount": subtotal,
            "delivery_fee": delivery,
            "delivery_tax": delivery_tax,
            "total_amount": grand,
        },
    }
    if discount is not None:
        cart["discount_amount"] = discount
        cart["discount_amount_formatted"] = f"₹{discount}"
        cart["raw_calculation"]["discount_amount"] = discount
    if include_coupon and coupon:
        cart["coupon"] = {"code": coupon, "discount_type": "percentage", "discount_value": 1.5}
    stamp = when or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000000Z")
    return {
        "event": event,
        "payload": {
            "order_id": int(order_id) if str(order_id).isdigit() else order_id,
            "order_status": status,
            "order_amount": grand,
            "binding_key": event,
            "mq_queue": f"webhook.{event}",
            "currency": {"code": "INR", "symbol": "₹", "symbol_native": "₹"},
            "delivery_address": {
                "city": "Lucknow",
                "zip_code": "226010",
                "country_code": "IN",
                "address": "Indira Nagar, Lucknow",
            },
            "cart": cart,
            "updated_at": stamp,
        },
    }


def yusuf_lifecycle(order_id: str | int = 9001, when: str | None = None) -> list[dict]:
    steps = [
        ("order.created", 1),
        ("order.accepted", 2),
        ("order.ready", 3),
        ("order.collected", 5),
        ("order.completed", 6),
    ]
    return [order_event(event, status, order_id=order_id, when=when) for event, status in steps]


# Trimmed from https://help.hyperzod.com/webhook (order.created, March 2023 sample).
HYPERZOD_DOCS_SAMPLE = {
    "event": "order.created",
    "payload": {
        "order_id": 2317,
        "order_uuid": "6410a184d806b3b2b9010078",
        "order_status": 1,
        "order_amount": 59.16,
        "binding_key": "order.created",
        "mq_queue": "webhook.order.created",
        "currency": {"code": "EUR", "symbol": "€"},
        "user": {"id": 3477, "status": 1, "country_code": "GB"},
        "cart": {
            "sub_total_amount": 55,
            "delivery_fee": 4,
            "delivery_tax": 0.16,
            "tax": 0,
            "total_amount": 59.16,
            "discount_amount_formatted": "€0.00",
            "raw_calculation": {
                "delivery_fee": 4,
                "delivery_tax": 0.16,
                "sub_total_amount": 55,
                "tax": 0,
                "total_amount": 59.16,
            },
            "currency_setting": {"code": "EUR", "symbol": "€"},
        },
        "merchant": {"delivery_amount": 4, "status": True, "name": "Alex Medicine"},
        "delivery_address": {"city": None, "country_code": "GB", "region": "Wales"},
        "updated_at": "2023-03-14T16:32:04.972000Z",
        "created_at": "2023-03-14T16:32:04.972000Z",
    },
}

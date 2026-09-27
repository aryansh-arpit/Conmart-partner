"""Hyperzod field and status mapping.

Edit this file when the first real Conmart webhook shows different names.
The raw body is always stored, so you can compare a log row with this map
and reprocess it from the admin.

Public sample (no coupon field): https://help.hyperzod.com/webhook
That sample is event "order.created", order_status 1, with amounts on
payload.cart and payload.cart.raw_calculation, and the grand total on
payload.order_amount. Coupon keys below are defensive — they are not in
the public sample.
"""

from __future__ import annotations

from decimal import Decimal

# Partner commission rate lives in COMMISSION_RATE. This rate is only used
# when a coupon is present but the payload has no discount field at all.
# Set to None to treat a missing discount as zero instead of 1.5%.
ASSUME_COUPON_DISCOUNT_RATE: Decimal | None = Decimal("0.015")

# Event name wins over the numeric code. order.updated defers to the code.
COMPLETED_EVENTS = {
    "order.completed",
    "order.delivered",
    "order.complete",
    "completed",
    "delivered",
}
CANCELLED_EVENTS = {
    "order.cancelled",
    "order.canceled",
    "order.rejected",
    "order.failed",
    "cancelled",
    "canceled",
    "rejected",
}
REFUNDED_EVENTS = {
    "order.refunded",
    "order.returned",
    "refunded",
    "returned",
}
IN_PROGRESS_EVENTS = {
    "order.created": "pending",
    "order.pending": "pending",
    "order.accepted": "accepted",
    "order.ready": "ready",
    "order.preparing": "ready",
    "order.collected": "collected",
    "order.picked": "collected",
    "order.dispatched": "collected",
}

# Numeric order_status is NOT published in Hyperzod's webhook docs.
# The public sample uses 1 for a newly created order. The rest is the usual
# Hyperzod tenant sequence and must be checked against a live payload.
# Unknown codes stay "unknown" and do not move money.
STATUS_CODE_MAP = {
    1: "pending",
    2: "accepted",
    3: "ready",
    4: "collected",
    5: "collected",
    6: "completed",
    7: "cancelled",
    8: "cancelled",
    9: "refunded",
    10: "refunded",
}

LABEL_TO_STATUS = {
    "pending": "pending",
    "placed": "pending",
    "created": "pending",
    "new": "pending",
    "accepted": "accepted",
    "preparing": "ready",
    "ready": "ready",
    "collected": "collected",
    "picked": "collected",
    "picked.up": "collected",
    "dispatched": "collected",
    "out.for.delivery": "collected",
    "completed": "completed",
    "complete": "completed",
    "delivered": "completed",
    "cancelled": "cancelled",
    "canceled": "cancelled",
    "rejected": "cancelled",
    "failed": "cancelled",
    "refunded": "refunded",
    "returned": "refunded",
    "partially.refunded": "refunded",
    "partially.returned": "refunded",
    "partial.refund": "refunded",
}

# Money is read only from these objects, so a merchant's default delivery fee
# is not mistaken for the order's fee. First match in this order wins.
# Parser builds the list as: raw_calculation, cart, order, payload root, data.
SUBTOTAL_KEYS = (
    "sub_total_amount",
    "subtotal",
    "sub_total",
    "item_total",
    "items_total",
    "merchandise_total",
)
DISCOUNT_KEYS = (
    "discount_amount",
    "discount",
    "coupon_discount",
    "total_discount",
    "promo_discount",
    "cart_discount",
)
DISCOUNT_FORMATTED_KEYS = (
    "discount_amount_formatted",
    "discount_formatted",
)
DELIVERY_KEYS = (
    "delivery_fee",
    "delivery_charge",
    "delivery_charges",
    "shipping_fee",
    "shipping_amount",
)
DELIVERY_TAX_KEYS = (
    "delivery_tax",
    "delivery_fee_tax",
    "shipping_tax",
)
TIP_KEYS = (
    "tip",
    "tip_amount",
    "driver_tip",
)
GRAND_KEYS = (
    "order_amount",
    "grand_total",
    "total_amount",
    "total",
    "payable_amount",
)

ORDER_ID_KEYS = (
    "order_id",
    "orderId",
    "order_no",
    "order_number",
)
ORDER_ID_FALLBACK_KEYS = (
    "order_uuid",
    "uuid",
)

STATUS_KEYS = (
    "order_status",
    "orderStatus",
    "status",
)
LABEL_KEYS = (
    "order_status_label",
    "order_status_name",
    "status_name",
    "status_label",
    "delivery_status",
)
EVENT_KEYS = (
    "event",
    "binding_key",
    "mq_queue",
    "event_name",
    "type",
)
TIMESTAMP_KEYS = (
    "completed_at",
    "delivered_at",
    "updated_at",
    "created_at",
)

# Coupon values are read only when the key itself is coupon-like.
# A bare "code" is accepted only inside one of these objects, so currency.code
# and country_code are ignored.
COUPON_KEYS = {
    "coupon_code",
    "couponcode",
    "promo_code",
    "promocode",
    "discount_code",
    "voucher_code",
    "voucher",
    "partner_code",
    "offer_code",
    "applied_coupon",
    "coupon",
    "promo",
}
COUPON_VALUE_KEYS = ("code", "coupon_code", "name", "coupon", "promo_code")
COUPON_VALUE_DENY = {"percentage", "percent", "flat", "fixed", "amount"}

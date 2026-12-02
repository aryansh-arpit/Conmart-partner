"""Price a practice cart from catalog rows and store it as a TEST order."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.dates import utcnow
from app.models import Order, TryOrderLine
from app.testshop.cities import judge_pin

PAYMENT = "Cash on delivery (test)"


def quote(lines: list[dict], city: dict, coupon_bps: int = 0) -> dict:
    subtotal = sum(int(line["price_paise"]) * int(line["qty"]) for line in lines)
    if subtotal <= 0:
        return {"ok": False, "error": "Your cart is empty."}
    if subtotal < int(city["min_paise"]):
        return {"ok": False, "error": "This city has a minimum order. Add another item."}
    discount = (subtotal * coupon_bps) // 10000 if coupon_bps else 0
    discount = min(discount, subtotal)
    delivery = int(city["delivery_paise"])
    total = subtotal - discount + delivery
    return {
        "ok": True,
        "subtotal": subtotal,
        "discount": discount,
        "delivery": delivery,
        "total": total,
    }


def save_test_order(
    session: Session,
    *,
    lines: list[dict],
    city_name: str,
    pincode: str,
    name: str,
    phone: str,
    address: str,
    coupon: str,
    priced: dict,
) -> Order:
    count = session.scalar(select(func.count()).select_from(Order).where(Order.source == "test")) or 0
    external = f"TEST-{10001 + int(count)}"
    order = Order(
        external_id=external,
        source="test",
        status="placed",
        commission_state="none",
        commission_paise=0,
        credited_paise=0,
        coupon_code=(coupon or "")[:40] or None,
        subtotal_paise=priced["subtotal"],
        discount_paise=priced["discount"],
        delivery_fee_paise=priced["delivery"],
        grand_total_paise=priced["total"],
        net_paise=priced["subtotal"] - priced["discount"],
        city=city_name[:60],
        note=PAYMENT,
        raw_status="cod_test",
        last_event="test.placed",
        attention=f"TEST · {name[:80]} · {phone[:20]} · {address[:120]} · {pincode}",
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    session.add(order)
    session.flush()
    for line in lines:
        session.add(
            TryOrderLine(
                order_id=order.id,
                product_id=line["id"][:64],
                name=line["name"][:200],
                qty=int(line["qty"]),
                unit_paise=int(line["price_paise"]),
            )
        )
    return order


def checkout_ready(pin_raw: str) -> dict:
    judged = judge_pin(pin_raw)
    if judged["status"] != "ok":
        if judged["status"] == "soon":
            return {"ok": False, "error": f"{judged['city']['name']} is listed, but test delivery is only open in Lucknow."}
        if judged["status"] == "unknown":
            return {"ok": False, "error": "That pincode is outside the test map."}
        return {"ok": False, "error": "Enter a 6-digit pincode."}
    return {"ok": True, "city": judged["city"], "code": judged["code"]}

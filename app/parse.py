"""Defensive Hyperzod payload parsing. Keys live in fieldmap.py."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal

from app.dates import parse_datetime
from app.fieldmap import (
    COUPON_KEYS,
    COUPON_VALUE_DENY,
    COUPON_VALUE_KEYS,
    DELIVERY_KEYS,
    DELIVERY_TAX_KEYS,
    DISCOUNT_FORMATTED_KEYS,
    DISCOUNT_KEYS,
    EVENT_KEYS,
    GRAND_KEYS,
    IN_PROGRESS_EVENTS,
    LABEL_KEYS,
    LABEL_TO_STATUS,
    ORDER_ID_FALLBACK_KEYS,
    ORDER_ID_KEYS,
    STATUS_CODE_MAP,
    STATUS_KEYS,
    SUBTOTAL_KEYS,
    TIMESTAMP_KEYS,
    TIP_KEYS,
    CANCELLED_EVENTS,
    COMPLETED_EVENTS,
    REFUNDED_EVENTS,
)
from app.money import D, quantize_rupees

MONEY_RE_CHARS = set("0123456789.")


@dataclass
class ParsedOrder:
    event: str | None
    order_id: str | None
    status: str
    raw_status: str | None
    coupon_code: str | None
    subtotal: Decimal | None
    discount: Decimal | None
    delivery_fee: Decimal | None
    delivery_tax: Decimal | None
    tip: Decimal | None
    grand_total: Decimal | None
    city: str | None
    occurred_at: datetime | None
    warnings: list[str] = field(default_factory=list)
    partial: bool = False


def loads_body(raw: bytes | str) -> dict:
    if isinstance(raw, bytes):
        text = raw.decode("utf-8-sig")
    else:
        text = raw
    data = json.loads(text, parse_float=Decimal)
    if isinstance(data, str):
        data = json.loads(data, parse_float=Decimal)
    if not isinstance(data, dict):
        raise ValueError("Webhook JSON must be an object")
    return data


def normalize_token(value) -> str | None:
    if value is None:
        return None
    s = str(value).strip().lower()
    if not s:
        return None
    s = s.replace("-", ".").replace("_", ".").replace(" ", ".")
    while ".." in s:
        s = s.replace("..", ".")
    if s.startswith("webhook."):
        s = s[len("webhook.") :]
    return s.strip(".")


def parse_money(value) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return quantize_rupees(value)
    if isinstance(value, int):
        return quantize_rupees(Decimal(value))
    if isinstance(value, float):
        return quantize_rupees(D(value))
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return None
        s = (
            s.replace(",", "")
            .replace(" ", "")
            .replace("₹", "")
            .replace("€", "")
            .replace("$", "")
            .replace("£", "")
        )
        lower = s.lower()
        for prefix in ("rs.", "rs", "inr"):
            if lower.startswith(prefix):
                s = s[len(prefix) :]
                lower = s.lower()
        cleaned = []
        if s.startswith("-"):
            cleaned.append("-")
            s = s[1:]
        for ch in s:
            if ch in MONEY_RE_CHARS:
                cleaned.append(ch)
            elif cleaned:
                break
        token = "".join(cleaned)
        if token in {"", "-", ".", "-."}:
            return None
        try:
            return quantize_rupees(Decimal(token))
        except Exception:
            return None
    return None


def _stringify_id(value) -> str | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        integral = value.to_integral_value()
        if value == integral:
            return str(integral)
        return format(value, "f")
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    s = str(value).strip()
    return s[:80] or None


def _split(body: dict) -> tuple[dict, dict]:
    payload = body.get("payload")
    if isinstance(payload, dict) and (
        "event" in body or "order_id" in payload or "binding_key" in payload or "cart" in payload
    ):
        return body, payload
    data = body.get("data")
    if isinstance(data, dict) and "order_id" in data and "order_id" not in body:
        return body, data
    return body, body


def _containers(payload: dict) -> list[dict]:
    found: list[dict] = []
    cart = payload.get("cart") if isinstance(payload.get("cart"), dict) else {}
    raw = cart.get("raw_calculation") if isinstance(cart.get("raw_calculation"), dict) else {}
    order = payload.get("order") if isinstance(payload.get("order"), dict) else {}
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    for item in (raw, cart, order, payload, data):
        if isinstance(item, dict) and item:
            found.append(item)
    return found or [payload]


def _first(containers: list[dict], keys: tuple[str, ...]):
    for container in containers:
        for key in keys:
            if key in container and container[key] not in (None, ""):
                return container[key]
    return None


def _first_money(containers: list[dict], keys: tuple[str, ...]) -> Decimal | None:
    raw = _first(containers, keys)
    if raw is None:
        return None
    return parse_money(raw)


def _coupon_from_value(value) -> str | None:
    if isinstance(value, str):
        s = " ".join(value.split()).strip()
        if not s or len(s) > 40:
            return None
        if s.lower() in COUPON_VALUE_DENY:
            return None
        return s
    if isinstance(value, dict):
        for key in COUPON_VALUE_KEYS:
            if key in value:
                found = _coupon_from_value(value.get(key))
                if found:
                    return found
    return None


def _find_coupon(node, parent_key: str = "") -> str | None:
    if isinstance(node, dict):
        if parent_key in COUPON_KEYS:
            found = _coupon_from_value(node)
            if found:
                return found
        for key, value in node.items():
            lk = str(key).lower()
            if lk in COUPON_KEYS:
                found = _coupon_from_value(value)
                if found:
                    return found
            found = _find_coupon(value, lk)
            if found:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_coupon(item, parent_key)
            if found:
                return found
    return None


def _city(payload: dict) -> str | None:
    candidates = []
    for key in ("delivery_address", "shipping_address", "address"):
        block = payload.get(key)
        if isinstance(block, dict):
            candidates.append(block.get("city"))
    candidates.append(payload.get("city"))
    for value in candidates:
        if isinstance(value, str):
            city = " ".join(value.split()).strip()
            if city and not city.isdigit() and len(city) <= 60:
                return city
    return None


def _labels(containers: list[dict]) -> list[str]:
    labels = []
    for container in containers:
        for key in LABEL_KEYS:
            value = container.get(key)
            if isinstance(value, str) and value.strip():
                labels.append(value.strip())
    return labels


def _partial(labels: list[str], event: str | None) -> bool:
    blob = " ".join(labels + ([event] if event else [])).lower()
    return "partial" in blob


def classify_status(event: str | None, raw_status, labels: list[str]) -> str:
    ev = event or ""
    if ev in COMPLETED_EVENTS or ev.endswith(".completed") or ev.endswith(".delivered"):
        return "completed"
    if ev in REFUNDED_EVENTS or "refund" in ev or ev.endswith(".returned"):
        return "refunded"
    if ev in CANCELLED_EVENTS or ev.endswith(".cancelled") or ev.endswith(".canceled"):
        return "cancelled"
    for label in labels:
        mapped = LABEL_TO_STATUS.get(normalize_token(label) or "")
        if mapped:
            return mapped
    if raw_status not in (None, ""):
        try:
            code = int(str(raw_status).strip())
        except (TypeError, ValueError):
            mapped = LABEL_TO_STATUS.get(normalize_token(raw_status) or "")
            return mapped or "unknown"
        return STATUS_CODE_MAP.get(code, "unknown")
    if ev in IN_PROGRESS_EVENTS:
        return IN_PROGRESS_EVENTS[ev]
    return "unknown"


def _event_name(envelope: dict, payload: dict) -> str | None:
    for source in (envelope, payload):
        for key in EVENT_KEYS:
            token = normalize_token(source.get(key))
            if token:
                return token
    return None


def _occurred_at(containers: list[dict]) -> datetime | None:
    for key in TIMESTAMP_KEYS:
        for container in containers:
            if key in container:
                parsed = parse_datetime(container.get(key))
                if parsed:
                    return parsed
    return None


def parse_webhook(body: dict) -> ParsedOrder:
    envelope, payload = _split(body)
    containers = _containers(payload)
    event = _event_name(envelope, payload)
    order_id = _stringify_id(_first(containers, ORDER_ID_KEYS))
    if not order_id:
        order_id = _stringify_id(_first(containers, ORDER_ID_FALLBACK_KEYS))
    raw_status = _first(containers, STATUS_KEYS)
    labels = _labels(containers)
    status = classify_status(event, raw_status, labels)
    coupon = _find_coupon(body)
    if coupon:
        coupon = coupon.upper().replace(" ", "")
    warnings: list[str] = []
    if status == "unknown":
        warnings.append(
            "Status was not recognised. No commission moved. "
            "Check fieldmap.STATUS_CODE_MAP against this payload."
        )
    if not coupon:
        warnings.append("No coupon field found.")
    return ParsedOrder(
        event=event,
        order_id=order_id,
        status=status,
        raw_status=None if raw_status is None else str(raw_status),
        coupon_code=coupon,
        subtotal=_first_money(containers, SUBTOTAL_KEYS),
        discount=_first_money(containers, DISCOUNT_KEYS) if _first(containers, DISCOUNT_KEYS) is not None else (
            _first_money(containers, DISCOUNT_FORMATTED_KEYS)
        ),
        delivery_fee=_first_money(containers, DELIVERY_KEYS),
        delivery_tax=_first_money(containers, DELIVERY_TAX_KEYS),
        tip=_first_money(containers, TIP_KEYS),
        grand_total=_first_money(containers, GRAND_KEYS),
        city=_city(payload),
        occurred_at=_occurred_at(containers),
        warnings=warnings,
        partial=_partial(labels, event),
    )

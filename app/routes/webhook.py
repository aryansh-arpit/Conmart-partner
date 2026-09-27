"""Hyperzod webhook intake. Every body is stored. Money moves once per order."""

from __future__ import annotations

import hashlib
import json

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from sqlalchemy.orm import Session

from app.auth import safe_eq
from app.config import Settings
from app.engine import apply_parsed
from app.models import WebhookEvent
from app.parse import loads_body, parse_webhook

router = APIRouter()

KEEP_HEADERS = {"content-type", "user-agent", "x-request-id"}
SECRET_HEADERS = {"x-webhook-secret", "authorization", "cookie"}


def get_session(request: Request):
    session = request.app.state.session_factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def _authorized(request: Request, settings: Settings) -> bool:
    if not settings.webhook_secret:
        return True
    provided = [request.query_params.get("secret", ""), request.headers.get("x-webhook-secret", "")]
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        provided.append(auth[7:].strip())
    return any(item and safe_eq(item, settings.webhook_secret) for item in provided)


def _header_snapshot(request: Request) -> str:
    kept = {}
    for key, value in request.headers.items():
        lower = key.lower()
        if lower in SECRET_HEADERS:
            kept[lower] = "(redacted)"
        elif lower in KEEP_HEADERS:
            kept[lower] = value[:300]
    return json.dumps(kept)


def _snapshot(parsed, result) -> str:
    figures = result.figures
    payload = {
        "event": parsed.event,
        "order_id": parsed.order_id,
        "status": parsed.status,
        "raw_status": parsed.raw_status,
        "coupon_code": parsed.coupon_code,
        "subtotal": parsed.subtotal,
        "discount": parsed.discount,
        "delivery_fee": parsed.delivery_fee,
        "delivery_tax": parsed.delivery_tax,
        "tip": parsed.tip,
        "grand_total": parsed.grand_total,
        "city": parsed.city,
        "net": None if figures is None else figures.net,
        "commission": None if figures is None else figures.commission,
        "discount_assumed": None if figures is None else figures.discount_assumed,
        "warnings": result.warnings,
        "partial": parsed.partial,
    }
    return json.dumps(payload, default=str)


@router.get("/webhooks/hyperzod")
def webhook_ping(request: Request):
    settings: Settings = request.app.state.settings
    if not _authorized(request, settings):
        return PlainTextResponse("Invalid webhook secret.\n", status_code=401)
    return PlainTextResponse(
        "Kaarigar Partner webhook is live. Hyperzod should POST order events here.\n"
    )


@router.post("/webhooks/hyperzod")
async def webhook_receive(request: Request, session: Session = Depends(get_session)):
    settings: Settings = request.app.state.settings
    if not _authorized(request, settings):
        return JSONResponse({"ok": False, "error": "invalid webhook secret"}, status_code=401)

    raw = await request.body()
    truncated = len(raw) > 1_000_000
    stored = raw[:1_000_000]
    try:
        text = stored.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = stored.decode("utf-8", errors="replace")
    event = WebhookEvent(
        body=text,
        body_sha256=hashlib.sha256(raw).hexdigest(),
        headers_json=_header_snapshot(request),
        result="stored",
    )
    session.add(event)
    session.flush()
    if truncated:
        event.result = "error"
        event.error = "Payload larger than 1 MB was truncated and not processed."
        return JSONResponse({"ok": False, "error": "payload too large", "id": event.id}, status_code=413)
    if not text.strip():
        event.result = "error"
        event.error = "Empty body"
        return JSONResponse({"ok": False, "error": "empty body", "id": event.id}, status_code=400)
    try:
        body = loads_body(text)
    except Exception as exc:
        event.result = "error"
        event.error = f"Invalid JSON: {exc}"[:1000]
        return JSONResponse({"ok": False, "error": "invalid json", "id": event.id}, status_code=400)

    try:
        parsed = parse_webhook(body)
        result = apply_parsed(
            session,
            parsed,
            request.app.state.notifier,
            rate=settings.commission_rate,
            source="webhook",
        )
    except Exception as exc:
        event.result = "error"
        event.error = str(exc)[:1000]
        return JSONResponse({"ok": False, "error": "processing failed", "id": event.id}, status_code=500)

    event.result = result.outcome
    event.event_name = parsed.event
    event.order_id = parsed.order_id
    event.coupon_code = parsed.coupon_code
    event.parsed_json = _snapshot(parsed, result)
    return {
        "ok": True,
        "id": event.id,
        "result": result.outcome,
        "order_id": result.order_id,
        "coupon": result.coupon,
        "net_value": None if result.net is None else f"{result.net:.2f}",
        "commission": None if result.commission is None else f"{result.commission:.2f}",
        "balance": None if result.balance is None else f"{result.balance:.2f}",
        "message": result.message,
        "warnings": result.warnings,
        "messaging": request.app.state.notifier.__class__.__name__,
    }

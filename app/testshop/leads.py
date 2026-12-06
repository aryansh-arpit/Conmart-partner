"""Save a practice-shop quote. This module does not send SMS, WhatsApp, or email."""

from __future__ import annotations

import re
import time
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import QuoteRequest
from app.routes.purchase import MAX_PHOTO, _sniff
from app.testshop.cities import judge_pin

_HITS: dict[str, list[float]] = {}


def phone_ok(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if re.fullmatch(r"[6-9]\d{9}", digits):
        return digits
    return ""


def allow(ip: str, limit: int = 5) -> bool:
    now = time.time()
    recent = [stamp for stamp in _HITS.get(ip, []) if now - stamp < 3600]
    if len(recent) >= limit:
        _HITS[ip] = recent
        return False
    recent.append(now)
    _HITS[ip] = recent
    return True


def reset_limits() -> None:
    _HITS.clear()


def store_file(settings, upload) -> tuple[str, str]:
    if upload is None or not getattr(upload, "filename", ""):
        return "", ""
    content = upload.file.read(MAX_PHOTO + 1)
    if len(content) > MAX_PHOTO:
        raise ValueError("file-big")
    ext = _sniff(content, upload.content_type or "")
    if ext is None:
        raise ValueError("file-type")
    from app.inventory.billing import upload_root

    name = f"{uuid4().hex}{ext}"
    folder = upload_root(settings) / "quotes"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(content)
    original = re.sub(r"[^\w.\- ]", "", upload.filename or "")[:180]
    return name, original or name


def save_quote(session: Session, *, name: str, phone: str, pincode: str, items: str, stored: str, original: str) -> QuoteRequest:
    judged = judge_pin(pincode)
    city = judged.get("city") or {}
    slug = city.get("slug") or "na"
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    prefix = f"RFQ-{slug}-{stamp}-"
    taken = session.scalars(select(QuoteRequest.public_id).where(QuoteRequest.public_id.like(prefix + "%"))).all()
    public_id = f"{prefix}{len(taken) + 1:03d}"
    row = QuoteRequest(
        public_id=public_id,
        city_slug=slug if slug != "na" else "",
        name=name.strip()[:120],
        phone=phone,
        pincode=judged.get("code") or pincode,
        items_text=items.strip()[:4000],
        stored_name=stored,
        original_name=original,
        status="new",
        is_test=1,
        source="try",
        outside_area=0 if judged.get("status") == "ok" else 1,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return row

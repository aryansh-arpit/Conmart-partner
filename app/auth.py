"""Session cookie. Staff passwords live in the database; env passwords are bootstrap only."""

from __future__ import annotations

import secrets
import time

from fastapi import Request
from fastapi.responses import Response
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from app.config import Settings

COOKIE = "conmart_session"
MAX_AGE = 60 * 60 * 24 * 14
IDLE_SECONDS = 60 * 60 * 8
REFRESH_SECONDS = 60 * 5


class NeedLogin(Exception):
    def __init__(self, nxt: str):
        self.nxt = nxt


class NeedPurchase(Exception):
    """A warehouse session asked for the partner commission desk."""


def _serializer(settings: Settings) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.secret_key, salt="conmart-partner")


def read_session(request: Request, settings: Settings) -> dict | None:
    raw = request.cookies.get(COOKIE)
    if not raw:
        return None
    try:
        data = _serializer(settings).loads(raw, max_age=MAX_AGE)
    except (BadSignature, SignatureExpired):
        return None
    if not isinstance(data, dict) or data.get("role") not in {"admin", "warehouse", "accountant"}:
        return None
    sid = str(data.get("sid") or "")
    revoked = getattr(request.app.state, "revoked_sids", None) or set()
    if sid and sid in revoked:
        return None
    seen = int(data.get("seen") or 0)
    if seen and time.time() - seen > IDLE_SECONDS:
        return None
    return data


def write_session(
    response: Response,
    settings: Settings,
    role: str = "admin",
    name: str = "",
    *,
    staff_id: int | None = None,
    godown_ids: list[int] | None = None,
    city: str = "",
    must_change: bool = False,
    csrf: str = "",
    sid: str = "",
    epoch: int = 0,
    seen: int | None = None,
) -> None:
    payload: dict = {
        "role": role,
        "name": (name or "")[:80],
        "csrf": csrf or secrets.token_urlsafe(24),
        "must_change": bool(must_change),
        "sid": sid or secrets.token_urlsafe(18),
        "seen": int(seen if seen is not None else time.time()),
        "epoch": int(epoch),
    }
    if staff_id is not None:
        payload["staff_id"] = int(staff_id)
        payload["godown_ids"] = [int(item) for item in (godown_ids or [])]
        payload["city"] = (city or "")[:60]
    token = _serializer(settings).dumps(payload)
    response.set_cookie(
        COOKIE,
        token,
        httponly=True,
        samesite="lax",
        secure=settings.env == "production",
        max_age=MAX_AGE,
        path="/",
    )


def session_is_stale(data: dict | None) -> bool:
    if not data:
        return False
    seen = int(data.get("seen") or 0)
    return bool(seen) and time.time() - seen > REFRESH_SECONDS


def clear_session(response: Response, settings: Settings | None = None) -> None:
    response.delete_cookie(
        COOKIE,
        path="/",
        httponly=True,
        samesite="lax",
        secure=bool(settings and settings.env == "production"),
    )


def revoke_sid(request: Request, sid: str) -> None:
    if not sid:
        return
    revoked = getattr(request.app.state, "revoked_sids", None)
    if revoked is None:
        revoked = set()
        request.app.state.revoked_sids = revoked
    revoked.add(sid)


def safe_eq(left: str, right: str) -> bool:
    left = left or ""
    right = right or ""
    if len(left) != len(right):
        return False
    return secrets.compare_digest(left, right)


def safe_next(value: str | None) -> str:
    if not value or not value.startswith("/") or value.startswith("//"):
        return "/"
    return value


def _next_path(request: Request) -> str:
    nxt = request.url.path
    if request.url.query:
        nxt = f"{nxt}?{request.url.query}"
    return nxt


def require_user(request: Request) -> None:
    if getattr(request.state, "role", "") not in {"admin", "warehouse", "accountant"}:
        raise NeedLogin(_next_path(request))


def require_admin(request: Request) -> None:
    if getattr(request.state, "role", "") in {"warehouse", "accountant"}:
        raise NeedPurchase()
    if not getattr(request.state, "admin", False):
        raise NeedLogin(_next_path(request))


def require_accounts(request: Request) -> None:
    """Payments and ledgers. Warehouse staff stay on receipts and stock."""
    require_user(request)
    if getattr(request.state, "role", "") == "warehouse":
        raise NeedPurchase()


def require_purchase(request: Request) -> None:
    require_user(request)


def csrf_ok(request: Request, token: str | None) -> bool:
    expected = getattr(request.state, "csrf", "") or ""
    return bool(expected) and safe_eq(expected, token or "")

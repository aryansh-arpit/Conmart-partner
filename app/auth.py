"""Single shared admin password, stored only in the environment."""

from __future__ import annotations

import secrets

from fastapi import Request
from fastapi.responses import Response
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from app.config import Settings

COOKIE = "conmart_session"
MAX_AGE = 60 * 60 * 24 * 14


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
    if not isinstance(data, dict) or data.get("role") not in {"admin", "warehouse"}:
        return None
    return data


def write_session(response: Response, settings: Settings, role: str = "admin", name: str = "") -> None:
    token = _serializer(settings).dumps(
        {"role": role, "name": (name or "")[:80], "csrf": secrets.token_urlsafe(24)}
    )
    response.set_cookie(
        COOKIE,
        token,
        httponly=True,
        samesite="lax",
        secure=settings.env == "production",
        max_age=MAX_AGE,
        path="/",
    )


def clear_session(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/")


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
    if getattr(request.state, "role", "") not in {"admin", "warehouse"}:
        raise NeedLogin(_next_path(request))


def require_admin(request: Request) -> None:
    if getattr(request.state, "role", "") == "warehouse":
        raise NeedPurchase()
    if not getattr(request.state, "admin", False):
        raise NeedLogin(_next_path(request))


def require_purchase(request: Request) -> None:
    require_user(request)


def csrf_ok(request: Request, token: str | None) -> bool:
    expected = getattr(request.state, "csrf", "") or ""
    return bool(expected) and safe_eq(expected, token or "")

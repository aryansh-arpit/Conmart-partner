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
    if not isinstance(data, dict) or data.get("role") != "admin":
        return None
    return data


def write_session(response: Response, settings: Settings) -> None:
    token = _serializer(settings).dumps(
        {"role": "admin", "csrf": secrets.token_urlsafe(24)}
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


def require_admin(request: Request) -> None:
    if not getattr(request.state, "admin", False):
        nxt = request.url.path
        if request.url.query:
            nxt = f"{nxt}?{request.url.query}"
        raise NeedLogin(nxt)


def csrf_ok(request: Request, token: str | None) -> bool:
    expected = getattr(request.state, "csrf", "") or ""
    return bool(expected) and safe_eq(expected, token or "")

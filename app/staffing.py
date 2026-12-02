"""Per-person staff accounts. Shared env passwords stay as bootstrap only."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import struct
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import safe_eq, safe_next
from app.config import Settings
from app.models import Godown, LoginEvent, StaffGodown, StaffUser

try:
    from argon2 import PasswordHasher
    from argon2.exceptions import InvalidHashError, VerifyMismatchError
    from argon2.low_level import Type
except ImportError:  # pragma: no cover - installed via requirements
    PasswordHasher = None  # type: ignore
    InvalidHashError = VerifyMismatchError = Exception  # type: ignore
    Type = None  # type: ignore

ROLES = ("warehouse", "accountant", "admin")
WINDOW_SECONDS = 15 * 60
FAILURE_LIMIT = 5

_hasher = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=1, type=Type.ID) if PasswordHasher else None


class LoginResult:
    def __init__(self) -> None:
        self.ok = False
        self.status = 401
        self.error = "That mobile number or password did not match."
        self.role = ""
        self.name = ""
        self.staff_id: int | None = None
        self.godown_ids: list[int] | None = None
        self.city = ""
        self.must_change = False
        self.epoch = 0
        self.target = "/"


def hash_password(password: str) -> str:
    if _hasher is None:
        raise RuntimeError("argon2-cffi is not installed.")
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    if not password_hash or _hasher is None:
        return False
    try:
        return bool(_hasher.verify(password_hash, password))
    except (VerifyMismatchError, InvalidHashError):
        return False


def normalize_mobile(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    return digits


def _client_ip(request: Request) -> str:
    if request.client is None:
        return ""
    return (request.client.host or "")[:64]


def _bucket(app) -> dict:
    store = getattr(app.state, "login_failures", None)
    if store is None:
        store = {}
        app.state.login_failures = store
    return store


def _recent(app, key: str) -> list[float]:
    now = time.time()
    stamps = [stamp for stamp in _bucket(app).get(key, []) if now - stamp < WINDOW_SECONDS]
    _bucket(app)[key] = stamps
    return stamps


def too_many(app, key: str) -> bool:
    return len(_recent(app, key)) >= FAILURE_LIMIT


def failures_in_db(session: Session, login_id: str) -> bool:
    if not login_id:
        return False
    since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=WINDOW_SECONDS)
    count = session.scalar(
        select(func.count())
        .select_from(LoginEvent)
        .where(LoginEvent.login_id == login_id[:40], LoginEvent.success == 0, LoginEvent.at >= since)
    )
    return int(count or 0) >= FAILURE_LIMIT


def password_ok(password: str, mobile: str = "") -> str:
    if len(password) < 8 or len(password) > 80:
        return "Password should be 8 to 80 characters."
    if password.isdigit():
        return "Don't use only numbers."
    if mobile and password == mobile:
        return "Don't use the mobile number as the password."
    return ""


def new_totp_secret() -> str:
    return base64.b32encode(secrets_token()).decode("ascii").rstrip("=")


def secrets_token() -> bytes:
    import secrets

    return secrets.token_bytes(20)


def _totp_code(secret: str, when: int) -> str:
    padded = secret.strip().upper() + "=" * ((8 - len(secret.strip()) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    counter = int(when // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def verify_totp(secret: str, code: str) -> bool:
    import secrets

    digits = re.sub(r"\D", "", code or "")
    if len(digits) != 6 or not secret:
        return False
    now = int(time.time())
    for step in (-1, 0, 1):
        if secrets.compare_digest(_totp_code(secret, now + step * 30), digits):
            return True
    return False


def totp_uri(secret: str, account: str) -> str:
    label = quote(f"Conmart:{account or 'admin'}")
    return f"otpauth://totp/{label}?secret={secret}&issuer=Conmart&digits=6&period=30"


def note_failure(app, key: str) -> None:
    stamps = _recent(app, key)
    stamps.append(time.time())
    _bucket(app)[key] = stamps[-20:]


def clear_failures(app, key: str) -> None:
    _bucket(app).pop(key, None)


def _record(session: Session, login_id: str, success: bool, detail: str, ip: str) -> None:
    session.add(
        LoginEvent(
            login_id=(login_id or "")[:40],
            success=1 if success else 0,
            detail=detail[:200],
            ip=ip,
        )
    )


def _finish(result: LoginResult, *, role: str, name: str, nxt: str, must_change: bool) -> LoginResult:
    result.ok = True
    result.status = 200
    result.error = ""
    result.role = role
    result.name = name
    result.must_change = must_change
    if must_change:
        result.target = "/account/password"
        return result
    if role == "admin":
        result.target = safe_next(nxt)
        return result
    target = safe_next(nxt)
    result.target = target if target.startswith("/purchase") else "/purchase"
    return result


def _bootstrap(settings: Settings, role: str) -> tuple[str, str]:
    if role == "warehouse":
        if not settings.warehouse_password:
            return "", "Warehouse bootstrap is off. Ask an admin to create your account."
        return settings.warehouse_password, ""
    if role == "accountant":
        if not settings.accountant_password:
            return "", "Accountant bootstrap is off. Ask an admin to create your account."
        return settings.accountant_password, ""
    return settings.admin_password, ""


def authenticate(
    request: Request,
    session: Session,
    *,
    username: str,
    password: str,
    desk: str,
    nxt: str,
    settings: Settings,
    totp: str = "",
) -> LoginResult:
    result = LoginResult()
    ip = _client_ip(request)
    mobile = normalize_mobile(username)
    typed = (username or "").strip().lower()
    login_id = mobile if len(mobile) == 10 else typed[:40]
    keys = [f"id:{login_id or '-'}"]
    if ip:
        keys.append(f"ip:{ip}")
    if any(too_many(request.app, key) for key in keys) or failures_in_db(session, login_id):
        _record(session, login_id, False, "Too many tries", ip)
        result.status = 429
        result.error = "Too many tries. Wait 15 minutes."
        return result

    staff = None
    if len(mobile) == 10:
        staff = session.scalar(select(StaffUser).where(StaffUser.login_key == mobile))
    if staff is not None:
        if not staff.active:
            note_failure(request.app, keys[0])
            if len(keys) > 1:
                note_failure(request.app, keys[1])
            _record(session, mobile, False, "Account is off", ip)
            result.error = "This account is switched off. Ask an admin."
            return result
        if not verify_password(staff.password_hash, password):
            for key in keys:
                note_failure(request.app, key)
            _record(session, mobile, False, "Password did not match", ip)
            return result
        if staff.totp_secret and not verify_totp(staff.totp_secret, totp):
            for key in keys:
                note_failure(request.app, key)
            _record(session, mobile, False, "Authenticator code did not match", ip)
            result.error = "Enter the 6-digit code from your authenticator app."
            return result
        for key in keys:
            clear_failures(request.app, key)
        _record(session, mobile, True, "Staff signed in", ip)
        result.epoch = int(staff.session_epoch or 0)
        assigned = session.scalars(select(StaffGodown.godown_id).where(StaffGodown.staff_id == staff.id)).all()
        result.staff_id = staff.id
        result.godown_ids = [int(item) for item in assigned]
        result.city = staff.city or ""
        return _finish(
            result,
            role=staff.role if staff.role in ROLES else "warehouse",
            name=staff.name,
            nxt=nxt,
            must_change=bool(staff.must_change_password),
        )

    if login_id and login_id not in {"admin", "accountant", "warehouse"} and not desk:
        for key in keys:
            note_failure(request.app, key)
        _record(session, login_id, False, "No staff account", ip)
        return result

    role = desk if desk in ROLES else (login_id if login_id in ROLES else "admin")
    if role == "warehouse" and session.scalar(select(StaffUser.id).where(StaffUser.role == "admin", StaffUser.active == 1)):
        _record(session, login_id or role, False, "Warehouse bootstrap is off", ip)
        result.status = 403
        result.error = "The shared warehouse password is off. Sign in with your mobile number."
        return result
    expected, problem = _bootstrap(settings, role)
    if problem:
        _record(session, login_id or role, False, problem, ip)
        result.status = 403
        result.error = problem
        return result
    if not safe_eq(password, expected):
        for key in keys:
            note_failure(request.app, key)
        _record(session, login_id or role, False, "Bootstrap password did not match", ip)
        return result
    for key in keys:
        clear_failures(request.app, key)
    _record(session, login_id or role, True, f"Bootstrap {role}", ip)
    return _finish(result, role=role, name="", nxt=nxt, must_change=False)


def scope_godowns(session: Session, request: Request) -> list[Godown] | None:
    """None means every godown. A list is the staff member's assignment."""
    if getattr(request.state, "staff_id", None) is None:
        return None
    rows = list(session.scalars(select(Godown).where(Godown.active == 1).order_by(Godown.city, Godown.name)).all())
    explicit = getattr(request.state, "godown_ids", None) or []
    if explicit:
        allowed = {int(item) for item in explicit}
        return [row for row in rows if row.id in allowed]
    city = (getattr(request.state, "city", "") or "").strip().lower()
    if city:
        return [row for row in rows if (row.city or "").lower() == city]
    if getattr(request.state, "role", "") == "admin":
        return None
    return []


def owns_godown(scope: list[Godown] | None, godown_id: int | None) -> bool:
    if scope is None:
        return True
    if godown_id is None:
        return False
    return any(row.id == int(godown_id) for row in scope)

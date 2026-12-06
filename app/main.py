"""Kaarigar Partner — Conmart referral commission desk."""

from __future__ import annotations

import logging
import os
import sys
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.auth import NeedLogin, NeedPurchase, read_session, safe_next, session_is_stale, write_session
from app.config import Settings
from app.db import init_db, make_engine, session_factory
from app.hyperzod_coupons import HyperzodCoupons
from app.messaging import build_notifier
from app.inventory.hyperzod import HyperzodStock
from app.inventory.sync import start_retry_worker
from app.routes import admin, books, purchase, quotes, staff, tryshop, webhook
from app.seed import seed

log = logging.getLogger("conmart")

_WAREHOUSE_PREFIXES = (
    "/purchase/bills",
    "/purchase/suppliers",
    "/purchase/reports",
    "/purchase/ledger",
    "/purchase/po",
    "/purchase/debit",
    "/purchase/payments",
    "/purchase/outstanding",
    "/purchase/gst",
    "/purchase/day",
    "/purchase/cash",
    "/purchase/party",
    "/purchase/labels",
    "/staff",
    "/quotes",
)


def _warehouse_blocked(path: str) -> bool:
    return any(path == prefix or path.startswith(prefix + "/") for prefix in _WAREHOUSE_PREFIXES)


def _warehouse_write_blocked(path: str, method: str) -> bool:
    """Catalog edits and stock corrections stay with accounts. Photo adds are checked in the handler."""
    if method not in {"POST", "PUT", "PATCH", "DELETE"}:
        return False
    if path.startswith("/purchase/products"):
        return True
    if path.startswith("/purchase/catalog") and not path.endswith("/photos"):
        return True
    if path.startswith("/purchase/reconcile") or path == "/purchase/queue/run":
        return True
    return False


_REMOVED_EXACT = {"/purchase/bills", "/purchase/register.csv", "/purchase/register.xlsx"}
_REMOVED_PREFIXES = (
    "/purchase/debit",
    "/purchase/payments",
    "/purchase/outstanding",
    "/purchase/gst",
    "/purchase/grn",
    "/purchase/godowns",
    "/purchase/suppliers",
    "/purchase/ledger",
    "/purchase/audit",
)


def _removed_desk(path: str, method: str) -> bool:
    """Pages taken off the purchase desk. Bill entry and posting stay."""
    if path in _REMOVED_EXACT:
        # POST /purchase/bills creates a bill. Only the register page is gone.
        if path == "/purchase/bills" and method not in {"GET", "HEAD"}:
            return False
        return True
    return any(path == prefix or path.startswith(prefix + "/") or path.startswith(prefix + ".") for prefix in _REMOVED_PREFIXES)


def _configure_logging() -> None:
    if log.handlers:
        return
    log.setLevel(logging.INFO)
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(handler)


def create_app(settings: Settings | None = None) -> FastAPI:
    _configure_logging()
    settings = settings or Settings.from_env()
    engine = make_engine(settings.database_url)
    init_db(engine)
    factory = session_factory(engine)
    with factory() as session:
        seed(session)
        session.commit()

    app = FastAPI(title="Kaarigar Partner", docs_url=None, redoc_url=None, debug=False)
    app.state.settings = settings
    app.state.session_factory = factory
    app.state.notifier = build_notifier(settings)
    app.state.hyperzod = HyperzodCoupons(settings)
    app.state.stock = HyperzodStock(settings)

    static_dir = Path(__file__).resolve().parent / "static"
    app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")
    app.include_router(webhook.router)
    app.include_router(tryshop.router)
    app.include_router(admin.router)
    app.include_router(purchase.router)
    app.include_router(books.router)
    app.include_router(staff.router)
    app.include_router(quotes.router)
    start_retry_worker(app)

    @app.middleware("http")
    async def attach_session(request: Request, call_next):
        data = read_session(request, settings)
        role = (data or {}).get("role") or ""
        request.state.role = role
        request.state.admin = role == "admin"
        request.state.signed_in = role in {"admin", "warehouse", "accountant"}
        request.state.actor_name = (data or {}).get("name") or ""
        request.state.csrf = (data or {}).get("csrf", "")
        request.state.staff_id = (data or {}).get("staff_id")
        request.state.must_change = bool((data or {}).get("must_change"))
        request.state.city = (data or {}).get("city") or ""
        if data and "godown_ids" in data:
            request.state.godown_ids = [int(item) for item in (data.get("godown_ids") or [])]
        else:
            request.state.godown_ids = None
        path = request.url.path
        if request.state.must_change and request.state.signed_in and path not in {"/account/password", "/logout", "/login"} and not path.startswith("/static"):
            return RedirectResponse("/account/password", status_code=303)
        if _removed_desk(path, request.method):
            return RedirectResponse("/purchase", status_code=303)
        if role == "warehouse" and (_warehouse_blocked(path) or _warehouse_write_blocked(path, request.method)):
            return RedirectResponse("/purchase", status_code=303)
        if data and data.get("staff_id") is not None:
            with factory() as session:
                from app.models import StaffUser

                epoch = session.scalar(select(StaffUser.session_epoch).where(StaffUser.id == int(data["staff_id"])))
            if epoch is None or int(data.get("epoch") or 0) != int(epoch or 0):
                data = None
                request.state.role = ""
                request.state.admin = False
                request.state.signed_in = False
                request.state.csrf = ""
                request.state.staff_id = None
        response = await call_next(request)
        if data and session_is_stale(data):
            write_session(
                response,
                settings,
                data.get("role") or "",
                data.get("name") or "",
                staff_id=data.get("staff_id"),
                godown_ids=data.get("godown_ids"),
                city=data.get("city") or "",
                must_change=bool(data.get("must_change")),
                csrf=data.get("csrf") or "",
                sid=data.get("sid") or "",
                epoch=int(data.get("epoch") or 0),
            )
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data: https:; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; script-src 'self'; "
            "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        )
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if settings.env == "production":
            response.headers["Strict-Transport-Security"] = "max-age=15552000; includeSubDomains"
        if not request.url.path.startswith("/static"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(NeedLogin)
    async def _login(_request: Request, exc: NeedLogin):
        return RedirectResponse(f"/login?next={quote(safe_next(exc.nxt))}", status_code=303)

    @app.exception_handler(NeedPurchase)
    async def _purchase(_request: Request, _exc: NeedPurchase):
        return RedirectResponse("/purchase", status_code=303)

    @app.exception_handler(Exception)
    async def _unexpected(_request: Request, exc: Exception):
        from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
        from fastapi.exceptions import RequestValidationError
        from starlette.exceptions import HTTPException as StarletteHTTPException

        if isinstance(exc, StarletteHTTPException):
            return await http_exception_handler(_request, exc)
        if isinstance(exc, RequestValidationError):
            return await request_validation_exception_handler(_request, exc)
        log.exception("Request failed")
        return PlainTextResponse("Something went wrong.", status_code=500)

    @app.get("/health")
    def health():
        return {"ok": True, "service": "conmart-partner"}

    if settings.admin_password_is_default:
        log.warning("ADMIN_PASSWORD is unset. Local login password is conmart-local.")
    if settings.env == "production" and settings.webhook_open:
        log.warning("WEBHOOK_SECRET is empty. Anyone who can reach the URL can post orders.")
    log.info("Messaging mode: %s", settings.messaging_mode)
    return app


if "pytest" not in sys.modules:
    app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "43123")),
        proxy_headers=True,
    )

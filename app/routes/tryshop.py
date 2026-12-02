"""Practice shop at /try. Orders stay in this database and are marked TEST."""

from __future__ import annotations

import re
import secrets
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from itsdangerous import BadSignature, URLSafeSerializer
from sqlalchemy.orm import Session

from app.money import format_inr, from_paise
from app.routes.admin import templates
from app.routes.webhook import get_session
from app.testshop.catalog import by_id, categories, products
from app.testshop.checkout import PAYMENT, checkout_ready, quote, save_test_order
from app.testshop.cities import CITIES, judge_pin

router = APIRouter()
CART_COOKIE = "cm_try_cart"
GATE_COOKIE = "cm_try_gate"


def _sign(request: Request) -> URLSafeSerializer:
    return URLSafeSerializer(request.app.state.settings.secret_key, salt="conmart-try")


def _cart(request: Request) -> dict[str, int]:
    raw = request.cookies.get(CART_COOKIE)
    if not raw:
        return {}
    try:
        data = _sign(request).loads(raw)
    except BadSignature:
        return {}
    items = data.get("items") if isinstance(data, dict) else None
    if not isinstance(items, dict):
        return {}
    clean: dict[str, int] = {}
    for key, qty in items.items():
        try:
            count = int(qty)
        except (TypeError, ValueError):
            continue
        if count > 0:
            clean[str(key)[:64]] = min(count, 99)
    return clean


def _write_cart(response: RedirectResponse, request: Request, items: dict[str, int]) -> None:
    token = _sign(request).dumps({"items": items})
    response.set_cookie(
        CART_COOKIE,
        token,
        httponly=True,
        samesite="lax",
        secure=request.app.state.settings.env == "production",
        max_age=60 * 60 * 24 * 14,
        path="/try",
    )


def _gated(request: Request) -> bool:
    password = request.app.state.settings.test_shop_password
    if not password:
        return False
    raw = request.cookies.get(GATE_COOKIE) or ""
    try:
        return _sign(request).loads(raw) == "open"
    except BadSignature:
        return False


def _need_gate(request: Request) -> RedirectResponse | None:
    if request.url.path == "/try/unlock":
        return None
    if _gated(request) or not request.app.state.settings.test_shop_password:
        return None
    return RedirectResponse("/try/unlock", status_code=303)


def _rupee(paise: int) -> str:
    return format_inr(from_paise(paise))


def _lines(session: Session, request: Request) -> list[dict]:
    settings = request.app.state.settings
    rows = []
    for product_id, qty in _cart(request).items():
        product = by_id(session, settings, product_id)
        if product is None:
            continue
        row = dict(product)
        row["qty"] = qty
        row["line_paise"] = product["price_paise"] * qty
        rows.append(row)
    return rows


def _page(request: Request, name: str, status_code: int = 200, **context):
    pin = request.cookies.get("cm_try_pin") or ""
    judged = judge_pin(pin) if pin else {"status": "empty", "code": ""}
    context.update(
        gate=bool(request.app.state.settings.test_shop_password),
        pin=judged,
        cities=CITIES,
        count=sum(_cart(request).values()),
        rupee=_rupee,
    )
    response = templates.TemplateResponse(request, name, context, status_code=status_code)
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return response


@router.get("/try/unlock", response_class=HTMLResponse)
def unlock_form(request: Request):
    return _page(request, "try/unlock.html", error="")


@router.post("/try/unlock")
def unlock_post(request: Request, password: str = Form("")):
    expected = request.app.state.settings.test_shop_password
    matches = bool(expected) and len(password) == len(expected) and secrets.compare_digest(password, expected)
    if not matches:
        page = _page(request, "try/unlock.html", error="That password did not match.")
        page.status_code = 400
        return page
    response = RedirectResponse("/try", status_code=303)
    response.set_cookie(
        GATE_COOKIE,
        _sign(request).dumps("open"),
        httponly=True,
        samesite="lax",
        secure=request.app.state.settings.env == "production",
        max_age=60 * 60 * 12,
        path="/try",
    )
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return response


@router.get("/try", response_class=HTMLResponse)
def home(request: Request, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    rows = products(session, request.app.state.settings)
    return _page(request, "try/home.html", categories=categories(rows), products=rows[:8])


@router.post("/try/pin")
def set_pin(request: Request, pincode: str = Form("")):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    path = urlparse(request.headers.get("referer") or "").path
    if not path.startswith("/try"):
        path = "/try"
    response = RedirectResponse(path, status_code=303)
    response.set_cookie(
        "cm_try_pin",
        "".join(ch for ch in pincode if ch.isdigit())[:6],
        httponly=True,
        samesite="lax",
        secure=request.app.state.settings.env == "production",
        max_age=60 * 60 * 24 * 30,
        path="/try",
    )
    return response


@router.get("/try/c/{name}", response_class=HTMLResponse)
def category(request: Request, name: str, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    rows = [row for row in products(session, request.app.state.settings) if row["category"] == name]
    return _page(request, "try/category.html", title=name, products=rows)


@router.get("/try/p/{product_id}", response_class=HTMLResponse)
def product(request: Request, product_id: str, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    item = by_id(session, request.app.state.settings, product_id)
    if item is None:
        return _page(request, "try/missing.html", status_code=404)
    return _page(request, "try/product.html", product=item)


@router.post("/try/cart/add")
def add(request: Request, product_id: str = Form(""), qty: str = Form("1")):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    items = _cart(request)
    try:
        count = max(1, min(99, int(qty)))
    except ValueError:
        count = 1
    key = product_id.strip()[:64]
    if key:
        items[key] = min(99, items.get(key, 0) + count)
    response = RedirectResponse("/try/cart", status_code=303)
    _write_cart(response, request, items)
    return response


@router.post("/try/cart/qty")
def set_qty(request: Request, product_id: str = Form(""), qty: str = Form("1")):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    items = _cart(request)
    key = product_id.strip()[:64]
    try:
        count = int(qty)
    except ValueError:
        count = 1
    if count <= 0:
        items.pop(key, None)
    else:
        items[key] = min(99, count)
    response = RedirectResponse("/try/cart", status_code=303)
    _write_cart(response, request, items)
    return response


@router.get("/try/cart", response_class=HTMLResponse)
def cart(request: Request, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    rows = _lines(session, request)
    pin = judge_pin(request.cookies.get("cm_try_pin") or "")
    priced = None
    if pin.get("status") == "ok":
        priced = quote(rows, pin["city"])
    return _page(request, "try/cart.html", lines=rows, priced=priced)


@router.get("/try/checkout", response_class=HTMLResponse)
def checkout_form(request: Request, session: Session = Depends(get_session), coupon: str = ""):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    rows = _lines(session, request)
    ready = checkout_ready(request.cookies.get("cm_try_pin") or "")
    priced = quote(rows, ready["city"], 150 if coupon.strip().upper() == "YUSUF50" and ready.get("ok") else 0) if ready.get("ok") else None
    return _page(
        request,
        "try/checkout.html",
        lines=rows,
        ready=ready,
        priced=priced,
        coupon=coupon.strip().upper(),
        payment=PAYMENT,
        error="",
        values={"name": "", "phone": "", "address": ""},
    )


@router.post("/try/checkout")
def checkout_post(
    request: Request,
    session: Session = Depends(get_session),
    name: str = Form(""),
    phone: str = Form(""),
    address: str = Form(""),
    coupon: str = Form(""),
):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    rows = _lines(session, request)
    ready = checkout_ready(request.cookies.get("cm_try_pin") or "")
    code = coupon.strip().upper()
    values = {"name": name.strip(), "phone": phone.strip(), "address": address.strip()}
    error = ""
    if not ready.get("ok"):
        error = ready.get("error") or "Check the pincode."
    elif len(values["name"]) < 2 or not re.fullmatch(r"[6-9]\d{9}", re.sub(r"\D", "", values["phone"])[-10:] if values["phone"] else ""):
        error = "Add a name and a 10-digit mobile number."
    elif len(values["address"]) < 8:
        error = "Add the site address."
    coupon_bps = 150 if code == "YUSUF50" else 0
    if code and code != "YUSUF50":
        error = error or "That code is not on the test shop."
    priced = quote(rows, ready["city"], coupon_bps) if ready.get("ok") else {"ok": False, "error": error}
    if priced.get("ok") and not error:
        phone_digits = re.sub(r"\D", "", values["phone"])[-10:]
        order = save_test_order(
            session,
            lines=rows,
            city_name=ready["city"]["name"],
            pincode=ready["code"],
            name=values["name"],
            phone=phone_digits,
            address=values["address"],
            coupon=code,
            priced=priced,
        )
        session.commit()
        response = RedirectResponse(f"/try/done/{order.id}", status_code=303)
        _write_cart(response, request, {})
        response.headers["X-Robots-Tag"] = "noindex, nofollow"
        return response
    if not error:
        error = priced.get("error") or "Could not place the test order."
    page = _page(
        request,
        "try/checkout.html",
        lines=rows,
        ready=ready,
        priced=priced if priced.get("ok") else None,
        coupon=code,
        payment=PAYMENT,
        error=error,
        values=values,
    )
    page.status_code = 400
    return page


@router.get("/try/done/{order_id}", response_class=HTMLResponse)
def done(request: Request, order_id: int, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    from app.models import Order

    order = session.get(Order, order_id)
    if order is None or order.source != "test":
        return _page(request, "try/missing.html", status_code=404)
    return _page(request, "try/done.html", order=order, payment=PAYMENT)

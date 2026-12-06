"""Practice shop at /try. Orders stay in this database and are marked TEST."""

from __future__ import annotations

import math
import re
import secrets
from urllib.parse import quote as urlquote, urlparse

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse
from itsdangerous import BadSignature, URLSafeSerializer
from sqlalchemy.orm import Session

from app.money import format_inr, from_paise
from app.routes.admin import templates
from app.routes.webhook import get_session
from app.testshop.calc import (
    MIXES,
    PAINT_COVERAGE,
    TILE_WASTAGE,
    calculator_for,
    concrete,
    paint,
    paint_area_sqft,
    products_for,
    tiles,
    tmt_kg,
    tmt_lengths,
    to_feet,
    to_metres,
)
from app.testshop.catalog import by_id, categories, products
from app.testshop.checkout import PAYMENT, checkout_ready, quote, save_test_order
from app.testshop.cities import CITIES, judge_pin
from app.testshop.i18n import delivery_claim, eta_line, text
from app.testshop.leads import allow, phone_ok, save_quote, store_file

MAX_QTY = 999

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
            clean[str(key)[:64]] = min(count, MAX_QTY)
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


def _lang(request: Request) -> str:
    picked = request.cookies.get("cm_try_lang") or ""
    if picked in {"en", "hi"}:
        return picked
    return "en"


def _service_city(judged: dict) -> dict:
    if judged.get("status") == "ok" and judged.get("city"):
        return judged["city"]
    enabled = [city for city in CITIES if city["enabled"]]
    return enabled[0] if enabled else CITIES[0]


def _claims(request: Request, judged: dict, lang: str) -> list[str]:
    settings = request.app.state.settings
    city = _service_city(judged)
    claims = [text(lang, "gst"), delivery_claim(city, lang)]
    if settings.trust_genuine:
        claims.append(text(lang, "genuine"))
    if settings.trust_returns:
        claims.append(text(lang, "returns"))
    return claims


def _nudge(request: Request, rows: list[dict]) -> dict | None:
    settings = request.app.state.settings
    threshold = settings.free_delivery_threshold_inr
    fee = settings.delivery_fee_inr
    if threshold is None or fee is None:
        return None
    subtotal = sum(row["line_paise"] for row in rows) / 100
    if threshold <= 0 or subtotal >= threshold:
        return {"free": True, "progress": 100, "short": 0, "fee": 0, "threshold": threshold}
    gap = threshold - subtotal
    return {
        "free": False,
        "progress": min(100, round(subtotal / threshold * 100)),
        "short": int(math.ceil(gap - 1e-9)),
        "fee": fee,
        "threshold": threshold,
    }


def _whatsapp(request: Request, body: str) -> str:
    number = request.app.state.settings.whatsapp_number
    if not number:
        return ""
    return f"https://wa.me/{number}?text={urlquote(body)}"


def _page(request: Request, name: str, status_code: int = 200, **context):
    pin = request.cookies.get("cm_try_pin") or ""
    judged = judge_pin(pin) if pin else {"status": "empty", "code": ""}
    lang = _lang(request)
    live = [city["name"] for city in CITIES if city["enabled"]]
    context.update(
        gate=bool(request.app.state.settings.test_shop_password),
        pin=judged,
        cities=CITIES,
        count=sum(_cart(request).values()),
        rupee=_rupee,
        lang=lang,
        t=lambda key: text(lang, key),
        claims=_claims(request, judged, lang),
        live_names=", ".join(live),
        eta=eta_line(judged["city"], lang) if judged.get("status") == "ok" else "",
        whatsapp_number=request.app.state.settings.whatsapp_number,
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
    return _page(request, "try/category.html", title=name, products=rows, calc=calculator_for(name))


@router.get("/try/p/{product_id}", response_class=HTMLResponse)
def product(request: Request, product_id: str, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    item = by_id(session, request.app.state.settings, product_id)
    if item is None:
        return _page(request, "try/missing.html", status_code=404)
    return _page(request, "try/product.html", product=item, calc=calculator_for(item["category"]))


@router.post("/try/cart/add")
def add(request: Request, product_id: str = Form(""), qty: str = Form("1")):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    items = _cart(request)
    try:
        count = max(1, min(MAX_QTY, int(qty)))
    except ValueError:
        count = 1
    key = product_id.strip()[:64]
    if key:
        items[key] = min(MAX_QTY, items.get(key, 0) + count)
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
        items[key] = min(MAX_QTY, count)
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
    lines_text = "\n".join(f"{row['name']} x {row['qty']}" for row in rows)
    return _page(
        request,
        "try/cart.html",
        lines=rows,
        priced=priced,
        nudge=_nudge(request, rows),
        wa=_whatsapp(request, lines_text or "Conmart list"),
        items_query=urlquote(lines_text),
    )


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


@router.post("/try/lang")
def set_lang(request: Request, lang: str = Form("en")):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    path = urlparse(request.headers.get("referer") or "").path
    if not path.startswith("/try"):
        path = "/try"
    response = RedirectResponse(path, status_code=303)
    response.set_cookie(
        "cm_try_lang",
        "hi" if lang == "hi" else "en",
        httponly=False,
        samesite="lax",
        secure=request.app.state.settings.env == "production",
        max_age=60 * 60 * 24 * 365,
        path="/try",
    )
    return response


def _number(raw: str) -> float | None:
    try:
        value = float(str(raw).strip())
    except (TypeError, ValueError):
        return None
    if value < 0:
        return None
    return value


@router.get("/try/calculators", response_class=HTMLResponse)
def calculators(request: Request):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    return _page(request, "try/calculators.html")


@router.get("/try/calculators/{slug}", response_class=HTMLResponse)
def calculator(request: Request, slug: str, session: Session = Depends(get_session)):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    if slug not in {"cement", "tmt", "tiles", "paint"}:
        return _page(request, "try/missing.html", status_code=404)
    result, error = _calc_result(slug, request.query_params)
    rows = products(session, request.app.state.settings)
    brands = products_for(slug, rows) if result and result.get("ok") else []
    return _page(
        request,
        "try/calculator.html",
        slug=slug,
        result=result,
        error=error,
        brands=brands,
        values=dict(request.query_params),
        mixes=list(MIXES),
        layouts=list(TILE_WASTAGE),
        paint_types=list(PAINT_COVERAGE),
    )


@router.post("/try/calculators/{slug}/add")
def calculator_add(request: Request, slug: str, session: Session = Depends(get_session), product_id: str = Form(""), qty: str = Form("1")):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    item = by_id(session, request.app.state.settings, product_id.strip())
    if item is None or calculator_for(item["category"]) != slug:
        return RedirectResponse(f"/try/calculators/{slug}", status_code=303)
    try:
        count = max(1, min(MAX_QTY, int(qty)))
    except ValueError:
        count = 1
    items = _cart(request)
    items[item["id"]] = count
    response = RedirectResponse("/try/cart", status_code=303)
    _write_cart(response, request, items)
    return response


def _calc_result(slug: str, params) -> tuple[dict | None, str]:
    if not params.get("length") and not params.get("kg") and slug != "tmt":
        return None, ""
    if slug == "tmt" and not params.get("length") and not params.get("kg"):
        return None, ""
    wastage = _number(params.get("wastage") or "")
    if slug == "cement":
        length = _number(params.get("length") or "")
        width = _number(params.get("width") or "")
        thick = _number(params.get("thickness") or "")
        count = _number(params.get("count") or "1") or 1
        unit = params.get("unit") or "m"
        grade = params.get("grade") or "M20"
        if wastage is None:
            wastage = 3
        if None in {length, width, thick} or length <= 0 or width <= 0 or thick <= 0 or wastage > 10:
            return None, "Check the size and wastage (0 to 10)."
        volume = to_metres(length, unit) * to_metres(width, unit) * to_metres(thick, unit) * count
        result = concrete(volume, grade, wastage)
        if not result.get("ok"):
            return None, "That mix is not in the table."
        result["qty"] = result["bags"]
        result["unit"] = "bags"
        return result, ""
    if slug == "tmt":
        if wastage is None:
            wastage = 5
        if wastage > 10:
            return None, "Wastage should be 0 to 10."
        diameter = _number(params.get("diameter") or "12") or 12
        if params.get("kg"):
            kg = _number(params.get("kg") or "")
            if kg is None or kg <= 0:
                return None, "Enter the weight in kg."
            result = tmt_kg(diameter, kg, wastage)
        else:
            length = _number(params.get("length") or "")
            pieces = _number(params.get("count") or "1") or 1
            if length is None or length <= 0:
                return None, "Enter the length."
            unit = params.get("unit") or "m"
            metres = to_metres(length, unit) * pieces
            result = tmt_lengths([(diameter, metres)], wastage)
        if not result.get("ok"):
            return None, "Enter a diameter and a length or a weight."
        result["qty"] = result["lines"][0]["bars"]
        result["unit"] = "bars"
        return result, ""
    if slug == "tiles":
        length = _number(params.get("length") or "")
        width = _number(params.get("width") or "")
        unit = params.get("unit") or "ft"
        layout = params.get("layout") or "straight"
        coverage = _number(params.get("coverage") or "16") or 16
        if wastage is None:
            wastage = TILE_WASTAGE.get(layout, 10)
        if None in {length, width} or length <= 0 or width <= 0:
            return None, "Enter the room size."
        if unit == "m":
            net = length * width * 10.76
        else:
            net = length * width
        opening = _number(params.get("opening") or "0") or 0
        if unit == "m":
            opening *= 10.76
        net = max(net - opening, 0)
        result = tiles(net, wastage, coverage)
        if not result.get("ok"):
            return None, "Enter the room and the box coverage."
        result["qty"] = result["boxes"]
        result["unit"] = "boxes"
        return result, ""
    length = _number(params.get("length") or "")
    width = _number(params.get("width") or "")
    height = _number(params.get("height") or "")
    unit = params.get("unit") or "ft"
    kind = params.get("kind") or "interior"
    coats = int(_number(params.get("coats") or "2") or 2)
    coverage = _number(params.get("coverage") or "")
    if coverage is None or coverage <= 0:
        coverage = PAINT_COVERAGE.get(kind, 140)
    pack = _number(params.get("pack") or "1") or 1
    if None in {length, width, height} or min(length, width, height) <= 0:
        return None, "Enter the room size."
    doors = int(_number(params.get("doors") or "0") or 0)
    windows = int(_number(params.get("windows") or "0") or 0)
    length_ft = to_feet(length, unit if unit in {"m", "ft"} else "ft")
    width_ft = to_feet(width, unit if unit in {"m", "ft"} else "ft")
    height_ft = to_feet(height, unit if unit in {"m", "ft"} else "ft")
    area = paint_area_sqft(length_ft, width_ft, height_ft, [21.0] * doors + [16.0] * windows, params.get("ceiling") == "1")
    result = paint(area, coverage, coats, pack)
    if not result.get("ok"):
        return None, "Enter the room size."
    result["qty"] = result["tins"]
    result["unit"] = "tins"
    return result, ""


@router.get("/try/quote", response_class=HTMLResponse)
def quote_form(request: Request, items: str = ""):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    body = items.strip() or "Conmart material list"
    return _quote_page(request, items=items[:4000], error="", saved=None, wa=_whatsapp(request, body))


@router.post("/try/quote")
def quote_post(
    request: Request,
    session: Session = Depends(get_session),
    name: str = Form(""),
    phone: str = Form(""),
    pincode: str = Form(""),
    items: str = Form(""),
    form_token: str = Form(""),
    website: str = Form(""),
    upload: UploadFile | None = File(None),
):
    blocked = _need_gate(request)
    if blocked:
        return blocked
    if not _form_ok(request, form_token):
        return _quote_page(request, items=items, error="Open the form again and resubmit.", saved=None, status=400)
    if website.strip():
        return _quote_page(request, items="", error="", saved={"public_id": ""})
    ip = request.client.host if request.client else ""
    if not allow(ip):
        return _quote_page(request, items=items, error="Too many lists from this network. Try again in an hour.", saved=None, status=429)
    clean_phone = phone_ok(phone)
    code = "".join(ch for ch in pincode if ch.isdigit())[:6]
    if len(name.strip()) < 2 or not clean_phone or len(code) != 6 or len(items.strip()) < 2:
        return _quote_page(request, items=items, error="Add a name, a 10-digit mobile, a 6-digit pincode, and the list.", saved=None, status=400, name=name, phone=phone, pincode=pincode)
    try:
        stored, original = store_file(request.app.state.settings, upload)
    except ValueError as exc:
        message = "The file must be 8 MB or smaller." if str(exc) == "file-big" else "The file must be a JPG, PNG, WEBP, or PDF."
        return _quote_page(request, items=items, error=message, saved=None, status=400, name=name, phone=phone, pincode=pincode)
    row = save_quote(session, name=name, phone=clean_phone, pincode=code, items=items, stored=stored, original=original)
    body = f"{name.strip()}\n{code}\n{items.strip()}"
    return _quote_page(request, items="", error="", saved=row, wa=_whatsapp(request, body))


def _form_token(request: Request) -> str:
    return _sign(request).dumps("quote")


def _form_ok(request: Request, token: str) -> bool:
    try:
        return _sign(request).loads(token) == "quote"
    except BadSignature:
        return False


def _quote_page(request: Request, *, items: str, error: str, saved, status: int = 200, name: str = "", phone: str = "", pincode: str = "", wa: str = ""):
    page = _page(
        request,
        "try/quote.html",
        items=items,
        error=error,
        saved=saved,
        form_token=_form_token(request),
        values={"name": name, "phone": phone, "pincode": pincode},
        wa=wa,
        status_code=status,
    )
    page.status_code = status
    return page

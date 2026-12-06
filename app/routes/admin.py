"""Password-protected desk for partners, orders, payouts and webhook logs."""

from __future__ import annotations

import csv
import io
import json
import re
from datetime import date, datetime
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from fastapi.templating import Jinja2Templates
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth import clear_session, csrf_ok, read_session, require_admin, require_user, revoke_sid, write_session
from app.staffing import authenticate
from app.config import CITIES, PARTNER_STATUSES, TRADES, Settings
from app.dates import IST, format_ist, monday_of, today_ist, week_label, week_range
from app.engine import apply_parsed
from app.hyperzod_coupons import coupon_checklist
from app.ledger import add_ledger, balance_paise
from app.messaging import messaging_badge
from app.models import LedgerEntry, Message, Order, Partner, WebhookEvent
from app.money import format_inr, from_paise, to_paise
from app.parse import parse_money, parse_webhook
from app.payouts import mark_paid, payout_for, send_empty_note, week_movement_paise
from app.routes.webhook import get_session

router = APIRouter()
templates = Jinja2Templates(directory=str(Path(__file__).resolve().parent.parent / "templates"))
templates.env.filters["inr"] = lambda value: "—" if value is None else format_inr(value)
templates.env.filters["paise"] = lambda value: "—" if value is None else format_inr(from_paise(value))
templates.env.filters["ist"] = format_ist

STATUS_FOR_FORM = [
    ("pending", "Pending"),
    ("accepted", "Accepted"),
    ("ready", "Ready"),
    ("collected", "Collected"),
    ("completed", "Completed / delivered"),
    ("cancelled", "Cancelled"),
    ("refunded", "Refunded"),
]
EVENT_FOR = {
    "pending": "order.pending",
    "accepted": "order.accepted",
    "ready": "order.ready",
    "collected": "order.collected",
    "completed": "order.completed",
    "cancelled": "order.cancelled",
    "refunded": "order.refunded",
}


def _redirect(path: str, msg: str | None = None) -> RedirectResponse:
    if msg:
        sep = "&" if "?" in path else "?"
        path = f"{path}{sep}msg={quote(msg)}"
    return RedirectResponse(path, status_code=303)


def render(request: Request, name: str, status_code: int = 200, **context):
    settings: Settings = request.app.state.settings
    label, tone = messaging_badge(settings)
    context.update(
        settings=settings,
        admin=getattr(request.state, "admin", False),
        csrf=getattr(request.state, "csrf", "") or "",
        msg=request.query_params.get("msg", ""),
        messaging_label=label,
        messaging_tone=tone,
        cities=CITIES,
        trades=TRADES,
    )
    return templates.TemplateResponse(request, name, context, status_code=status_code)


def _like(raw: str) -> str:
    cleaned = raw.replace("\\", "").replace("%", "").replace("_", "")
    return f"%{cleaned}%"


def _webhook_url(request: Request) -> str:
    settings: Settings = request.app.state.settings
    base = settings.app_base_url or str(request.base_url).rstrip("/")
    return f"{base}/webhooks/hyperzod"


@router.get("/login", response_class=HTMLResponse)
def login_form(request: Request):
    if getattr(request.state, "must_change", False):
        return _redirect("/account/password")
    if request.state.admin:
        return _redirect("/")
    if getattr(request.state, "role", "") in {"warehouse", "accountant"}:
        return _redirect("/purchase")
    return render(request, "login.html")


@router.post("/login")
def login_submit(
    request: Request,
    password: str = Form(""),
    nxt: str = Form("/"),
    desk: str = Form(""),
    name: str = Form(""),
    username: str = Form(""),
    totp: str = Form(""),
    session: Session = Depends(get_session),
):
    settings: Settings = request.app.state.settings
    result = authenticate(
        request,
        session,
        username=username,
        password=password,
        desk=desk,
        nxt=nxt,
        settings=settings,
        totp=totp,
    )
    if not result.ok:
        return render(request, "login.html", status_code=result.status, error=result.error)
    response = _redirect(result.target)
    display = name.strip() or result.name
    write_session(
        response,
        settings,
        result.role,
        display,
        staff_id=result.staff_id,
        godown_ids=result.godown_ids,
        city=result.city,
        must_change=result.must_change,
        epoch=result.epoch,
    )
    return response


@router.post("/logout")
def logout(request: Request, session: Session = Depends(get_session), csrf: str = Form("")):
    require_user(request)
    if not csrf_ok(request, csrf):
        return _redirect("/login", "That page expired. Open it again.")
    data = read_session(request, request.app.state.settings)
    if data and data.get("sid"):
        revoke_sid(request, str(data["sid"]))
    staff_id = getattr(request.state, "staff_id", None)
    if staff_id:
        from app.models import StaffUser

        staff = session.get(StaffUser, int(staff_id))
        if staff is not None:
            staff.session_epoch = int(staff.session_epoch or 0) + 1
    response = _redirect("/login")
    clear_session(response, request.app.state.settings)
    return response


@router.get("/", response_class=HTMLResponse)
def dashboard(request: Request, session: Session = Depends(get_session)):
    require_admin(request)
    partner_count = session.scalar(select(func.count()).select_from(Partner)) or 0
    pending = from_paise(int(session.scalar(select(func.coalesce(func.sum(LedgerEntry.amount_paise), 0))) or 0))
    start, end = week_range(today_ist())
    week_paise = session.scalar(
        select(func.coalesce(func.sum(LedgerEntry.amount_paise), 0)).where(
            LedgerEntry.kind.in_(("credit", "reversal", "adjustment")),
            LedgerEntry.occurred_on >= start,
            LedgerEntry.occurred_on <= end,
        )
    )
    webhook_count = session.scalar(select(func.count()).select_from(WebhookEvent)) or 0
    orders = session.scalars(select(Order).order_by(Order.id.desc()).limit(8)).all()
    messages = session.scalars(select(Message).order_by(Message.id.desc()).limit(6)).all()
    partners = {p.id: p for p in session.scalars(select(Partner)).all()}
    yusuf = session.scalar(select(Partner).where(Partner.code == "YUSUF50"))
    return render(
        request,
        "dashboard.html",
        partner_count=partner_count,
        pending=pending,
        week_commission=from_paise(int(week_paise or 0)),
        week_label=week_label(start, end),
        webhook_count=webhook_count,
        orders=orders,
        messages=messages,
        partners=partners,
        yusuf=yusuf,
        webhook_url=_webhook_url(request),
    )


def _clean_partner(data: dict, session: Session, partner_id: int | None) -> tuple[dict | None, list[str]]:
    errors: list[str] = []
    name = " ".join((data.get("name") or "").split()).strip()
    if not name or len(name) > 120:
        errors.append("Name is required.")
    code = re.sub(r"\s+", "", (data.get("code") or "")).upper()
    if not re.fullmatch(r"[A-Z0-9]{3,20}", code):
        errors.append("Code should be 3–20 letters or digits, like YUSUF50.")
    else:
        other = session.scalar(select(Partner).where(Partner.code == code))
        if other and other.id != partner_id:
            errors.append("That code is already used.")
    city = " ".join((data.get("city") or "").split()).strip()
    if not city or len(city) > 60:
        errors.append("City is required.")
    status = (data.get("status") or "active").strip()
    if status not in PARTNER_STATUSES:
        errors.append("Pick a valid status.")
    trade = (data.get("trade") or "").strip()
    if trade and trade not in TRADES:
        errors.append("Pick a trade from the list, or leave it blank.")
    area = (data.get("area") or "").strip() or None
    pincode = (data.get("pincode") or "").strip()
    if pincode and not re.fullmatch(r"\d{6}", pincode):
        errors.append("Pincode should be 6 digits.")
    upi = (data.get("upi_id") or "").strip()
    if upi and not re.fullmatch(r"[^\s@]+@[^\s@]+", upi):
        errors.append("UPI ID should look like name@bank.")
    phone = _phone(data.get("phone") or "")
    if phone is False:
        errors.append("Phone should be a 10-digit Indian mobile, or left blank.")
        phone = None
    if errors:
        return None, errors
    return {
        "name": name,
        "code": code,
        "city": city,
        "status": status,
        "trade": trade,
        "area": area,
        "pincode": pincode or None,
        "upi_id": upi or None,
        "phone": phone,
    }, []


def _phone(raw: str):
    raw = raw.strip()
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if len(digits) != 10:
        return False
    return digits


def _partner_values(source) -> dict:
    if isinstance(source, Partner):
        return {
            "name": source.name,
            "phone": source.phone or "",
            "trade": source.trade or "",
            "area": source.area or "",
            "pincode": source.pincode or "",
            "city": source.city,
            "upi_id": source.upi_id or "",
            "code": source.code,
            "status": source.status,
        }
    return {
        "name": source.get("name", ""),
        "phone": source.get("phone", ""),
        "trade": source.get("trade", ""),
        "area": source.get("area", ""),
        "pincode": source.get("pincode", ""),
        "city": source.get("city", "Lucknow"),
        "upi_id": source.get("upi_id", ""),
        "code": source.get("code", ""),
        "status": source.get("status", "active"),
    }


@router.get("/partners", response_class=HTMLResponse)
def partner_list(request: Request, session: Session = Depends(get_session), q: str = ""):
    require_admin(request)
    stmt = select(Partner).order_by(Partner.name)
    if q.strip():
        term = _like(q.strip())
        stmt = stmt.where(
            or_(
                Partner.name.ilike(term),
                Partner.code.ilike(term),
                Partner.phone.ilike(term),
                Partner.area.ilike(term),
                Partner.city.ilike(term),
            )
        )
    partners = session.scalars(stmt).all()
    balances = {
        pid: from_paise(int(amount or 0))
        for pid, amount in session.execute(
            select(LedgerEntry.partner_id, func.coalesce(func.sum(LedgerEntry.amount_paise), 0)).group_by(
                LedgerEntry.partner_id
            )
        )
    }
    return render(request, "partners.html", partners=partners, balances=balances, q=q)


@router.get("/partners/new", response_class=HTMLResponse)
def partner_new(request: Request):
    require_admin(request)
    return render(
        request,
        "partner_form.html",
        mode="new",
        values=_partner_values({"city": "Lucknow", "status": "active"}),
        errors=[],
    )


@router.post("/partners/new")
def partner_create(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    name: str = Form(""),
    phone: str = Form(""),
    trade: str = Form(""),
    area: str = Form(""),
    pincode: str = Form(""),
    city: str = Form(""),
    upi_id: str = Form(""),
    code: str = Form(""),
    status: str = Form("active"),
):
    require_admin(request)
    raw = {
        "name": name,
        "phone": phone,
        "trade": trade,
        "area": area,
        "pincode": pincode,
        "city": city,
        "upi_id": upi_id,
        "code": code,
        "status": status,
    }
    if not csrf_ok(request, csrf):
        return render(request, "partner_form.html", status_code=400, mode="new", values=_partner_values(raw), errors=["Form expired. Try again."])
    cleaned, errors = _clean_partner(raw, session, None)
    if errors or cleaned is None:
        return render(request, "partner_form.html", status_code=400, mode="new", values=_partner_values(raw), errors=errors)
    partner = Partner(**cleaned)
    session.add(partner)
    session.flush()
    request.app.state.hyperzod.sync(partner)
    return _redirect(f"/partners/{partner.id}", _sync_message("Partner added.", partner))


@router.get("/partners/{partner_id}", response_class=HTMLResponse)
def partner_detail(request: Request, partner_id: int, session: Session = Depends(get_session)):
    require_admin(request)
    partner = session.get(Partner, partner_id)
    if partner is None:
        return _redirect("/partners", "Partner not found.")
    entries = session.scalars(
        select(LedgerEntry).where(LedgerEntry.partner_id == partner.id).order_by(LedgerEntry.id)
    ).all()
    running = 0
    view = []
    for entry in entries:
        running += entry.amount_paise
        view.append((entry, from_paise(running)))
    view.reverse()
    orders = session.scalars(
        select(Order).where(Order.partner_id == partner.id).order_by(Order.id.desc()).limit(30)
    ).all()
    return render(
        request,
        "partner_detail.html",
        partner=partner,
        values=_partner_values(partner),
        errors=[],
        ledger=view,
        balance=from_paise(balance_paise(session, partner.id)),
        orders=orders,
        checklist=coupon_checklist(partner),
    )


@router.post("/partners/{partner_id}")
def partner_update(
    request: Request,
    partner_id: int,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    name: str = Form(""),
    phone: str = Form(""),
    trade: str = Form(""),
    area: str = Form(""),
    pincode: str = Form(""),
    city: str = Form(""),
    upi_id: str = Form(""),
    code: str = Form(""),
    status: str = Form("active"),
):
    require_admin(request)
    partner = session.get(Partner, partner_id)
    if partner is None:
        return _redirect("/partners", "Partner not found.")
    raw = {
        "name": name,
        "phone": phone,
        "trade": trade,
        "area": area,
        "pincode": pincode,
        "city": city,
        "upi_id": upi_id,
        "code": code,
        "status": status,
    }
    if not csrf_ok(request, csrf):
        return _redirect(f"/partners/{partner_id}", "Form expired. Try again.")
    cleaned, errors = _clean_partner(raw, session, partner.id)
    if errors or cleaned is None:
        return render(
            request,
            "partner_detail.html",
            status_code=400,
            partner=partner,
            values=_partner_values(raw),
            errors=errors,
            ledger=[],
            balance=from_paise(balance_paise(session, partner.id)),
            orders=[],
            checklist=coupon_checklist(partner),
        )
    for key, value in cleaned.items():
        setattr(partner, key, value)
    from app.dates import utcnow

    partner.updated_at = utcnow()
    request.app.state.hyperzod.sync(partner)
    return _redirect(f"/partners/{partner.id}", _sync_message("Partner saved.", partner))


@router.post("/partners/{partner_id}/coupon")
@router.post("/partners/{partner_id}/hyperzod")
def partner_hyperzod_retry(
    request: Request,
    partner_id: int,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
):
    require_admin(request)
    if not csrf_ok(request, csrf):
        return _redirect(f"/partners/{partner_id}", "Form expired. Try again.")
    partner = session.get(Partner, partner_id)
    if partner is None:
        return _redirect("/partners", "Partner not found.")
    request.app.state.hyperzod.sync(partner, force=True)
    return _redirect(f"/partners/{partner.id}", _sync_message("Tried the coupon sync again.", partner))


def _sync_message(prefix: str, partner: Partner) -> str:
    if partner.hyperzod_sync_status == "synced":
        return f"{prefix} {partner.hyperzod_sync_detail}"
    if partner.hyperzod_sync_status == "manual":
        return f"{prefix} The store key is not set, so create the coupon from the checklist on this page."
    return f"{prefix} The coupon was not saved. {partner.hyperzod_sync_detail}"


@router.post("/partners/{partner_id}/adjust")
def partner_adjust(
    request: Request,
    partner_id: int,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    amount: str = Form(""),
    note: str = Form(""),
):
    require_admin(request)
    if not csrf_ok(request, csrf):
        return _redirect(f"/partners/{partner_id}", "Form expired. Try again.")
    partner = session.get(Partner, partner_id)
    if partner is None:
        return _redirect("/partners", "Partner not found.")
    parsed = parse_money(amount)
    if parsed is None or parsed == 0:
        return _redirect(f"/partners/{partner_id}", "Enter a non-zero adjustment, like 50 or -50.")
    text = (note or "").strip()
    if not text:
        return _redirect(f"/partners/{partner_id}", "Add a short note for the adjustment.")
    from app.dates import today_ist as _today

    add_ledger(
        session,
        partner_id=partner.id,
        kind="adjustment",
        amount_paise=to_paise(parsed),
        idempotency_key=f"manual:{uuid4()}",
        occurred_on=_today(),
        note=text,
    )
    return _redirect(f"/partners/{partner.id}", "Adjustment added to the ledger.")


@router.get("/orders", response_class=HTMLResponse)
def order_list(request: Request, session: Session = Depends(get_session), q: str = "", show: str = "matched"):
    require_admin(request)
    stmt = select(Order).order_by(Order.id.desc()).limit(200)
    if show != "all":
        stmt = stmt.where(or_(Order.partner_id.is_not(None), Order.source == "test"))
    if q.strip():
        term = _like(q.strip())
        stmt = stmt.where(or_(Order.external_id.ilike(term), Order.coupon_code.ilike(term)))
    orders = session.scalars(stmt).all()
    partners = {p.id: p for p in session.scalars(select(Partner)).all()}
    return render(request, "orders.html", orders=orders, partners=partners, q=q, show=show)


@router.get("/orders/new", response_class=HTMLResponse)
def order_new(request: Request, session: Session = Depends(get_session)):
    require_admin(request)
    partners = session.scalars(select(Partner).order_by(Partner.name)).all()
    return render(
        request,
        "order_form.html",
        partners=partners,
        errors=[],
        values={"status": "completed", "order_id": "", "code": partners[0].code if partners else "", "subtotal": "", "discount": "", "delivery_fee": "", "grand_total": "", "occurred_on": today_ist().isoformat(), "city": "Lucknow", "note": ""},
        statuses=STATUS_FOR_FORM,
    )


@router.post("/orders/new")
def order_create(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    order_id: str = Form(""),
    code: str = Form(""),
    status: str = Form("completed"),
    subtotal: str = Form(""),
    discount: str = Form(""),
    delivery_fee: str = Form(""),
    grand_total: str = Form(""),
    occurred_on: str = Form(""),
    city: str = Form(""),
    note: str = Form(""),
):
    require_admin(request)
    partners = session.scalars(select(Partner).order_by(Partner.name)).all()
    values = {
        "order_id": order_id,
        "code": code,
        "status": status,
        "subtotal": subtotal,
        "discount": discount,
        "delivery_fee": delivery_fee,
        "grand_total": grand_total,
        "occurred_on": occurred_on,
        "city": city,
        "note": note,
    }
    if not csrf_ok(request, csrf):
        return render(request, "order_form.html", status_code=400, partners=partners, errors=["Form expired. Try again."], values=values, statuses=STATUS_FOR_FORM)
    errors = []
    external = order_id.strip()[:80]
    if not external:
        errors.append("Order id is required.")
    if status not in EVENT_FOR:
        errors.append("Pick a status.")
    try:
        sub = _optional_amount(subtotal)
        disc = _optional_amount(discount)
        fee = _optional_amount(delivery_fee)
        grand = _optional_amount(grand_total)
    except ValueError:
        errors.append("Amounts should be numbers, like 10000 or 98.50.")
        sub = disc = fee = grand = None
    when = _parse_day(occurred_on)
    if occurred_on.strip() and when is None:
        errors.append("Date should be YYYY-MM-DD.")
    if errors:
        return render(request, "order_form.html", status_code=400, partners=partners, errors=errors, values=values, statuses=STATUS_FOR_FORM)
    cart: dict = {}
    if sub is not None:
        cart["sub_total_amount"] = sub
    if disc is not None:
        cart["discount_amount"] = disc
    if fee is not None:
        cart["delivery_fee"] = fee
    if code.strip():
        cart["coupon_code"] = code.strip()
    payload: dict = {"order_id": external, "order_status_label": status, "cart": cart}
    if grand is not None:
        payload["order_amount"] = grand
    if city.strip():
        payload["delivery_address"] = {"city": city.strip()}
    if when:
        local = datetime(when.year, when.month, when.day, 12, tzinfo=IST)
        payload["updated_at"] = local.isoformat()
    parsed = parse_webhook({"event": EVENT_FOR[status], "payload": payload})
    result = apply_parsed(
        session,
        parsed,
        request.app.state.notifier,
        rate=request.app.state.settings.commission_rate,
        source="manual",
        note=note.strip(),
    )
    order = session.scalar(select(Order).where(Order.external_id == external))
    if order is None:
        return _redirect("/orders", f"Saved with result {result.outcome}.")
    return _redirect(f"/orders/{order.id}", f"Order saved ({result.outcome.replace('_', ' ')}).")


def _optional_amount(raw: str):
    raw = (raw or "").strip()
    if not raw:
        return None
    parsed = parse_money(raw)
    if parsed is None:
        raise ValueError(raw)
    return parsed


def _parse_day(raw: str) -> date | None:
    raw = (raw or "").strip()
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


@router.get("/orders/{order_id}", response_class=HTMLResponse)
def order_detail(request: Request, order_id: int, session: Session = Depends(get_session)):
    require_admin(request)
    order = session.get(Order, order_id)
    if order is None:
        return _redirect("/orders", "Order not found.")
    partner = session.get(Partner, order.partner_id) if order.partner_id else None
    events = session.scalars(
        select(WebhookEvent).where(WebhookEvent.order_id == order.external_id).order_by(WebhookEvent.id.desc()).limit(20)
    ).all()
    lines = []
    if order.source == "test":
        from app.models import TryOrderLine

        lines = session.scalars(select(TryOrderLine).where(TryOrderLine.order_id == order.id)).all()
    return render(request, "order_detail.html", order=order, partner=partner, events=events, lines=lines)


@router.get("/payouts", response_class=HTMLResponse)
def payout_list(request: Request, session: Session = Depends(get_session), week: str = ""):
    require_admin(request)
    chosen = _parse_day(week) or today_ist()
    start, end = week_range(chosen)
    prev = start.fromordinal(start.toordinal() - 7)
    nxt = start.fromordinal(start.toordinal() + 7)
    rows = []
    quiet = []
    for partner in session.scalars(select(Partner).order_by(Partner.name)).all():
        movement = week_movement_paise(session, partner.id, start, end)
        owed = balance_paise(session, partner.id)
        payout = payout_for(session, partner.id, start)
        if movement == 0 and owed == 0 and payout is None:
            if partner.status == "active":
                quiet.append(partner)
            continue
        if owed > 0 and movement > 0:
            suggested = min(movement, owed)
        elif owed > 0:
            suggested = owed
        else:
            suggested = 0
        rows.append(
            {
                "partner": partner,
                "movement": from_paise(movement),
                "balance": from_paise(owed),
                "suggested": from_paise(suggested),
                "suggested_input": f"{from_paise(suggested):.2f}",
                "can_pay": suggested > 0 and payout is None,
                "payout": payout,
            }
        )
    return render(
        request,
        "payouts.html",
        rows=rows,
        quiet=quiet,
        start=start,
        end=end,
        label=week_label(start, end),
        prev=prev.isoformat(),
        nxt=nxt.isoformat(),
        current=today_ist().isoformat(),
        open_week=end >= today_ist(),
    )


@router.post("/payouts/paid")
def payout_mark(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    partner_id: int = Form(...),
    week_start: str = Form(...),
    amount: str = Form(...),
    utr: str = Form(""),
):
    require_admin(request)
    start = _parse_day(week_start)
    back = f"/payouts?week={week_start}"
    if not csrf_ok(request, csrf):
        return _redirect(back, "Form expired. Try again.")
    if start is None:
        return _redirect("/payouts", "That week is not valid.")
    _monday, end = week_range(start)
    partner = session.get(Partner, partner_id)
    if partner is None:
        return _redirect(back, "Partner not found.")
    parsed = parse_money(amount)
    if parsed is None:
        return _redirect(back, "Enter a valid amount.")
    try:
        mark_paid(session, partner, monday_of(start), end, parsed, utr, request.app.state.notifier)
    except ValueError as exc:
        session.rollback()
        return _redirect(back, str(exc))
    return _redirect(back, f"Marked {partner.name} paid. Statement logged for WhatsApp.")


@router.post("/payouts/empty")
def payout_empty(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    partner_id: int = Form(...),
    week_start: str = Form(...),
):
    require_admin(request)
    start = _parse_day(week_start)
    back = f"/payouts?week={week_start}"
    if not csrf_ok(request, csrf) or start is None:
        return _redirect(back, "Form expired. Try again.")
    monday, end = week_range(start)
    partner = session.get(Partner, partner_id)
    if partner is None:
        return _redirect(back, "Partner not found.")
    try:
        send_empty_note(session, partner, monday, end, request.app.state.notifier)
    except ValueError as exc:
        session.rollback()
        return _redirect(back, str(exc))
    return _redirect(back, f"No-order note logged for {partner.name}.")


@router.get("/payouts.csv")
def payout_csv(request: Request, session: Session = Depends(get_session), week: str = ""):
    require_admin(request)
    chosen = _parse_day(week) or today_ist()
    start, end = week_range(chosen)
    buffer = io.StringIO()
    buffer.write("\ufeff")
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "name",
            "phone",
            "code",
            "city",
            "upi_id",
            "week_start",
            "week_end",
            "week_commission",
            "pending_balance",
            "suggested_payout",
            "already_paid",
            "utr",
        ]
    )
    for partner in session.scalars(select(Partner).order_by(Partner.name)).all():
        movement = week_movement_paise(session, partner.id, start, end)
        owed = balance_paise(session, partner.id)
        payout = payout_for(session, partner.id, start)
        if movement == 0 and owed == 0 and payout is None:
            continue
        if payout:
            suggested = payout.amount_paise
        elif owed > 0 and movement > 0:
            suggested = min(movement, owed)
        elif owed > 0:
            suggested = owed
        else:
            suggested = 0
        writer.writerow(
            [
                _csv(partner.name),
                _csv(partner.phone or ""),
                _csv(partner.code),
                _csv(partner.city),
                _csv(partner.upi_id or ""),
                start.isoformat(),
                end.isoformat(),
                f"{from_paise(movement):.2f}",
                f"{from_paise(owed):.2f}",
                f"{from_paise(suggested):.2f}",
                "yes" if payout else "no",
                _csv(payout.utr if payout else ""),
            ]
        )
    filename = f"conmart-payouts-{start.isoformat()}.csv"
    return Response(
        buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _csv(value: str) -> str:
    if value[:1] in "=+-@":
        return "'" + value
    return value


@router.get("/webhooks", response_class=HTMLResponse)
def webhook_list_redirect():
    return RedirectResponse("/events", status_code=307)


@router.get("/webhooks/{event_id}", response_class=HTMLResponse)
def webhook_detail_redirect(event_id: int):
    return RedirectResponse(f"/events/{event_id}", status_code=307)


@router.post("/webhooks/{event_id}/reprocess")
def webhook_reprocess_redirect(event_id: int):
    return RedirectResponse(f"/events/{event_id}/reprocess", status_code=307)


@router.get("/events", response_class=HTMLResponse)
def webhook_list(request: Request, session: Session = Depends(get_session), q: str = ""):
    require_admin(request)
    stmt = select(WebhookEvent).order_by(WebhookEvent.id.desc()).limit(100)
    if q.strip():
        term = _like(q.strip())
        stmt = stmt.where(or_(WebhookEvent.order_id.ilike(term), WebhookEvent.coupon_code.ilike(term), WebhookEvent.result.ilike(term)))
    events = session.scalars(stmt).all()
    return render(request, "webhooks.html", events=events, q=q)


@router.get("/events/{event_id}", response_class=HTMLResponse)
def webhook_detail(request: Request, event_id: int, session: Session = Depends(get_session)):
    require_admin(request)
    event = session.get(WebhookEvent, event_id)
    if event is None:
        return _redirect("/events", "Event not found.")
    try:
        pretty = json.dumps(json.loads(event.body), indent=2, ensure_ascii=False)
    except Exception:
        pretty = event.body
    pretty = re.sub(r"(?i)hyperzod", "store", pretty)
    pretty = re.sub(r"(?i)webhook", "event", pretty)
    parsed = None
    if event.parsed_json:
        try:
            parsed = json.loads(event.parsed_json)
        except Exception:
            parsed = None
    return render(request, "webhook_detail.html", event=event, pretty=pretty, parsed=parsed)


@router.post("/events/{event_id}/reprocess")
def webhook_reprocess(request: Request, event_id: int, session: Session = Depends(get_session), csrf: str = Form("")):
    require_admin(request)
    if not csrf_ok(request, csrf):
        return _redirect(f"/events/{event_id}", "Form expired. Try again.")
    event = session.get(WebhookEvent, event_id)
    if event is None:
        return _redirect("/events", "Event not found.")
    try:
        body = json.loads(event.body)
    except Exception as exc:
        event.result = "error"
        event.error = f"Invalid JSON: {exc}"[:1000]
        return _redirect(f"/events/{event_id}", "Could not parse the stored body.")
    parsed = parse_webhook(body)
    result = apply_parsed(
        session,
        parsed,
        request.app.state.notifier,
        rate=request.app.state.settings.commission_rate,
        source="webhook",
    )
    event.result = result.outcome
    event.event_name = parsed.event
    event.order_id = parsed.order_id
    event.coupon_code = parsed.coupon_code
    event.error = None
    from app.routes.webhook import _snapshot

    event.parsed_json = _snapshot(parsed, result)
    return _redirect(f"/events/{event_id}", f"Reprocessed: {result.outcome.replace('_', ' ')}.")

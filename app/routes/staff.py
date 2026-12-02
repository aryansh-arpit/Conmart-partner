"""Staff accounts and the first-login password change."""

from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import csrf_ok, require_admin, require_user, write_session
from app.dates import utcnow
from app.inventory.sync import audit
from app.models import Godown, LoginEvent, StaffGodown, StaffUser
from app.routes.purchase import actor, render
from app.routes.webhook import get_session
from app.staffing import ROLES, hash_password, normalize_mobile, scope_godowns, verify_password

router = APIRouter()


def _redirect(path: str, msg: str | None = None) -> RedirectResponse:
    if msg:
        sep = "&" if "?" in path else "?"
        path = f"{path}{sep}msg={quote(msg)}"
    return RedirectResponse(path, status_code=303)


def _assignable(request: Request, session: Session) -> list[Godown]:
    scope = scope_godowns(session, request)
    if scope is not None:
        return scope
    return list(session.scalars(select(Godown).where(Godown.active == 1).order_by(Godown.city, Godown.name)).all())


@router.get("/staff", response_class=HTMLResponse)
def staff_home(request: Request, session: Session = Depends(get_session)):
    require_admin(request)
    people = session.scalars(select(StaffUser).order_by(StaffUser.name)).all()
    links = session.scalars(select(StaffGodown)).all()
    godowns = {row.id: row for row in session.scalars(select(Godown)).all()}
    assigned: dict[int, list[str]] = {}
    for link in links:
        godown = godowns.get(link.godown_id)
        assigned.setdefault(link.staff_id, []).append(godown.name if godown else str(link.godown_id))
    events = session.scalars(select(LoginEvent).order_by(LoginEvent.id.desc()).limit(30)).all()
    return render(
        request,
        "purchase/staff.html",
        people=people,
        assigned=assigned,
        godowns=_assignable(request, session),
        roles=ROLES,
        events=events,
    )


@router.post("/staff")
async def staff_create(request: Request, session: Session = Depends(get_session)):
    require_admin(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/staff", "That page expired. Open Staff again.")
    name = " ".join(str(form.get("name") or "").split())
    mobile = normalize_mobile(str(form.get("mobile") or ""))
    role = str(form.get("role") or "")
    city = " ".join(str(form.get("city") or "").split())
    password = str(form.get("password") or "")
    if not name or len(name) > 120:
        return _redirect("/staff", "Name is required.")
    if len(mobile) != 10:
        return _redirect("/staff", "Mobile number should be 10 digits. That is the login id.")
    if role not in ROLES:
        return _redirect("/staff", "Choose warehouse, accountant or admin.")
    if len(password) < 8:
        return _redirect("/staff", "Password should be at least 8 characters.")
    if session.scalar(select(StaffUser).where(StaffUser.login_key == mobile)):
        return _redirect("/staff", "That mobile number is already a login.")
    allowed = {row.id for row in _assignable(request, session)}
    chosen = []
    for raw in form.getlist("godown_id"):
        try:
            godown_id = int(raw)
        except ValueError:
            continue
        if godown_id in allowed:
            chosen.append(godown_id)
    staff = StaffUser(
        name=name,
        login_key=mobile,
        role=role,
        city=city[:60],
        password_hash=hash_password(password),
        active=1,
        must_change_password=1 if "1" in form.getlist("must_change") else 0,
    )
    session.add(staff)
    session.flush()
    for godown_id in chosen:
        session.add(StaffGodown(staff_id=staff.id, godown_id=godown_id))
    audit(session, actor(request), "staff.create", "staff", str(staff.id), None, {"role": role, "mobile": mobile})
    return _redirect("/staff", f"{name} can sign in with {mobile}.")


@router.post("/staff/{staff_id}/password")
async def staff_password(request: Request, staff_id: int, session: Session = Depends(get_session)):
    require_admin(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/staff", "That page expired. Open Staff again.")
    staff = session.get(StaffUser, staff_id)
    if staff is None:
        return _redirect("/staff", "That person was not found.")
    password = str(form.get("password") or "")
    if len(password) < 8:
        return _redirect("/staff", "Password should be at least 8 characters.")
    staff.password_hash = hash_password(password)
    staff.must_change_password = 1 if "1" in form.getlist("must_change") else 0
    staff.updated_at = utcnow()
    audit(session, actor(request), "staff.password", "staff", str(staff.id), None, {"must_change": staff.must_change_password})
    return _redirect("/staff", f"Password reset for {staff.name}.")


@router.post("/staff/{staff_id}/active")
async def staff_active(request: Request, staff_id: int, session: Session = Depends(get_session)):
    require_admin(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/staff", "That page expired. Open Staff again.")
    staff = session.get(StaffUser, staff_id)
    if staff is None:
        return _redirect("/staff", "That person was not found.")
    staff.active = 1 if str(form.get("active") or "") == "1" else 0
    staff.updated_at = utcnow()
    audit(session, actor(request), "staff.active", "staff", str(staff.id), None, {"active": staff.active})
    label = "activated" if staff.active else "switched off"
    return _redirect("/staff", f"{staff.name} is {label}.")


@router.get("/account/password", response_class=HTMLResponse)
def password_form(request: Request):
    require_user(request)
    return render(request, "purchase/password.html", staff=bool(getattr(request.state, "staff_id", None)))


@router.post("/account/password")
async def password_save(request: Request, session: Session = Depends(get_session)):
    require_user(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/account/password", "That page expired. Open it again.")
    staff_id = getattr(request.state, "staff_id", None)
    if not staff_id:
        return _redirect("/account/password", "This sign-in uses a shared bootstrap password. Create a staff account to set a personal one.")
    staff = session.get(StaffUser, int(staff_id))
    if staff is None or not staff.active:
        return _redirect("/login", "This account is switched off.")
    current = str(form.get("current") or "")
    password = str(form.get("password") or "")
    confirm = str(form.get("confirm") or "")
    if not verify_password(staff.password_hash, current):
        return render(request, "purchase/password.html", staff=True, error="Current password did not match.", status_code=401)
    if len(password) < 8:
        return render(request, "purchase/password.html", staff=True, error="New password should be at least 8 characters.", status_code=400)
    if password != confirm:
        return render(request, "purchase/password.html", staff=True, error="Type the new password twice, the same way.", status_code=400)
    staff.password_hash = hash_password(password)
    staff.must_change_password = 0
    staff.updated_at = utcnow()
    audit(session, actor(request), "staff.password_change", "staff", str(staff.id), None, {"must_change": 0})
    target = "/" if staff.role == "admin" else "/purchase"
    response = _redirect(target, "Password updated.")
    write_session(
        response,
        request.app.state.settings,
        staff.role,
        staff.name,
        staff_id=staff.id,
        godown_ids=list(getattr(request.state, "godown_ids", None) or []),
        city=getattr(request.state, "city", "") or staff.city,
        must_change=False,
    )
    return response

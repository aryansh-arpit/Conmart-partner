"""Purchase desk: bills, suppliers, stock, and catalog."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.templating import Jinja2Templates
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import csrf_ok, require_purchase
from app.staffing import owns_godown, scope_godowns
from app.config import Settings
from app.dates import format_ist, today_ist
from app.inventory.billing import (
    BillError,
    BillIn,
    LineIn,
    dashboard,
    compute,
    filtered_bills,
    ledger_rows,
    parse_date,
    post_bill,
    product_report,
    retry_bill,
    save_bill,
    save_supplier,
    save_warehouse,
    supplier_report,
    upload_root,
    void_bill,
    expected_stock,
)
from app.inventory.export import csv_bytes, xlsx_bytes
from app.inventory.math import amount_in_words, format_qty
from app.inventory.ocr import get_bill_ocr, OcrNotConfigured
from app.inventory.products import (
    ProductError,
    create_product,
    new_photo_token,
    refresh_catalog,
    refresh_categories,
    search_products,
    suggest_mapping,
)
from app.inventory.sync import audit, run_due
from app.models import (
    AuditEvent,
    BillAttachment,
    CatalogProduct,
    CategoryCache,
    ProductDraft,
    PurchaseBill,
    PurchaseLine,
    StockMovement,
    Godown,
    Supplier,
    SyncJob,
    Warehouse,
)
from app.money import format_inr, from_paise
from app.routes.webhook import get_session

router = APIRouter()
templates = Jinja2Templates(directory=str(Path(__file__).resolve().parent.parent / "templates"))
templates.env.filters["inr"] = lambda value: "—" if value is None else format_inr(value)
templates.env.filters["paise"] = lambda value: "—" if value is None else format_inr(from_paise(value))
templates.env.filters["qty"] = lambda value: format_qty(int(value or 0))
templates.env.filters["ist"] = format_ist

MAX_PHOTO = 8 * 1024 * 1024
PHOTO_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/heic": ".heic",
    "image/heif": ".heif",
    "application/pdf": ".pdf",
}


def _redirect(path: str, msg: str | None = None) -> RedirectResponse:
    if msg:
        sep = "&" if "?" in path else "?"
        path = f"{path}{sep}msg={quote(msg)}"
    return RedirectResponse(path, status_code=303)


def actor(request: Request) -> str:
    name = (getattr(request.state, "actor_name", "") or "").strip()
    role = getattr(request.state, "role", "") or "admin"
    return f"{name} ({role})" if name else role


def render(request: Request, name: str, status_code: int = 200, **context):
    settings: Settings = request.app.state.settings
    context.update(
        settings=settings,
        role=getattr(request.state, "role", ""),
        admin=getattr(request.state, "admin", False),
        csrf=getattr(request.state, "csrf", "") or "",
        msg=request.query_params.get("msg", ""),
        today=today_ist().isoformat(),
    )
    return templates.TemplateResponse(request, name, context, status_code=status_code)


def _lines(raw: str) -> list[LineIn]:
    try:
        payload = json.loads(raw or "[]")
    except json.JSONDecodeError as exc:
        raise BillError("Line items were not readable. Add the row again.") from exc
    if not isinstance(payload, list):
        raise BillError("Line items were not readable.")
    lines = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        lines.append(
            LineIn(
                description=str(item.get("description") or ""),
                batch_no=str(item.get("batch_no") or ""),
                hsn=str(item.get("hsn") or ""),
                qty=str(item.get("qty") or ""),
                unit=str(item.get("unit") or "Pcs"),
                rate=str(item.get("rate") or ""),
                discount_pct=str(item.get("discount_pct") or "0"),
                gst=str(item.get("gst") or "18"),
                stock=bool(item.get("stock", True)),
                product_id=str(item.get("product_id") or ""),
                sku=str(item.get("sku") or ""),
                product_name=str(item.get("product_name") or ""),
                stock_seeded=bool(item.get("stock_seeded")),
                seeded_units=int(item.get("seeded_units") or 0),
            )
        )
    return lines


def _bill_in(form, lines: list[LineIn]) -> BillIn:
    def text(name: str) -> str:
        return str(form.get(name) or "")

    return BillIn(
        supplier_id=int(text("supplier_id") or 0),
        warehouse_id=int(text("warehouse_id") or 0),
        invoice_no=text("invoice_no"),
        invoice_date=parse_date(text("invoice_date")) or today_ist(),
        eway_bill_no=text("eway_bill_no"),
        buyer_order_no=text("buyer_order_no"),
        delivery_note=text("delivery_note"),
        delivery_note_date=parse_date(text("delivery_note_date")),
        payment_terms=text("payment_terms"),
        reference_no=text("reference_no"),
        reference_date=parse_date(text("reference_date")),
        other_references=text("other_references"),
        dispatch_doc_no=text("dispatch_doc_no"),
        dispatched_through=text("dispatched_through"),
        destination=text("destination"),
        delivery_terms=text("delivery_terms"),
        tax_mode=text("tax_mode") or "auto",
        round_mode=text("round_mode") or "auto",
        round_off=text("round_off"),
        received_by=text("received_by"),
        received_on=parse_date(text("received_on")),
        notes=text("notes"),
        lines=lines,
    )


def _masters(session: Session):
    suppliers = session.scalars(select(Supplier).where(Supplier.active == 1).order_by(Supplier.name)).all()
    warehouses = session.scalars(select(Warehouse).where(Warehouse.active == 1).order_by(Warehouse.city, Warehouse.name)).all()
    return suppliers, warehouses


def _remember_godown(session: Session, bill: PurchaseBill, raw: str) -> None:
    godowns = _godowns_for(session, bill.warehouse_id)
    chosen = None
    if raw.strip().isdigit():
        wanted = int(raw)
        chosen = next((row for row in godowns if row.id == wanted), None)
    if chosen is None:
        fallback = _default_godown_id(godowns)
        chosen = next((row for row in godowns if row.id == fallback), None)
    if chosen is not None:
        bill.godown_id = chosen.id


def _godowns_for(session: Session, warehouse_id: int | None = None) -> list[Godown]:
    statement = select(Godown).where(Godown.active == 1).order_by(Godown.sellable.desc(), Godown.name)
    if warehouse_id:
        statement = statement.where(Godown.warehouse_id == warehouse_id)
    return list(session.scalars(statement).all())


def _default_godown_id(godowns: list[Godown]) -> int | None:
    if not godowns:
        return None
    if len(godowns) == 1:
        return godowns[0].id
    for godown in godowns:
        if godown.sellable:
            return godown.id
    return godowns[0].id


def _sniff(content: bytes, content_type: str) -> str | None:
    if content.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if content.startswith(b"\x89PNG"):
        return ".png"
    if content.startswith(b"%PDF"):
        return ".pdf"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp"
    return PHOTO_TYPES.get((content_type or "").split(";")[0].strip().lower())


def _store_photo(settings: Settings, upload: UploadFile | None, folder: str) -> tuple[str, str]:
    if upload is None or not upload.filename:
        return "", ""
    content = upload.file.read(MAX_PHOTO + 1)
    if len(content) > MAX_PHOTO:
        raise BillError("Photo must be 8 MB or smaller.")
    if folder not in {"bills", "products"}:
        raise BillError("That upload is not allowed.")
    ext = _sniff(content, upload.content_type or "")
    if ext is None:
        raise BillError("Photo must be a JPG, PNG, WEBP, or PDF.")
    name = f"{uuid4().hex}{ext}"
    path = upload_root(settings) / folder
    path.mkdir(parents=True, exist_ok=True)
    (path / name).write_bytes(content)
    return name, upload.content_type or ""


@router.get("/purchase", response_class=HTMLResponse)
def purchase_home(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    if request.app.state.settings.env != "test":
        run_due(request.app.state.session_factory, request.app.state.stock, request.app.state.settings, limit=3)
    return render(request, "purchase/dashboard.html", **dashboard(session, request.app.state.settings))


@router.get("/purchase/suppliers", response_class=HTMLResponse)
def suppliers_page(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    rows = session.scalars(select(Supplier).order_by(Supplier.active.desc(), Supplier.name)).all()
    warehouses = session.scalars(select(Warehouse).order_by(Warehouse.city)).all()
    return render(request, "purchase/suppliers.html", suppliers=rows, warehouses=warehouses)


@router.post("/purchase/suppliers/save")
def supplier_create(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    supplier_id: str = Form(""),
    name: str = Form(""),
    gstin: str = Form(""),
    phone: str = Form(""),
    email: str = Form(""),
    address: str = Form(""),
    city: str = Form("Lucknow"),
    state_code: str = Form(""),
    state_name: str = Form(""),
):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/suppliers", "Form expired. Try again.")
    try:
        save_supplier(
            session,
            {
                "name": name,
                "gstin": gstin,
                "phone": phone,
                "email": email,
                "address": address,
                "city": city,
                "state_code": state_code,
                "state_name": state_name,
            },
            int(supplier_id) if supplier_id else None,
            actor(request),
        )
    except BillError as exc:
        return _redirect("/purchase/suppliers", str(exc))
    return _redirect("/purchase/suppliers", "Supplier saved.")


@router.post("/purchase/warehouses/save")
def warehouse_save(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    warehouse_id: str = Form(""),
    name: str = Form(""),
    city: str = Form("Lucknow"),
    state_code: str = Form("09"),
    state_name: str = Form(""),
    address: str = Form(""),
    gstin: str = Form(""),
    phone: str = Form(""),
    code: str = Form(""),
):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/suppliers", "Form expired. Try again.")
    try:
        save_warehouse(
            session,
            {
                "name": name,
                "city": city,
                "state_code": state_code,
                "state_name": state_name,
                "address": address,
                "gstin": gstin,
                "phone": phone,
                "code": code,
            },
            int(warehouse_id) if warehouse_id else None,
            actor(request),
        )
    except BillError as exc:
        return _redirect("/purchase/suppliers", str(exc))
    return _redirect("/purchase/suppliers", "Warehouse saved.")


@router.post("/purchase/bills/supplier")
def bill_add_supplier(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    name: str = Form(""),
    gstin: str = Form(""),
    city: str = Form("Lucknow"),
    state_code: str = Form(""),
):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/bills/new", "Form expired. Try again.")
    try:
        supplier = save_supplier(
            session,
            {"name": name, "gstin": gstin, "city": city, "state_code": state_code},
            None,
            actor(request),
        )
    except BillError as exc:
        return _redirect("/purchase/bills/new", str(exc))
    return _redirect(f"/purchase/bills/new?supplier={supplier.id}", f"{supplier.name} added.")


@router.get("/purchase/bills/new", response_class=HTMLResponse)
def bill_new(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    suppliers, warehouses = _masters(session)
    warehouse_id = warehouses[0].id if len(warehouses) == 1 else next((row.id for row in warehouses if row.code == "LKO"), warehouses[0].id if warehouses else None)
    godowns = _godowns_for(session, warehouse_id)
    picked = request.query_params.get("supplier")
    try:
        selected_supplier = int(picked) if picked else None
    except ValueError:
        selected_supplier = None
    return render(
        request,
        "purchase/bill_form.html",
        bill=None,
        lines=[],
        lines_payload=[],
        suppliers=suppliers,
        warehouses=warehouses,
        godowns=godowns,
        default_godown=_default_godown_id(godowns),
        selected_supplier=selected_supplier,
        categories=_categories(session),
    )


@router.get("/purchase/bills/{bill_id}/edit", response_class=HTMLResponse)
def bill_edit(request: Request, bill_id: int, session: Session = Depends(get_session)):
    require_purchase(request)
    bill = _own_bill(request, session, bill_id)
    if bill is None:
        return _redirect("/purchase", "Bill not found.")
    if bill.status != "draft":
        return _redirect(f"/purchase/bills/{bill_id}")
    suppliers, warehouses = _masters(session)
    godowns = _godowns_for(session, bill.warehouse_id)
    lines = session.scalars(select(PurchaseLine).where(PurchaseLine.bill_id == bill.id).order_by(PurchaseLine.position)).all()
    return render(
        request,
        "purchase/bill_form.html",
        bill=bill,
        lines=lines,
        lines_payload=[_line_payload(line) for line in lines],
        suppliers=suppliers,
        warehouses=warehouses,
        godowns=godowns,
        default_godown=bill.godown_id or _default_godown_id(godowns),
        selected_supplier=bill.supplier_id,
        categories=_categories(session),
    )


def _plain_bps(bps: int) -> str:
    whole, frac = divmod(int(bps), 100)
    if frac == 0:
        return str(whole)
    return f"{whole}.{frac:02d}".rstrip("0")


def _plain(paise: int) -> str:
    text = f"{from_paise(paise):.2f}"
    return text[:-3] if text.endswith(".00") else text.rstrip("0")


def _line_payload(line: PurchaseLine) -> dict:
    return {
        "description": line.description,
        "batch_no": line.batch_no,
        "hsn": line.hsn,
        "qty": format_qty(line.qty_milli),
        "unit": line.unit,
        "rate": _plain(line.rate_paise),
        "discount_pct": _plain_bps(line.discount_bps),
        "gst": _plain_bps(line.gst_bps),
        "stock": bool(line.stock_item),
        "product_id": line.product_id,
        "sku": line.sku,
        "product_name": line.product_name,
        "stock_seeded": bool(line.stock_seeded),
        "seeded_units": line.seeded_units,
    }


def _categories(session: Session):
    return session.scalars(select(CategoryCache).order_by(CategoryCache.name)).all()


@router.post("/purchase/bills/preview")
async def bill_preview(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return JSONResponse({"ok": False, "error": "Form expired."}, status_code=400)
    try:
        data = _bill_in(form, _lines(str(form.get("lines_json") or "[]")))
        supplier = session.get(Supplier, data.supplier_id)
        warehouse = session.get(Warehouse, data.warehouse_id)
        if supplier is None or warehouse is None:
            return JSONResponse({"ok": False, "error": "Choose supplier and warehouse."})
        _cleaned, totals, split = compute(data, supplier, warehouse)
    except (BillError, ValueError) as exc:
        return JSONResponse({"ok": False, "error": str(exc)})
    return JSONResponse(
        {
            "ok": True,
            "tax_split": split,
            "taxable": format_inr(from_paise(totals.taxable_paise)),
            "cgst": format_inr(from_paise(totals.cgst_paise)),
            "sgst": format_inr(from_paise(totals.sgst_paise)),
            "igst": format_inr(from_paise(totals.igst_paise)),
            "round_off": format_inr(from_paise(totals.round_off_paise)),
            "grand": format_inr(from_paise(totals.grand_paise)),
            "words": amount_in_words(totals.grand_paise),
        }
    )


@router.post("/purchase/bills")
async def bill_create(
    request: Request,
    session: Session = Depends(get_session),
    photo: UploadFile | None = File(None),
):
    require_purchase(request)
    form = await request.form()
    return await _store_bill(request, session, form, photo, None)


@router.post("/purchase/bills/{bill_id}")
async def bill_update(
    request: Request,
    bill_id: int,
    session: Session = Depends(get_session),
    photo: UploadFile | None = File(None),
):
    require_purchase(request)
    form = await request.form()
    return await _store_bill(request, session, form, photo, bill_id)


async def _store_bill(request: Request, session: Session, form, photo, bill_id: int | None):
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/purchase/bills/new", "Form expired. Try again.")
    action = str(form.get("action") or "draft")
    try:
        data = _bill_in(form, _lines(str(form.get("lines_json") or "[]")))
        bill = save_bill(session, data, bill_id, actor(request))
        _remember_godown(session, bill, str(form.get("godown_id") or ""))
        if photo and photo.filename:
            stored, content_type = _store_photo(request.app.state.settings, photo, "bills")
            session.add(
                BillAttachment(
                    bill_id=bill.id,
                    original_name=Path(photo.filename).name[:180],
                    stored_name=stored,
                    content_type=content_type,
                    size_bytes=(upload_root(request.app.state.settings) / "bills" / stored).stat().st_size,
                )
            )
        session.commit()
        if action == "post":
            message = post_bill(request.app.state.session_factory, session, bill.id, request.app.state.stock, request.app.state.settings, actor(request))
            return _redirect(f"/purchase/bills/{bill.id}", message)
    except (BillError, ValueError) as exc:
        session.rollback()
        target = f"/purchase/bills/{bill_id}/edit" if bill_id else "/purchase/bills/new"
        return _redirect(target, str(exc))
    return _redirect(f"/purchase/bills/{bill.id}", "Draft saved.")


@router.get("/purchase/bills", response_class=HTMLResponse)
def register(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    filters = _filters(request)
    bills = filtered_bills(session, filters)
    posted = [bill for bill in bills if bill.status == "posted"]
    suppliers, warehouses = _masters(session)
    return render(
        request,
        "purchase/register.html",
        bills=bills,
        filters=filters,
        suppliers=suppliers,
        warehouses=warehouses,
        posted_total=sum(bill.grand_paise for bill in posted),
        posted_count=len(posted),
    )


def _filters(request: Request) -> dict:
    query = request.query_params
    return {
        "date_from": parse_date(query.get("date_from")) if query.get("date_from") else None,
        "date_to": parse_date(query.get("date_to")) if query.get("date_to") else None,
        "supplier_id": query.get("supplier_id") or "",
        "warehouse_id": query.get("warehouse_id") or "",
        "product_id": query.get("product_id") or "",
        "status": query.get("status") or "all",
        "q": query.get("q") or "",
    }


def _own_bill(request: Request, session: Session, bill_id: int) -> PurchaseBill | None:
    bill = session.get(PurchaseBill, bill_id)
    if bill is None:
        return None
    scope = scope_godowns(session, request)
    if scope is not None and not owns_godown(scope, bill.godown_id):
        return None
    return bill


@router.get("/purchase/bills/{bill_id}", response_class=HTMLResponse)
def bill_detail(request: Request, bill_id: int, session: Session = Depends(get_session)):
    require_purchase(request)
    bill = _own_bill(request, session, bill_id)
    if bill is None:
        return _redirect("/purchase", "Bill not found.")
    lines = session.scalars(select(PurchaseLine).where(PurchaseLine.bill_id == bill.id).order_by(PurchaseLine.position)).all()
    movements = session.scalars(select(StockMovement).where(StockMovement.bill_id == bill.id).order_by(StockMovement.id)).all()
    photos = session.scalars(select(BillAttachment).where(BillAttachment.bill_id == bill.id).order_by(BillAttachment.id.desc())).all()
    return render(request, "purchase/bill_detail.html", bill=bill, lines=lines, movements=movements, photos=photos)


@router.post("/purchase/bills/{bill_id}/void")
def bill_void(request: Request, bill_id: int, session: Session = Depends(get_session), csrf: str = Form("")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect(f"/purchase/bills/{bill_id}", "Form expired.")
    if _own_bill(request, session, bill_id) is None:
        return _redirect("/purchase", "Bill not found.")
    try:
        message = void_bill(request.app.state.session_factory, session, bill_id, request.app.state.stock, request.app.state.settings, actor(request))
    except BillError as exc:
        return _redirect(f"/purchase/bills/{bill_id}", str(exc))
    return _redirect(f"/purchase/bills/{bill_id}", message)


@router.post("/purchase/bills/{bill_id}/retry")
def bill_retry(request: Request, bill_id: int, session: Session = Depends(get_session), csrf: str = Form("")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect(f"/purchase/bills/{bill_id}", "Form expired.")
    if _own_bill(request, session, bill_id) is None:
        return _redirect("/purchase", "Bill not found.")
    try:
        message = retry_bill(request.app.state.session_factory, session, bill_id, request.app.state.stock, request.app.state.settings, actor(request))
    except BillError as exc:
        return _redirect(f"/purchase/bills/{bill_id}", str(exc))
    return _redirect(f"/purchase/bills/{bill_id}", message)


@router.post("/purchase/bills/{bill_id}/ocr")
def bill_ocr(request: Request, bill_id: int, session: Session = Depends(get_session), csrf: str = Form("")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return JSONResponse({"ok": False, "error": "Form expired."}, status_code=400)
    if _own_bill(request, session, bill_id) is None:
        return JSONResponse({"ok": False, "error": "Bill not found."}, status_code=404)
    photo = session.scalar(select(BillAttachment).where(BillAttachment.bill_id == bill_id).order_by(BillAttachment.id.desc()))
    if photo is None:
        return JSONResponse({"ok": False, "error": "Attach a bill photo first."}, status_code=400)
    path = upload_root(request.app.state.settings) / "bills" / photo.stored_name
    try:
        hint = get_bill_ocr().extract(path.read_bytes(), photo.content_type, photo.original_name)
    except OcrNotConfigured as exc:
        return JSONResponse({"ok": False, "error": str(exc), "hook": "app.inventory.ocr.BillOcr"}, status_code=501)
    return JSONResponse({"ok": True, "hint": hint.__dict__})


@router.get("/purchase/bills/{bill_id}/photo/{attachment_id}")
def bill_photo(request: Request, bill_id: int, attachment_id: int, session: Session = Depends(get_session)):
    require_purchase(request)
    if _own_bill(request, session, bill_id) is None:
        return _redirect("/purchase", "Bill not found.")
    photo = session.get(BillAttachment, attachment_id)
    if photo is None or photo.bill_id != bill_id:
        return _redirect(f"/purchase/bills/{bill_id}", "Photo not found.")
    path = (upload_root(request.app.state.settings) / "bills" / photo.stored_name).resolve()
    root = (upload_root(request.app.state.settings) / "bills").resolve()
    if path.parent != root or not path.is_file():
        return _redirect(f"/purchase/bills/{bill_id}", "Photo file is missing.")
    return FileResponse(path, media_type=photo.content_type or "application/octet-stream")


@router.get("/purchase/register.csv")
def register_csv(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    return _export(request, session, "csv")


@router.get("/purchase/register.xlsx")
def register_xlsx(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    return _export(request, session, "xlsx")


def _export(request: Request, session: Session, kind: str):
    filters = _filters(request)
    bills = filtered_bills(session, filters)
    headers = ["Date", "Invoice", "Supplier", "GSTIN", "Warehouse", "E-way", "Status", "Sync", "Taxable", "CGST", "SGST", "IGST", "Round off", "Grand"]
    rows = []
    for bill in bills:
        rows.append(
            [
                bill.bill_date.isoformat(),
                bill.bill_no,
                bill.supplier_name,
                bill.supplier_gstin,
                bill.buyer_name,
                bill.eway_bill_no,
                bill.status,
                bill.sync_status,
                float(from_paise(bill.taxable_paise)),
                float(from_paise(bill.cgst_paise)),
                float(from_paise(bill.sgst_paise)),
                float(from_paise(bill.igst_paise)),
                float(from_paise(bill.round_off_paise)),
                float(from_paise(bill.grand_paise)),
            ]
        )
    if kind == "xlsx":
        body = xlsx_bytes(headers, rows, "Purchase register")
        media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        filename = "purchase-register.xlsx"
    else:
        body = csv_bytes(headers, rows)
        media = "text/csv"
        filename = "purchase-register.csv"
    return Response(body, media_type=media, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def _catalog_labels(session: Session) -> list:
    rows = list(_categories(session))
    by_id = {row.category_id: row for row in rows}
    for row in rows:
        parent = by_id.get(row.parent_id or "")
        row.label = f"{parent.name} / {row.name}" if parent and parent.category_id != row.category_id else row.name
    return rows


def _desk_cities(session: Session) -> list[str]:
    cities = []
    for city in session.scalars(select(Warehouse.city).where(Warehouse.active == 1)):
        text = " ".join((city or "").split())
        if text and text not in cities:
            cities.append(text)
    return cities


@router.get("/purchase/products")
def products_page(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    query = (request.query_params.get("cm_catalog_find") or request.query_params.get("q") or "").strip()
    category_id = (request.query_params.get("category") or "").strip()
    rows = search_products(session, query, limit=80, include_pending=True)
    if category_id:
        rows = [row for row in rows if row.category_id == category_id]
    return render(
        request,
        "purchase/products.html",
        products=rows,
        categories=_catalog_labels(session),
        q=query,
        category_id=category_id,
        cities=_desk_cities(session),
    )


@router.get("/purchase/products/new", response_class=HTMLResponse)
def product_new(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    return render(
        request,
        "purchase/products_new.html",
        categories=_catalog_labels(session),
        cities=_desk_cities(session),
        dry_run=request.app.state.settings.catalog_write_dry_run,
        stock_dry_run=request.app.state.settings.stock_sync_dry_run,
        howto_enabled=request.app.state.settings.howto_enabled and getattr(request.state, "admin", False),
    )


@router.get("/purchase/products/search")
def product_search(request: Request, session: Session = Depends(get_session), q: str = ""):
    require_purchase(request)
    rows = search_products(session, q, limit=80)
    from app.inventory.live import latest_rates
    from app.models import CategoryCache

    rates = latest_rates(session)
    categories = {row.category_id: row.name for row in session.scalars(select(CategoryCache)).all()}
    return JSONResponse(
        {
            "products": [
                {
                    "product_id": row.product_id,
                    "sku": row.sku,
                    "name": row.name,
                    "unit": row.unit,
                    "price": None if row.price_sell_paise is None else float(from_paise(row.price_sell_paise)),
                    "last_rate": None if rates.get(row.product_id) is None else float(from_paise(rates[row.product_id])),
                    "gst": None if row.gst_bps is None else row.gst_bps / 100,
                    "hsn": row.hsn,
                    "stock": row.stock_count,
                    "category": categories.get(row.category_id or "", ""),
                    "image": row.image_url or "",
                    "pending": bool(row.pending),
                }
                for row in rows
            ]
        }
    )


@router.get("/purchase/mappings")
def mapping_lookup(request: Request, session: Session = Depends(get_session), supplier_id: int = 0, q: str = ""):
    require_purchase(request)
    row = suggest_mapping(session, supplier_id, q) if supplier_id else None
    if row is None:
        return JSONResponse({"match": None})
    return JSONResponse(
        {"match": {"product_id": row.product_id, "sku": row.sku, "name": row.product_name, "hsn": row.hsn}}
    )


@router.post("/purchase/categories/refresh")
def categories_refresh(request: Request, session: Session = Depends(get_session), csrf: str = Form("")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/products", "Form expired.")
    try:
        rows = refresh_categories(session, request.app.state.stock)
    except Exception as exc:
        return _redirect("/purchase/products", str(exc))
    return _redirect("/purchase/products", f"{len(rows)} categories loaded.")


@router.post("/purchase/products/refresh")
def catalog_refresh(request: Request, session: Session = Depends(get_session), csrf: str = Form("")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/products", "Form expired.")
    try:
        count = refresh_catalog(session, request.app.state.stock)
    except Exception as exc:
        return _redirect("/purchase/products", str(exc))
    return _redirect("/purchase/products", f"{count} products loaded from the store.")


@router.post("/purchase/products/create")
async def product_create(request: Request, session: Session = Depends(get_session), photo: UploadFile | None = File(None)):
    require_purchase(request)
    form = await request.form()
    wants_json = str(form.get("response") or "") == "json" or "application/json" in request.headers.get("accept", "")
    if not csrf_ok(request, str(form.get("csrf") or "")):
        if wants_json:
            return JSONResponse({"ok": False, "error": "Form expired."}, status_code=400)
        return _redirect("/purchase/products", "Form expired.")
    token = ""
    stored = ""
    image_url = ""
    try:
        if photo and photo.filename:
            token = new_photo_token()
            stored_name, _ctype = _store_photo(request.app.state.settings, photo, "products")
            stored = stored_name
            folder = upload_root(request.app.state.settings) / "products"
            (folder / f"{token}.name").write_text(stored_name)
            base = request.app.state.settings.app_base_url
            if base:
                image_url = f"{base}/media/p/{token}"
        draft = create_product(
            session,
            request.app.state.stock,
            request.app.state.settings,
            name=str(form.get("name") or ""),
            category_id=str(form.get("subcategory_id") or form.get("category_id") or ""),
            price_sell=str(form.get("price_sell") or "0"),
            price_buy=str(form.get("price_buy") or "0"),
            price_compare=str(form.get("price_compare") or ""),
            unit=str(form.get("unit") or "Pcs"),
            gst=str(form.get("gst") or "18"),
            hsn=str(form.get("hsn") or ""),
            description=str(form.get("description") or ""),
            initial_qty=str(form.get("initial_qty") or "0"),
            inventory=str(form.get("inventory") or "1") not in {"0", "false", "off"},
            actor=actor(request),
            image_url=image_url,
            photo_token=token,
            photo_path=stored,
            bill_id=int(form.get("bill_id") or 0) or None,
            sku=str(form.get("sku") or ""),
        )
    except (ProductError, BillError, ValueError) as exc:
        if wants_json:
            return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
        return _redirect("/purchase/products", str(exc))
    payload = {
        "ok": True,
        "status": draft.status,
        "product_id": draft.hyperzod_product_id,
        "sku": draft.sku,
        "name": draft.name,
        "seeded_units": draft.initial_units,
        "stock_seeded": bool(draft.inventory_enabled and draft.initial_units),
        "dry_run": draft.status == "dry_run",
    }
    if wants_json:
        return JSONResponse(payload)
    note = "Preview only. The website and app were not changed." if draft.status == "dry_run" else f"Created {draft.sku}."
    tab = "specs"
    if request.app.state.settings.howto_enabled and getattr(request.state, "admin", False):
        tab = "howto"
        note = f"{note} How to use is open on this product."
    return _redirect(f"/purchase/catalog/{draft.hyperzod_product_id}?tab={tab}", note)


@router.get("/media/p/{token}")
def public_product_photo(token: str, request: Request, session: Session = Depends(get_session)):
    draft = session.scalar(select(ProductDraft).where(ProductDraft.photo_token == token))
    if draft is None or not draft.photo_path:
        return Response(status_code=404)
    path = (upload_root(request.app.state.settings) / "products" / draft.photo_path).resolve()
    root = (upload_root(request.app.state.settings) / "products").resolve()
    if path.parent != root or not path.is_file():
        return Response(status_code=404)
    return FileResponse(path)


@router.get("/purchase/reports", response_class=HTMLResponse)
def reports(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    date_from = parse_date(request.query_params.get("date_from")) if request.query_params.get("date_from") else None
    date_to = parse_date(request.query_params.get("date_to")) if request.query_params.get("date_to") else None
    return render(
        request,
        "purchase/reports.html",
        suppliers=supplier_report(session, date_from, date_to),
        products=product_report(session, date_from, date_to),
        date_from=date_from.isoformat() if date_from else "",
        date_to=date_to.isoformat() if date_to else "",
    )


@router.get("/purchase/reports/suppliers.csv")
def suppliers_csv(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    date_from = parse_date(request.query_params.get("date_from")) if request.query_params.get("date_from") else None
    date_to = parse_date(request.query_params.get("date_to")) if request.query_params.get("date_to") else None
    rows = [
        [row["name"], row["gstin"], row["bills"], float(from_paise(row["taxable"])), float(from_paise(row["tax"])), float(from_paise(row["grand"]))]
        for row in supplier_report(session, date_from, date_to)
    ]
    body = csv_bytes(["Supplier", "GSTIN", "Bills", "Taxable", "Tax", "Grand"], rows)
    return Response(body, media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="suppliers.csv"'})


@router.get("/purchase/reports/products.csv")
def products_csv(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    date_from = parse_date(request.query_params.get("date_from")) if request.query_params.get("date_from") else None
    date_to = parse_date(request.query_params.get("date_to")) if request.query_params.get("date_to") else None
    rows = [
        [row["sku"], row["name"], row["qty"], float(from_paise(row["taxable"])), float(from_paise(row["tax"])), float(from_paise(row["grand"]))]
        for row in product_report(session, date_from, date_to)
    ]
    body = csv_bytes(["SKU", "Product", "Qty", "Taxable", "Tax", "Grand"], rows)
    return Response(body, media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="products.csv"'})


@router.get("/purchase/ledger", response_class=HTMLResponse)
def ledger(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    product_id = request.query_params.get("product_id") or ""
    products = session.scalars(select(CatalogProduct).where(CatalogProduct.active == 1).order_by(CatalogProduct.name).limit(300)).all()
    return render(request, "purchase/ledger.html", rows=ledger_rows(session, product_id or None), products=products, product_id=product_id)


@router.get("/purchase/reconcile", response_class=HTMLResponse)
def reconcile(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    products = session.scalars(
        select(CatalogProduct).where(CatalogProduct.active == 1, CatalogProduct.inventory_enabled == 1).order_by(CatalogProduct.name).limit(200)
    ).all()
    rows = []
    for product in products:
        figures = expected_stock(session, product.product_id)
        live = product.stock_count
        expected = figures["expected"]
        gap = None if live is None or expected is None else live - expected
        rows.append({"product": product, "expected": expected, "live": live, "gap": gap, "pending": figures["pending"]})
    return render(request, "purchase/reconcile.html", rows=rows)


@router.post("/purchase/reconcile/{product_id}/fix")
def reconcile_fix(request: Request, product_id: str, session: Session = Depends(get_session), csrf: str = Form(""), mode: str = Form("apply")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/reconcile", "Form expired.")
    message = _fix_product(request, session, product_id, mode)
    return _redirect("/purchase/reconcile", message)


def _fix_product(request: Request, session: Session, product_id: str, mode: str) -> str:
    from app.inventory.math import stock_target
    from app.inventory.sync import acquire, release

    client = request.app.state.stock
    settings = request.app.state.settings
    owner = uuid4().hex
    if not acquire(request.app.state.session_factory, [f"product:{product_id}"], owner):
        return "That product is locked by another post."
    try:
        figures = expected_stock(session, product_id)
        if not client.configured():
            return "The store is not configured."
        if settings.stock_sync_dry_run:
            return "Dry run is on. Turn STOCK_SYNC_DRY_RUN off before writing a correction."
        live = client.read_stock(product_id)
        if live is None:
            return "The store did not return a stock count."
        if mode == "push":
            target = figures["expected"]
            if target is None:
                return "There is no ledger count to push."
        else:
            target = stock_target(live, figures["pending"]).total
            if figures["pending"] == 0:
                return "Nothing is waiting. Live stock can differ after sales, and that is left as it is."
        before = live
        result = client.update_counts([(product_id, int(target))])
        if product_id not in result.applied:
            return result.error or "The store did not accept the correction."
        read_back = client.read_stock(product_id)
        status = "verified" if read_back == target else "mismatch"
        audit(
            session,
            actor(request),
            "stock.fix",
            "product",
            product_id,
            {"live": before, "mode": mode},
            {"intended": target, "read_back": read_back, "status": status},
            "",
        )
        product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
        if product and read_back is not None:
            product.stock_count = read_back
        if status == "verified" and mode == "apply":
            for movement in session.scalars(select(StockMovement).where(StockMovement.product_id == product_id, StockMovement.status == "failed")).all():
                movement.status = "verified"
                movement.stock_after = read_back
                movement.detail = "Applied from reconciliation."
        return "Correction verified." if status == "verified" else f"Wrote {target}, read back {read_back}."
    except Exception as exc:
        return str(exc)
    finally:
        release(request.app.state.session_factory, [f"product:{product_id}"], owner)


@router.post("/purchase/queue/run")
def queue_run(request: Request, session: Session = Depends(get_session), csrf: str = Form("")):
    require_purchase(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase", "Form expired.")
    count = run_due(request.app.state.session_factory, request.app.state.stock, request.app.state.settings, limit=10)
    return _redirect("/purchase", f"Queue pass finished. {count} job(s) checked.")


@router.get("/purchase/audit", response_class=HTMLResponse)
def audit_page(request: Request, session: Session = Depends(get_session)):
    require_purchase(request)
    rows = session.scalars(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(200)).all()
    return render(request, "purchase/audit.html", rows=rows)



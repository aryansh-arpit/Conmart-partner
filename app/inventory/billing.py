"""Save purchase bills and read them back for the register and reports."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.config import ROOT, Settings
from app.dates import today_ist, utcnow
from app.inventory.hyperzod import HyperzodStock
from app.inventory.math import (
    amount_in_words,
    calc_bill,
    format_qty,
    gstin_ok,
    gstin_state,
    parse_bps,
    parse_paise,
    parse_qty_milli,
    resolve_tax_split,
    state_name,
    units_for_stock,
)
from app.inventory.products import remember_mapping
from app.inventory.sync import apply_stock, audit, blocking_purchase_status, queue_job, sync_bill
from app.models import (
    CatalogProduct,
    PurchaseBill,
    PurchaseLine,
    StockMovement,
    Supplier,
    SyncJob,
    Warehouse,
)
from app.money import from_paise


class BillError(Exception):
    pass


@dataclass
class LineIn:
    description: str = ""
    batch_no: str = ""
    hsn: str = ""
    qty: str = ""
    unit: str = "Pcs"
    rate: str = ""
    discount_pct: str = "0"
    gst: str = "18"
    stock: bool = True
    product_id: str = ""
    sku: str = ""
    product_name: str = ""
    stock_seeded: bool = False
    seeded_units: int = 0


@dataclass
class BillIn:
    supplier_id: int
    warehouse_id: int
    invoice_no: str
    invoice_date: date
    eway_bill_no: str = ""
    buyer_order_no: str = ""
    delivery_note: str = ""
    delivery_note_date: date | None = None
    payment_terms: str = ""
    reference_no: str = ""
    reference_date: date | None = None
    other_references: str = ""
    dispatch_doc_no: str = ""
    dispatched_through: str = ""
    destination: str = ""
    delivery_terms: str = ""
    tax_mode: str = "auto"
    round_mode: str = "auto"
    round_off: str = ""
    received_by: str = ""
    received_on: date | None = None
    notes: str = ""
    lines: list[LineIn] = field(default_factory=list)


def clean_phone(raw: str) -> str | None | bool:
    raw = (raw or "").strip()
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


def upload_root(settings: Settings) -> Path:
    if settings.bill_upload_dir:
        path = Path(settings.bill_upload_dir)
    else:
        path = ROOT / "data" / "uploads"
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_supplier(session: Session, data: dict, supplier_id: int | None, actor: str) -> Supplier:
    name = " ".join((data.get("name") or "").split()).strip()
    if not name or len(name) > 160:
        raise BillError("Supplier name is required.")
    gstin = (data.get("gstin") or "").strip().upper()
    if gstin and not gstin_ok(gstin):
        raise BillError("GSTIN should look like 09APTPG6455K1ZZ.")
    phone = clean_phone(data.get("phone") or "")
    if phone is False:
        raise BillError("Phone should be a 10-digit mobile, or blank.")
    state = (data.get("state_code") or gstin_state(gstin) or "").strip()
    if state and (len(state) != 2 or not state.isdigit()):
        raise BillError("State code should be 2 digits, such as 09 for Uttar Pradesh.")
    row = session.get(Supplier, supplier_id) if supplier_id else Supplier(name=name)
    if row is None:
        raise BillError("Supplier not found.")
    before = {"name": row.name, "gstin": row.gstin} if supplier_id else None
    row.name = name
    row.gstin = gstin
    row.phone = phone or ""
    row.email = (data.get("email") or "").strip()[:120]
    row.address = (data.get("address") or "").strip()[:800]
    row.city = " ".join((data.get("city") or "Lucknow").split())[:60] or "Lucknow"
    row.state_code = state
    row.state_name = (data.get("state_name") or state_name(state) or "").strip()[:60]
    row.updated_at = utcnow()
    if supplier_id is None:
        session.add(row)
    session.flush()
    audit(session, actor, "supplier.save", "supplier", row.id, before, {"name": row.name, "gstin": row.gstin})
    return row


def save_warehouse(session: Session, data: dict, warehouse_id: int | None, actor: str) -> Warehouse:
    name = " ".join((data.get("name") or "").split()).strip()
    if not name:
        raise BillError("Warehouse name is required.")
    state = (data.get("state_code") or "09").strip()
    if len(state) != 2 or not state.isdigit():
        raise BillError("State code should be 2 digits. Lucknow is 09.")
    gstin = (data.get("gstin") or "").strip().upper()
    if gstin and not gstin_ok(gstin):
        raise BillError("Buyer GSTIN does not look valid.")
    row = session.get(Warehouse, warehouse_id) if warehouse_id else Warehouse(name=name, code="WH")
    if row is None:
        raise BillError("Warehouse not found.")
    row.name = name
    row.city = " ".join((data.get("city") or "Lucknow").split())[:60] or "Lucknow"
    row.state_code = state
    row.state_name = (data.get("state_name") or state_name(state)).strip()[:60]
    row.address = (data.get("address") or "").strip()[:800]
    row.gstin = gstin
    row.phone = (data.get("phone") or "").strip()[:40]
    code = (data.get("code") or row.code or "WH").strip().upper()[:16]
    row.code = code or "WH"
    if warehouse_id is None:
        session.add(row)
    session.flush()
    audit(session, actor, "warehouse.save", "warehouse", row.id, None, {"name": row.name, "city": row.city, "state": state})
    return row


def _manual_round(raw: str) -> int:
    text = (raw or "").strip()
    if not text:
        return 0
    negative = text.startswith("-")
    paise = parse_paise(text.lstrip("-"))
    return -paise if negative else paise


def compute(bill: BillIn, supplier: Supplier, warehouse: Warehouse):
    split = resolve_tax_split(bill.tax_mode, supplier.gstin, warehouse.state_code)
    rows = []
    cleaned: list[tuple[LineIn, int, int, int, int]] = []
    for line in bill.lines:
        if not (line.description or line.product_name):
            continue
        if line.stock and not (line.product_id or "").strip():
            raise BillError(f"{line.description or 'Line'}: link a catalog product, or mark the line as not stocked.")
        qty = parse_qty_milli(line.qty or "0")
        rate = parse_paise(line.rate or "0")
        discount = parse_bps(line.discount_pct or "0")
        gst = parse_bps(line.gst or "0")
        rows.append((qty, rate, discount, gst))
        cleaned.append((line, qty, rate, discount, gst))
    if not cleaned:
        raise BillError("Add at least one line.")
    manual = _manual_round(bill.round_off) if bill.round_mode == "manual" else 0
    totals = calc_bill(rows, split, bill.round_mode, manual)
    return cleaned, totals, split


def _apply_header(row: PurchaseBill, data: BillIn, supplier: Supplier, warehouse: Warehouse, totals, split: str, actor: str) -> None:
    row.supplier_id = supplier.id
    row.warehouse_id = warehouse.id
    row.bill_no = data.invoice_no.strip()
    row.bill_no_key = data.invoice_no.strip().lower()
    row.bill_date = data.invoice_date
    row.eway_bill_no = data.eway_bill_no.strip()[:40]
    row.buyer_order_no = data.buyer_order_no.strip()[:60]
    row.delivery_note = data.delivery_note.strip()[:80]
    row.delivery_note_date = data.delivery_note_date
    row.payment_terms = data.payment_terms.strip()[:120]
    row.reference_no = data.reference_no.strip()[:80]
    row.reference_date = data.reference_date
    row.other_references = data.other_references.strip()[:160]
    row.dispatch_doc_no = data.dispatch_doc_no.strip()[:80]
    row.dispatched_through = data.dispatched_through.strip()[:160]
    row.destination = data.destination.strip()[:160]
    row.delivery_terms = data.delivery_terms.strip()[:160]
    row.supplier_name = supplier.name
    row.supplier_address = supplier.address
    row.supplier_gstin = supplier.gstin
    row.supplier_state = supplier.state_name or state_name(supplier.state_code)
    row.supplier_state_code = supplier.state_code or gstin_state(supplier.gstin) or ""
    row.supplier_phone = supplier.phone
    row.buyer_name = warehouse.name
    row.buyer_address = warehouse.address
    row.buyer_gstin = warehouse.gstin
    row.buyer_state = warehouse.state_name
    row.buyer_state_code = warehouse.state_code
    row.buyer_phone = warehouse.phone
    row.tax_mode = data.tax_mode or "auto"
    row.tax_split = split
    row.round_mode = data.round_mode or "auto"
    row.taxable_paise = totals.taxable_paise
    row.discount_paise = sum(line.discount_paise for line in totals.lines)
    row.cgst_paise = totals.cgst_paise
    row.sgst_paise = totals.sgst_paise
    row.igst_paise = totals.igst_paise
    row.round_off_paise = totals.round_off_paise
    row.grand_paise = totals.grand_paise
    row.amount_words = amount_in_words(totals.grand_paise)
    row.received_by = data.received_by.strip()[:120]
    row.received_on = data.received_on
    row.notes = data.notes.strip()[:2000]
    row.updated_by = actor
    row.updated_at = utcnow()


def _replace_lines(session: Session, bill: PurchaseBill, cleaned, totals, supplier_id: int) -> None:
    for old in session.scalars(select(PurchaseLine).where(PurchaseLine.bill_id == bill.id)).all():
        session.delete(old)
    session.flush()
    for position, ((line, qty, rate, discount, gst), result) in enumerate(zip(cleaned, totals.lines)):
        stock = bool(line.stock) and bool((line.product_id or "").strip())
        row = PurchaseLine(
            bill_id=bill.id,
            position=position,
            description=(line.description or line.product_name).strip()[:300],
            batch_no=line.batch_no.strip()[:60],
            hsn=line.hsn.strip()[:16],
            product_id=(line.product_id or "").strip() if stock else "",
            sku=(line.sku or "").strip()[:64],
            product_name=(line.product_name or "").strip()[:200],
            stock_item=1 if stock else 0,
            stock_seeded=1 if stock and line.stock_seeded else 0,
            seeded_units=int(line.seeded_units or 0) if stock and line.stock_seeded else 0,
            unit=(line.unit or "Pcs").strip()[:24] or "Pcs",
            qty_milli=qty,
            rate_paise=rate,
            discount_bps=discount,
            discount_paise=result.discount_paise,
            gst_bps=gst,
            taxable_paise=result.taxable_paise,
            cgst_paise=result.cgst_paise,
            sgst_paise=result.sgst_paise,
            igst_paise=result.igst_paise,
            sync_status="pending" if stock else "skipped",
        )
        if stock and units_for_stock(qty) <= 0:
            raise BillError(f"{row.description}: quantity rounds to 0 stock units.")
        session.add(row)
        if stock:
            remember_mapping(session, supplier_id, row.description, row.product_id, row.sku, row.product_name, row.hsn)


def _duplicate(session: Session, supplier_id: int, bill_no: str, bill_id: int | None) -> bool:
    key = bill_no.strip().lower()
    other = session.scalar(select(PurchaseBill).where(PurchaseBill.supplier_id == supplier_id, PurchaseBill.bill_no_key == key))
    return bool(other and other.id != bill_id)


def save_bill(session: Session, data: BillIn, bill_id: int | None, actor: str) -> PurchaseBill:
    if not data.invoice_no.strip():
        raise BillError("Invoice number is required.")
    if len(data.invoice_no.strip()) > 60:
        raise BillError("Invoice number is too long.")
    supplier = session.get(Supplier, data.supplier_id)
    warehouse = session.get(Warehouse, data.warehouse_id)
    if supplier is None or not supplier.active:
        raise BillError("Choose a supplier.")
    if warehouse is None or not warehouse.active:
        raise BillError("Choose a warehouse.")
    if _duplicate(session, supplier.id, data.invoice_no, bill_id):
        raise BillError("This supplier already has that invoice number.")
    cleaned, totals, split = compute(data, supplier, warehouse)
    if bill_id:
        bill = session.get(PurchaseBill, bill_id)
        if bill is None:
            raise BillError("Bill not found.")
        if bill.status != "draft":
            raise BillError("A posted bill cannot be edited. Void it and enter a new one.")
    else:
        bill = PurchaseBill(supplier_id=supplier.id, warehouse_id=warehouse.id, bill_no=data.invoice_no.strip(), bill_no_key=data.invoice_no.strip().lower(), bill_date=data.invoice_date, created_by=actor, status="draft")
        session.add(bill)
        session.flush()
    _apply_header(bill, data, supplier, warehouse, totals, split, actor)
    _replace_lines(session, bill, cleaned, totals, supplier.id)
    audit(
        session,
        actor,
        "bill.save",
        "bill",
        bill.id,
        None,
        {"invoice_no": bill.bill_no, "grand_paise": bill.grand_paise, "status": bill.status},
    )
    return bill


def post_bill(factory, session: Session, bill_id: int, client: HyperzodStock, settings: Settings, actor: str) -> str:
    bill = session.get(PurchaseBill, bill_id)
    if bill is None:
        raise BillError("Bill not found.")
    if bill.status == "voided":
        raise BillError("A voided bill stays voided.")
    if bill.status == "draft":
        lines = session.scalars(select(PurchaseLine).where(PurchaseLine.bill_id == bill.id)).all()
        if not lines:
            raise BillError("Add at least one line before posting.")
        bill.status = "posted"
        bill.posted_at = utcnow()
        bill.updated_by = actor
        if not bill.due_date:
            from datetime import timedelta

            days = int(bill.credit_days or 0)
            bill.due_date = bill.bill_date + timedelta(days=days)
        audit(session, actor, "bill.post", "bill", bill.id, {"status": "draft"}, {"status": "posted", "grand_paise": bill.grand_paise})
        session.commit()
    if bill.stock_held_by == "grn":
        bill.sync_status = "skipped"
        bill.sync_detail = "Stock was already received on the goods receipt, so this bill does not add it again."
        session.commit()
        return bill.sync_detail
    return sync_bill(factory, session, bill, client, settings, actor, "purchase")


def void_bill(factory, session: Session, bill_id: int, client: HyperzodStock, settings: Settings, actor: str) -> str:
    bill = session.get(PurchaseBill, bill_id)
    if bill is None:
        raise BillError("Bill not found.")
    if bill.status == "voided":
        return "This bill is already voided."
    if bill.status != "posted":
        raise BillError("Only a posted bill can be voided.")
    blocked = blocking_purchase_status(session, bill)
    if blocked:
        raise BillError("Stock sync is unfinished. Retry it before voiding so the quantity is not removed twice.")
    message = sync_bill(factory, session, bill, client, settings, actor, "reversal")
    failed = session.scalars(
        select(StockMovement).where(
            StockMovement.bill_id == bill.id,
            StockMovement.kind == "reversal",
            StockMovement.status.in_(("failed", "mismatch", "unverified", "writing", "queued")),
        )
    ).all()
    if failed:
        bill.sync_status = "failed"
        bill.sync_detail = "Void did not finish. Stock was not fully reversed."
        queue_job(session, bill.id, "reversal", 30, bill.sync_detail)
        return bill.sync_detail
    bill.status = "voided"
    bill.voided_at = utcnow()
    bill.updated_by = actor
    audit(session, actor, "bill.void", "bill", bill.id, {"status": "posted"}, {"status": "voided"})
    from app.inventory.sync import _refresh_bill

    _refresh_bill(session, bill)
    if bill.sync_status == "dry_run":
        return "Bill voided as a dry run. Live stock was not changed."
    return message or "Bill voided and stock reduced."


def retry_bill(factory, session: Session, bill_id: int, client: HyperzodStock, settings: Settings, actor: str) -> str:
    bill = session.get(PurchaseBill, bill_id)
    if bill is None:
        raise BillError("Bill not found.")
    if bill.status == "voided":
        return "This bill is voided. Stock was not posted again."
    if bill.status != "posted":
        raise BillError("Post the bill before retrying stock.")
    reversal = session.scalar(select(StockMovement).where(StockMovement.bill_id == bill.id, StockMovement.kind == "reversal"))
    if reversal and bill.status != "voided":
        return void_bill(factory, session, bill_id, client, settings, actor)
    return sync_bill(factory, session, bill, client, settings, actor, "purchase")


def month_start(day: date, offset: int) -> date:
    month_index = day.month - 1 + offset
    year = day.year + month_index // 12
    month = month_index % 12 + 1
    return date(year, month, 1)


def dashboard(session: Session, settings: Settings) -> dict:
    today = today_ist()
    start = today.replace(day=1)
    posted = select(PurchaseBill).where(PurchaseBill.status == "posted")
    month_bills = session.scalars(posted.where(PurchaseBill.bill_date >= start, PurchaseBill.bill_date <= today)).all()
    month_total = sum(bill.grand_paise for bill in month_bills)
    months = []
    peak = 1
    for offset in range(-5, 1):
        begin = month_start(today, offset)
        end = month_start(today, offset + 1) - timedelta(days=1)
        amount = session.scalar(
            select(func.coalesce(func.sum(PurchaseBill.grand_paise), 0)).where(
                PurchaseBill.status == "posted",
                PurchaseBill.bill_date >= begin,
                PurchaseBill.bill_date <= end,
            )
        ) or 0
        peak = max(peak, int(amount))
        months.append({"label": begin.strftime("%b"), "paise": int(amount)})
    for row in months:
        row["pct"] = round(row["paise"] * 100 / peak)
    supplier_rows = session.execute(
        select(PurchaseBill.supplier_name, func.sum(PurchaseBill.grand_paise), func.count())
        .where(PurchaseBill.status == "posted", PurchaseBill.bill_date >= start, PurchaseBill.bill_date <= today)
        .group_by(PurchaseBill.supplier_name)
        .order_by(func.sum(PurchaseBill.grand_paise).desc())
        .limit(5)
    ).all()
    top = [{"name": name, "paise": int(amount or 0), "bills": int(count)} for name, amount, count in supplier_rows]
    top_peak = max([row["paise"] for row in top], default=1) or 1
    for row in top:
        row["pct"] = round(row["paise"] * 100 / top_peak)
    low = session.scalars(
        select(CatalogProduct)
        .where(
            CatalogProduct.active == 1,
            CatalogProduct.inventory_enabled == 1,
            CatalogProduct.stock_count.is_not(None),
            CatalogProduct.stock_count <= CatalogProduct.reorder_level,
        )
        .order_by(CatalogProduct.stock_count, CatalogProduct.name)
        .limit(12)
    ).all()
    recent = session.scalars(select(PurchaseBill).order_by(PurchaseBill.id.desc()).limit(6)).all()
    queued = session.scalar(select(func.count()).select_from(SyncJob).where(SyncJob.status.in_(("queued", "running")))) or 0
    attention = session.scalar(
        select(func.count()).select_from(PurchaseBill).where(PurchaseBill.sync_status.in_(("failed", "mismatch", "partial", "unverified")))
    ) or 0
    return {
        "month_total": month_total,
        "month_count": len(month_bills),
        "month_label": start.strftime("%B %Y"),
        "months": months,
        "top": top,
        "low": low,
        "recent": recent,
        "queued": queued,
        "attention": attention,
        "catalog": session.scalar(select(func.count()).select_from(CatalogProduct).where(CatalogProduct.active == 1)) or 0,
        "dry_run": settings.stock_sync_dry_run,
    }


def filtered_bills(session: Session, filters: dict) -> list[PurchaseBill]:
    statement = select(PurchaseBill)
    if filters.get("supplier_id"):
        statement = statement.where(PurchaseBill.supplier_id == int(filters["supplier_id"]))
    if filters.get("warehouse_id"):
        statement = statement.where(PurchaseBill.warehouse_id == int(filters["warehouse_id"]))
    if filters.get("status") and filters["status"] != "all":
        statement = statement.where(PurchaseBill.status == filters["status"])
    if filters.get("date_from"):
        statement = statement.where(PurchaseBill.bill_date >= filters["date_from"])
    if filters.get("date_to"):
        statement = statement.where(PurchaseBill.bill_date <= filters["date_to"])
    if filters.get("q"):
        like = f"%{filters['q'].replace('%', '').replace('_', '')}%"
        statement = statement.where(or_(PurchaseBill.bill_no.ilike(like), PurchaseBill.supplier_name.ilike(like), PurchaseBill.eway_bill_no.ilike(like)))
    if filters.get("product_id"):
        statement = statement.where(
            PurchaseBill.id.in_(select(PurchaseLine.bill_id).where(PurchaseLine.product_id == filters["product_id"]))
        )
    return list(session.scalars(statement.order_by(PurchaseBill.bill_date.desc(), PurchaseBill.id.desc()).limit(500)).all())


def supplier_report(session: Session, date_from: date | None, date_to: date | None) -> list[dict]:
    statement = select(
        PurchaseBill.supplier_name,
        PurchaseBill.supplier_gstin,
        func.count(),
        func.coalesce(func.sum(PurchaseBill.taxable_paise), 0),
        func.coalesce(func.sum(PurchaseBill.cgst_paise + PurchaseBill.sgst_paise + PurchaseBill.igst_paise), 0),
        func.coalesce(func.sum(PurchaseBill.grand_paise), 0),
    ).where(PurchaseBill.status == "posted")
    if date_from:
        statement = statement.where(PurchaseBill.bill_date >= date_from)
    if date_to:
        statement = statement.where(PurchaseBill.bill_date <= date_to)
    statement = statement.group_by(PurchaseBill.supplier_name, PurchaseBill.supplier_gstin).order_by(func.sum(PurchaseBill.grand_paise).desc())
    return [
        {"name": name, "gstin": gstin, "bills": int(count), "taxable": int(taxable), "tax": int(tax), "grand": int(grand)}
        for name, gstin, count, taxable, tax, grand in session.execute(statement).all()
    ]


def product_report(session: Session, date_from: date | None, date_to: date | None) -> list[dict]:
    statement = (
        select(
            PurchaseLine.sku,
            PurchaseLine.product_name,
            PurchaseLine.description,
            func.coalesce(func.sum(PurchaseLine.qty_milli), 0),
            func.coalesce(func.sum(PurchaseLine.taxable_paise), 0),
            func.coalesce(func.sum(PurchaseLine.cgst_paise + PurchaseLine.sgst_paise + PurchaseLine.igst_paise), 0),
        )
        .join(PurchaseBill, PurchaseBill.id == PurchaseLine.bill_id)
        .where(PurchaseBill.status == "posted")
    )
    if date_from:
        statement = statement.where(PurchaseBill.bill_date >= date_from)
    if date_to:
        statement = statement.where(PurchaseBill.bill_date <= date_to)
    statement = statement.group_by(PurchaseLine.sku, PurchaseLine.product_name, PurchaseLine.description)
    rows = []
    for sku, name, description, qty, taxable, tax in session.execute(statement).all():
        rows.append(
            {
                "sku": sku,
                "name": name or description,
                "qty": format_qty(int(qty)),
                "taxable": int(taxable),
                "tax": int(tax),
                "grand": int(taxable) + int(tax),
            }
        )
    rows.sort(key=lambda row: row["grand"], reverse=True)
    return rows


def ledger_rows(session: Session, product_id: str | None) -> list[StockMovement]:
    statement = select(StockMovement).order_by(StockMovement.id.desc())
    if product_id:
        statement = statement.where(StockMovement.product_id == product_id)
    return list(session.scalars(statement.limit(400)).all())


def expected_stock(session: Session, product_id: str) -> dict:
    movements = list(
        session.scalars(select(StockMovement).where(StockMovement.product_id == product_id).order_by(StockMovement.id)).all()
    )
    verified = [row for row in movements if row.status == "verified" and row.stock_after is not None]
    last = verified[-1].stock_after if verified else None
    pending = 0
    for row in movements:
        if row.status in {"failed", "queued", "pending"}:
            pending += row.requested_units
    expected = None if last is None and not pending else (last or 0) + pending
    return {"expected": expected, "pending": pending, "last_verified": last}


def parse_date(value: str | None) -> date | None:
    value = (value or "").strip()
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as exc:
        raise BillError("Use a date like 2026-11-24.") from exc

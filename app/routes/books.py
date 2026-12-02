"""Purchase orders, receipts, returns, payments, godowns and GST screens."""

from __future__ import annotations

import json
from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import csrf_ok, require_purchase
from app.config import Settings
from app.dates import today_ist
from app.inventory.billing import post_bill
from app.inventory.books import (
    BooksError,
    ageing,
    bill_from_grn,
    book_qty,
    cash_book,
    code39_svg,
    day_book,
    itc_rows,
    match_gstr2b,
    parse_gstr2b,
    save_debit_note,
    save_grn,
    save_order,
    save_payment,
    supplier_balance,
    supplier_ledger,
    transfer_stock,
    verify_stock,
)
from app.inventory.export import csv_bytes, pdf_bytes, xlsx_bytes
from app.inventory.live import category_choices, last_sync, load_inventory
from app.inventory.hyperzod import HyperzodError
from app.inventory.products import refresh_catalog, refresh_categories
from app.inventory.specs import SPEC_SUGGESTIONS, build_description_html, load_copy, publish_copy, rows_from_form
from app.inventory.math import format_qty
from app.models import (
    CatalogProduct,
    DebitNote,
    Godown,
    GoodsReceipt,
    GoodsReceiptLine,
    Gstr2bRow,
    MoneyAccount,
    PurchaseBill,
    PurchaseOrder,
    PurchaseOrderLine,
    StockLayer,
    StockMovement,
    StockTransfer,
    Supplier,
    SupplierPayment,
    Warehouse,
)
from app.money import format_inr, from_paise
from app.routes.purchase import actor, render
from app.routes.webhook import get_session
from app.staffing import owns_godown, scope_godowns

router = APIRouter()


def _redirect(path: str, msg: str | None = None) -> RedirectResponse:
    if msg:
        sep = "&" if "?" in path else "?"
        path = f"{path}{sep}msg={quote(msg)}"
    return RedirectResponse(path, status_code=303)


def _day(value: str | None) -> date:
    raw = (value or "").strip()
    if not raw:
        return today_ist()
    try:
        return date.fromisoformat(raw)
    except ValueError as exc:
        raise BooksError("Use a date like 2026-11-24.") from exc


def _guard(request: Request) -> None:
    require_purchase(request)


def _scope(request: Request, session: Session) -> list[Godown] | None:
    return scope_godowns(session, request)


def _godowns(session: Session, scope: list[Godown] | None) -> list[Godown]:
    if scope is not None:
        return scope
    return list(session.scalars(select(Godown).where(Godown.active == 1).order_by(Godown.city, Godown.name)).all())


def _limit_ids(scope: list[Godown] | None) -> list[int] | None:
    if scope is None:
        return None
    return [row.id for row in scope] or [-1]


@router.get("/purchase/po", response_class=HTMLResponse)
def orders(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    scope = _scope(request, session)
    statement = select(PurchaseOrder).order_by(PurchaseOrder.id.desc())
    ids = _limit_ids(scope)
    if ids is not None:
        statement = statement.where(PurchaseOrder.godown_id.in_(ids))
    rows = session.scalars(statement).all()
    suppliers = {row.id: row for row in session.scalars(select(Supplier).where(Supplier.active == 1)).all()}
    return render(
        request,
        "purchase/po.html",
        orders=rows,
        suppliers=suppliers,
        warehouses=session.scalars(select(Warehouse).where(Warehouse.active == 1)).all(),
        godowns=_godowns(session, scope),
    )


@router.post("/purchase/po")
async def create_order(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/purchase/po", "That page expired. Open it again.")
    lines = []
    descriptions = form.getlist("description")
    for index, description in enumerate(descriptions):
        text = str(description).strip()
        qty = str(form.getlist("qty")[index] if index < len(form.getlist("qty")) else "").strip()
        if not text or not qty:
            continue
        lines.append(
            {
                "description": text,
                "qty": qty,
                "rate": str(form.getlist("rate")[index] if index < len(form.getlist("rate")) else "0"),
                "unit": str(form.getlist("unit")[index] if index < len(form.getlist("unit")) else "piece"),
                "gst": str(form.getlist("gst")[index] if index < len(form.getlist("gst")) else "18"),
                "hsn": str(form.getlist("hsn")[index] if index < len(form.getlist("hsn")) else ""),
                "product_id": str(form.getlist("product_id")[index] if index < len(form.getlist("product_id")) else ""),
                "sku": str(form.getlist("sku")[index] if index < len(form.getlist("sku")) else ""),
            }
        )
    try:
        order = save_order(
            session,
            int(form.get("supplier_id") or 0),
            int(form.get("warehouse_id") or 0),
            _day(str(form.get("order_date") or "")),
            lines,
            actor(request),
            notes=str(form.get("notes") or ""),
        )
        scope = _scope(request, session)
        if scope is not None:
            if not scope:
                raise BooksError("No godown is assigned to you.")
            if not owns_godown(scope, order.godown_id):
                order.godown_id = scope[0].id
    except (BooksError, ValueError) as exc:
        return _redirect("/purchase/po", str(exc))
    return _redirect(f"/purchase/po/{order.id}", f"{order.voucher_no} saved.")


@router.get("/purchase/po/{order_id}", response_class=HTMLResponse)
def order_detail(request: Request, order_id: int, session: Session = Depends(get_session)):
    _guard(request)
    order = session.get(PurchaseOrder, order_id)
    if order is None:
        return _redirect("/purchase/po", "That order was not found.")
    scope = _scope(request, session)
    if not owns_godown(scope, order.godown_id):
        return _redirect("/purchase/po", "That order is in another godown.")
    lines = session.scalars(
        select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == order.id).order_by(PurchaseOrderLine.position)
    ).all()
    live = {}
    for line in lines:
        if not line.product_id:
            continue
        cached = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == line.product_id))
        live[line.product_id] = None if cached is None else cached.stock_count
    receipts = session.scalars(select(GoodsReceipt).where(GoodsReceipt.order_id == order.id)).all()
    supplier = session.get(Supplier, order.supplier_id)
    return render(
        request,
        "purchase/po_detail.html",
        order=order,
        lines=lines,
        receipts=receipts,
        supplier=supplier,
        godowns=_godowns(session, scope),
        format_qty=format_qty,
        live=live,
    )


@router.post("/purchase/po/{order_id}/grn")
async def receive(request: Request, order_id: int, session: Session = Depends(get_session)):
    _guard(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect(f"/purchase/po/{order_id}", "That page expired. Open it again.")
    receipts = []
    qtys = form.getlist("qty")
    for index, line_id in enumerate(form.getlist("line_id")):
        qty = str(qtys[index] if index < len(qtys) else "").strip()
        if not qty or qty in {"0", "0.0"}:
            continue
        product_ids = form.getlist("product_id")
        skus = form.getlist("sku")
        receipts.append(
            {
                "line_id": str(line_id),
                "qty": qty,
                "product_id": str(product_ids[index] if index < len(product_ids) else ""),
                "sku": str(skus[index] if index < len(skus) else ""),
            }
        )
    try:
        godown_id = int(form.get("godown_id") or 0)
        if not owns_godown(_scope(request, session), godown_id):
            raise BooksError("That godown is not assigned to you.")
        grn = save_grn(
            session,
            request.app.state.stock,
            request.app.state.settings,
            order_id=order_id,
            godown_id=godown_id,
            receipt_date=_day(str(form.get("receipt_date") or "")),
            receipts=receipts,
            actor=actor(request),
        )
    except (BooksError, ValueError) as exc:
        return _redirect(f"/purchase/po/{order_id}", str(exc))
    return _redirect("/purchase/grn", f"{grn.voucher_no} posted.")


@router.get("/purchase/grn", response_class=HTMLResponse)
def receipts(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    scope = _scope(request, session)
    statement = select(GoodsReceipt).order_by(GoodsReceipt.id.desc())
    ids = _limit_ids(scope)
    if ids is not None:
        statement = statement.where(GoodsReceipt.godown_id.in_(ids))
    rows = session.scalars(statement).all()
    suppliers = {row.id: row for row in session.scalars(select(Supplier)).all()}
    godowns = {row.id: row for row in session.scalars(select(Godown)).all()}
    billed = {row.grn_id for row in session.scalars(select(PurchaseBill).where(PurchaseBill.grn_id.is_not(None))).all()}
    return render(request, "purchase/grn.html", receipts=rows, suppliers=suppliers, godowns=godowns, billed=billed)


@router.post("/purchase/grn/{grn_id}/bill")
def grn_bill(request: Request, grn_id: int, session: Session = Depends(get_session), csrf: str = Form("")):
    _guard(request)
    if getattr(request.state, "role", "") == "warehouse":
        return _redirect("/purchase/grn", "Accounts turns a receipt into a bill.")
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/grn", "That page expired. Open it again.")
    try:
        bill = bill_from_grn(session, grn_id, actor(request))
    except BooksError as exc:
        return _redirect("/purchase/grn", str(exc))
    return _redirect(f"/purchase/bills/{bill.id}", f"Draft {bill.bill_no} is ready to post.")


@router.get("/purchase/debit", response_class=HTMLResponse)
def debit_notes(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    scope = _scope(request, session)
    statement = select(DebitNote).order_by(DebitNote.id.desc())
    ids = _limit_ids(scope)
    if ids is not None:
        statement = statement.where(DebitNote.godown_id.in_(ids))
    notes = session.scalars(statement).all()
    suppliers = {row.id: row for row in session.scalars(select(Supplier).where(Supplier.active == 1)).all()}
    return render(
        request,
        "purchase/debit.html",
        notes=notes,
        suppliers=suppliers,
        warehouses=session.scalars(select(Warehouse).where(Warehouse.active == 1)).all(),
        godowns=_godowns(session, scope),
        posted=session.scalars(select(PurchaseBill).where(PurchaseBill.status == "posted").order_by(PurchaseBill.id.desc())).all(),
    )


@router.post("/purchase/debit")
async def create_debit(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/purchase/debit", "That page expired. Open it again.")
    lines = []
    for index, description in enumerate(form.getlist("description")):
        text = str(description).strip()
        qty = str(form.getlist("qty")[index] if index < len(form.getlist("qty")) else "").strip()
        if not text or not qty:
            continue
        lines.append(
            {
                "description": text,
                "qty": qty,
                "rate": str(form.getlist("rate")[index] if index < len(form.getlist("rate")) else "0"),
                "unit": str(form.getlist("unit")[index] if index < len(form.getlist("unit")) else "piece"),
                "gst": str(form.getlist("gst")[index] if index < len(form.getlist("gst")) else "18"),
                "hsn": str(form.getlist("hsn")[index] if index < len(form.getlist("hsn")) else ""),
                "product_id": str(form.getlist("product_id")[index] if index < len(form.getlist("product_id")) else ""),
                "sku": str(form.getlist("sku")[index] if index < len(form.getlist("sku")) else ""),
            }
        )
    bill_id = str(form.get("bill_id") or "").strip()
    try:
        godown_id = int(form.get("godown_id") or 0)
        if not owns_godown(_scope(request, session), godown_id):
            raise BooksError("That godown is not assigned to you.")
        note = save_debit_note(
            session,
            request.app.state.stock,
            request.app.state.settings,
            supplier_id=int(form.get("supplier_id") or 0),
            warehouse_id=int(form.get("warehouse_id") or 0),
            godown_id=godown_id,
            note_date=_day(str(form.get("note_date") or "")),
            reason=str(form.get("reason") or ""),
            lines=lines,
            actor=actor(request),
            bill_id=int(bill_id) if bill_id else None,
        )
    except (BooksError, ValueError) as exc:
        return _redirect("/purchase/debit", str(exc))
    return _redirect("/purchase/debit", f"{note.voucher_no} posted. Supplier balance is reduced.")


@router.get("/purchase/payments", response_class=HTMLResponse)
def payments(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    rows = session.scalars(select(SupplierPayment).order_by(SupplierPayment.id.desc()).limit(40)).all()
    suppliers = {row.id: row for row in session.scalars(select(Supplier)).all()}
    accounts = session.scalars(select(MoneyAccount).where(MoneyAccount.active == 1)).all()
    open_bills = []
    for bill in session.scalars(select(PurchaseBill).where(PurchaseBill.status == "posted").order_by(PurchaseBill.bill_date)).all():
        from app.inventory.books import bill_outstanding

        due = bill_outstanding(session, bill)
        if due > 0:
            open_bills.append({"bill": bill, "due": due, "supplier": suppliers.get(bill.supplier_id)})
    return render(
        request,
        "purchase/payments.html",
        payments=rows,
        suppliers=session.scalars(select(Supplier).where(Supplier.active == 1).order_by(Supplier.name)).all(),
        named=suppliers,
        accounts=accounts,
        open_bills=open_bills,
    )


@router.post("/purchase/payments")
async def create_payment(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/purchase/payments", "That page expired. Open it again.")
    supplier_id = int(form.get("supplier_id") or 0)
    allocations = []
    amounts = form.getlist("alloc")
    for index, bill_id in enumerate(form.getlist("bill_id")):
        amount = str(amounts[index] if index < len(amounts) else "").strip()
        if not amount or amount in {"0", "0.0", "0.00"}:
            continue
        bill = session.get(PurchaseBill, int(bill_id))
        if bill and bill.supplier_id == supplier_id:
            allocations.append({"bill_id": str(bill_id), "amount": amount})
    try:
        payment = save_payment(
            session,
            supplier_id=supplier_id,
            account_id=int(form.get("account_id") or 0),
            pay_date=_day(str(form.get("pay_date") or "")),
            mode=str(form.get("mode") or ""),
            amount=str(form.get("amount") or ""),
            reference=str(form.get("reference") or ""),
            allocations=allocations,
            actor=actor(request),
        )
    except (BooksError, ValueError) as exc:
        return _redirect("/purchase/payments", str(exc))
    spare = payment.amount_paise - payment.allocated_paise
    extra = " The rest stays on account." if spare else ""
    return _redirect("/purchase/payments", f"{payment.voucher_no} saved.{extra}")


@router.get("/purchase/outstanding", response_class=HTMLResponse)
def outstanding(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    rows = ageing(session)
    return render(request, "purchase/outstanding.html", rows=rows, today=today_ist().isoformat())


@router.get("/purchase/outstanding.xlsx")
def outstanding_xlsx(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    headers = ["Supplier", "City", "Balance", "0-30", "31-60", "61-90", "90+"]
    table = []
    for row in ageing(session):
        supplier = row["supplier"]
        table.append(
            [
                supplier.name,
                supplier.city,
                format_inr(from_paise(row["balance"])),
                format_inr(from_paise(row["d30"])),
                format_inr(from_paise(row["d60"])),
                format_inr(from_paise(row["d90"])),
                format_inr(from_paise(row["d90p"])),
            ]
        )
    body = xlsx_bytes(headers, table, "Outstanding")
    return Response(
        body,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=outstanding.xlsx"},
    )


@router.get("/purchase/outstanding.csv")
def outstanding_csv(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    headers = ["Supplier", "City", "Balance", "0-30", "31-60", "61-90", "90+"]
    table = [
        [row["supplier"].name, row["supplier"].city, row["balance"], row["d30"], row["d60"], row["d90"], row["d90p"]]
        for row in ageing(session)
    ]
    return Response(csv_bytes(headers, table), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=outstanding.csv"})


@router.get("/purchase/day", response_class=HTMLResponse)
def day(request: Request, session: Session = Depends(get_session), on: str = ""):
    _guard(request)
    try:
        chosen = _day(on)
    except BooksError as exc:
        return _redirect("/purchase/day", str(exc))
    return render(request, "purchase/day.html", chosen=chosen.isoformat(), rows=day_book(session, chosen))


@router.get("/purchase/cash", response_class=HTMLResponse)
def cash(request: Request, session: Session = Depends(get_session), account: int = 0):
    _guard(request)
    accounts = list(session.scalars(select(MoneyAccount).where(MoneyAccount.active == 1)).all())
    current = next((row for row in accounts if row.id == account), accounts[0] if accounts else None)
    rows = cash_book(session, current.id) if current else []
    return render(request, "purchase/cash.html", accounts=accounts, current=current, rows=rows)


@router.get("/purchase/party/{supplier_id}", response_class=HTMLResponse)
def party(request: Request, supplier_id: int, session: Session = Depends(get_session)):
    _guard(request)
    supplier = session.get(Supplier, supplier_id)
    if supplier is None:
        return _redirect("/purchase/outstanding", "That supplier was not found.")
    return render(
        request,
        "purchase/party.html",
        supplier=supplier,
        rows=supplier_ledger(session, supplier.id),
        balance=supplier_balance(session, supplier.id),
    )


@router.get("/purchase/party/{supplier_id}.pdf")
def party_pdf(request: Request, supplier_id: int, session: Session = Depends(get_session)):
    _guard(request)
    supplier = session.get(Supplier, supplier_id)
    if supplier is None:
        return _redirect("/purchase/outstanding", "That supplier was not found.")
    lines = [f"Balance {format_inr(from_paise(supplier_balance(session, supplier.id)))}"]
    for row in supplier_ledger(session, supplier.id):
        when = row["date"].isoformat() if row["date"] else "Opening"
        lines.append(
            f"{when}  {row['voucher']}  Dr {format_inr(from_paise(row['debit']))}  Cr {format_inr(from_paise(row['credit']))}  Bal {format_inr(from_paise(row['balance']))}"
        )
    body = pdf_bytes(f"{supplier.name} ledger", lines)
    filename = f"ledger-{supplier.id}.pdf"
    return Response(body, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename={filename}"})


@router.get("/purchase/godowns", response_class=HTMLResponse)
def godowns(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    scope = _scope(request, session)
    rows = _godowns(session, scope)
    products = list(session.scalars(select(CatalogProduct).where(CatalogProduct.active == 1).order_by(CatalogProduct.name)).all())
    seen = {row.product_id for row in products}
    for product_id in session.scalars(select(StockMovement.product_id).distinct()).all():
        if product_id and product_id not in seen:
            products.append(CatalogProduct(product_id=product_id, name=product_id, sku=""))
            seen.add(product_id)
    report = []
    for godown in rows:
        held = []
        for product in products:
            qty = book_qty(session, product.product_id, godown.id)
            if qty:
                held.append({"name": product.name or product.product_id, "sku": product.sku, "qty": qty})
        report.append({"godown": godown, "held": held})
    transfers = session.scalars(select(StockTransfer).order_by(StockTransfer.id.desc()).limit(20)).all()
    if scope is not None:
        allowed = {row.id for row in scope}
        transfers = [row for row in transfers if row.from_godown_id in allowed or row.to_godown_id in allowed]
    names = {row.id: row for row in session.scalars(select(Godown)).all()}
    return render(request, "purchase/godowns.html", report=report, products=products, transfers=transfers, names=names)


@router.post("/purchase/godowns/transfer")
def transfer(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    from_id: int = Form(0),
    to_id: int = Form(0),
    product_id: str = Form(""),
    qty: str = Form(""),
    unit: str = Form("piece"),
    on: str = Form(""),
):
    _guard(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/godowns", "That page expired. Open it again.")
    scope = _scope(request, session)
    try:
        if not owns_godown(scope, from_id) or not owns_godown(scope, to_id):
            raise BooksError("That godown is not assigned to you.")
        row = transfer_stock(
            session,
            request.app.state.stock,
            request.app.state.settings,
            from_id=from_id,
            to_id=to_id,
            product_id=product_id.strip(),
            qty=qty,
            unit=unit,
            day=_day(on),
            actor=actor(request),
        )
    except (BooksError, ValueError) as exc:
        return _redirect("/purchase/godowns", str(exc))
    return _redirect("/purchase/godowns", f"{row.voucher_no} moved.")


def _inventory_query(request: Request) -> dict:
    sort = request.query_params.get("sort") or "name"
    return {
        "q": request.query_params.get("q") or "",
        "category": request.query_params.get("category") or "",
        "sort": sort,
    }


@router.get("/purchase/stock", response_class=HTMLResponse)
def stock(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    scope = _scope(request, session)
    query = _inventory_query(request)
    ids = None if scope is None else [row.id for row in scope]
    rows = load_inventory(session, godown_ids=ids, **query)
    return render(
        request,
        "purchase/stock.html",
        rows=rows,
        categories=category_choices(session),
        sync=last_sync(session),
        godowns=_godowns(session, scope),
        **query,
    )


@router.get("/purchase/stock.xlsx")
def stock_xlsx(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    scope = _scope(request, session)
    query = _inventory_query(request)
    ids = None if scope is None else [row.id for row in scope]
    rows = load_inventory(session, godown_ids=ids, **query)
    headers = ["SKU", "Name", "Category", "Price", "Live stock", "Last purchase rate", "Godowns", "Unit"]
    table = []
    for row in rows:
        table.append(
            [
                row["sku"],
                row["name"],
                row["category"],
                "" if row["price_paise"] is None else float(from_paise(row["price_paise"])),
                "" if row["stock"] is None else row["stock"],
                "" if row["last_rate"] is None else float(from_paise(row["last_rate"])),
                " · ".join(row["godowns"]),
                row["unit"],
            ]
        )
    body = xlsx_bytes(headers, table, "Live inventory")
    return Response(
        body,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=live-inventory.xlsx"},
    )


@router.post("/purchase/stock/refresh")
def stock_refresh(request: Request, session: Session = Depends(get_session), csrf: str = Form("")):
    _guard(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/stock", "That page expired. Open it again.")
    try:
        try:
            refresh_categories(session, request.app.state.stock)
        except Exception:
            pass
        count = refresh_catalog(session, request.app.state.stock)
    except Exception as exc:
        return _redirect("/purchase/stock", _public_error(str(exc)))
    return _redirect("/purchase/stock", f"{count} products loaded from the store. Nothing was written back.")


def _public_error(text: str) -> str:
    import re

    cleaned = re.sub(r"hyperzod", "the store", text or "", flags=re.I)
    cleaned = re.sub(r"webhook", "event", cleaned, flags=re.I)
    return cleaned[:240] or "The store could not be read."


@router.post("/purchase/stock/verify")
def adjust(
    request: Request,
    session: Session = Depends(get_session),
    csrf: str = Form(""),
    godown_id: int = Form(0),
    product_id: str = Form(""),
    counted: str = Form(""),
    unit: str = Form("piece"),
    reason: str = Form(""),
    on: str = Form(""),
):
    _guard(request)
    if not csrf_ok(request, csrf):
        return _redirect("/purchase/stock", "That page expired. Open it again.")
    try:
        if not owns_godown(_scope(request, session), godown_id):
            raise BooksError("That godown is not assigned to you.")
        row = verify_stock(
            session,
            request.app.state.stock,
            request.app.state.settings,
            godown_id=godown_id,
            product_id=product_id.strip(),
            counted=counted,
            unit=unit,
            reason=reason,
            day=_day(on),
            actor=actor(request),
        )
    except (BooksError, ValueError) as exc:
        return _redirect("/purchase/stock", str(exc))
    return _redirect("/purchase/stock", f"{row.voucher_no} recorded.")


@router.get("/purchase/gst", response_class=HTMLResponse)
def gst(request: Request, session: Session = Depends(get_session)):
    _guard(request)
    bills = itc_rows(session)
    claim = [bill for bill in bills if not bill.reverse_charge]
    held = [bill for bill in bills if bill.reverse_charge]
    totals = {
        "taxable": sum(int(bill.taxable_paise) for bill in claim),
        "cgst": sum(int(bill.cgst_paise) for bill in claim),
        "sgst": sum(int(bill.sgst_paise) for bill in claim),
        "igst": sum(int(bill.igst_paise) for bill in claim),
        "rcm": sum(int(bill.cgst_paise + bill.sgst_paise + bill.igst_paise) for bill in held),
    }
    matches = session.scalars(select(Gstr2bRow).order_by(Gstr2bRow.id)).all()
    return render(request, "purchase/gst.html", bills=bills, totals=totals, matches=matches)


@router.post("/purchase/gst")
async def gst_import(request: Request, session: Session = Depends(get_session), upload: UploadFile | None = File(None)):
    _guard(request)
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect("/purchase/gst", "That page expired. Open it again.")
    if upload is None or not upload.filename:
        return _redirect("/purchase/gst", "Choose a JSON, CSV or Excel file.")
    raw = await upload.read()
    try:
        parsed = [_gstr_row(row) for row in parse_gstr2b(raw, upload.filename)]
        match_gstr2b(session, parsed)
    except (BooksError, ValueError, UnicodeError) as exc:
        return _redirect("/purchase/gst", f"Could not read that file. {exc}")
    return _redirect("/purchase/gst", "Return matched against posted bills.")


def _gstr_row(row: dict) -> dict:
    lowered = {str(key or "").strip().lower(): value for key, value in row.items()}
    return {
        "gstin": lowered.get("gstin") or lowered.get("ctin") or "",
        "invoice_no": lowered.get("invoice_no") or lowered.get("invoice") or lowered.get("inum") or "",
        "taxable": lowered.get("taxable") or lowered.get("txval") or "0",
        "tax": lowered.get("tax") if lowered.get("tax") not in (None, "") else "0",
    }


@router.get("/purchase/labels/{product_id}", response_class=HTMLResponse)
def label(request: Request, product_id: str, session: Session = Depends(get_session)):
    _guard(request)
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    sku = product.sku if product and product.sku else product_id
    name = product.name if product else product_id
    return render(request, "purchase/label.html", name=name, sku=sku, svg=code39_svg(sku))


def _can_edit_copy(request: Request) -> bool:
    return getattr(request.state, "role", "") in {"admin", "accountant"}


@router.get("/purchase/catalog/{product_id}", response_class=HTMLResponse)
def product_copy(request: Request, product_id: str, session: Session = Depends(get_session), tab: str = "specs"):
    _guard(request)
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    copy = load_copy(product)
    if not copy["specs"]:
        copy["specs"] = [{"key": key, "value": ""} for key in SPEC_SUGGESTIONS]
    if not copy["faqs"]:
        copy["faqs"] = [{"question": "", "answer": ""}]
    chosen = tab if tab in {"specs", "qa"} else "specs"
    return render(
        request,
        "purchase/product.html",
        product=product,
        copy=copy,
        tab=chosen,
        can_edit=_can_edit_copy(request),
        dry_run=request.app.state.settings.catalog_write_dry_run,
    )


@router.post("/purchase/catalog/{product_id}")
async def save_product_copy(request: Request, product_id: str, session: Session = Depends(get_session)):
    _guard(request)
    if not _can_edit_copy(request):
        return _redirect(f"/purchase/catalog/{product_id}", "Accounts can edit specifications and questions.")
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect(f"/purchase/catalog/{product_id}", "That page expired. Open it again.")
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    tab = str(form.get("tab") or "specs")
    if tab not in {"specs", "qa"}:
        tab = "specs"
    specs = rows_from_form(list(form.getlist("spec_key")), list(form.getlist("spec_value")), "key", "value")
    faqs = rows_from_form(list(form.getlist("faq_question")), list(form.getlist("faq_answer")), "question", "answer")
    description = " ".join(str(form.get("description") or "").split()).strip()
    if tab == "qa":
        previous = load_copy(product)
        description = previous["description"]
        specs = previous["specs"]
    else:
        previous = load_copy(product)
        faqs = previous["faqs"]
    description_html = build_description_html(description, specs, faqs)
    settings = request.app.state.settings
    sent = False
    if not settings.catalog_write_dry_run and not str(product.product_id).startswith("pending:"):
        try:
            publish_copy(request.app.state.stock, product, description_html)
            sent = True
        except (HyperzodError, ValueError) as exc:
            return _redirect(f"/purchase/catalog/{product_id}?tab={tab}", _public_error(str(exc)))
    product.description_html = description_html
    product.content_json = json.dumps({"description": description, "specs": specs, "faqs": faqs})
    from app.inventory.sync import audit

    audit(
        session,
        actor(request),
        "catalog.copy",
        "product",
        product.product_id,
        None,
        {"specs": len(specs), "faqs": len(faqs), "sent": sent},
        "Saved on this desk only." if not sent else "Sent to the store product page.",
    )
    note = "Saved here. The website and app were not changed." if not sent else "Specifications and questions are on the product page."
    return _redirect(f"/purchase/catalog/{product_id}?tab={tab}", note)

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
    sellable_units,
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
from app.howto.service import panel_state, providers_for
from app.inventory.hyperzod import HyperzodError, product_update_body
from app.inventory.products import refresh_catalog, refresh_categories
from app.inventory.specs import (
    SPEC_SUGGESTIONS,
    build_description_html,
    load_copy,
    load_images,
    publish_copy,
    publish_images,
    rows_from_form,
    store_images,
)
from app.inventory.math import format_qty, parse_paise, parse_bps
from app.models import (
    CatalogProduct,
    CategoryCache,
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
        "q": request.query_params.get("cm_stock_find") or request.query_params.get("q") or "",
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
    return cleaned or "The store could not be read."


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


def _can_edit_photos(request: Request) -> bool:
    return _can_edit_copy(request)


def _can_add_photos(request: Request) -> bool:
    if _can_edit_photos(request):
        return True
    return getattr(request.state, "role", "") == "warehouse" and bool(request.app.state.settings.warehouse_can_add_photos)


def _cities(session: Session) -> list[str]:
    cities = []
    for city in session.scalars(select(Warehouse.city).where(Warehouse.active == 1)):
        text = " ".join((city or "").split())
        if text and text not in cities:
            cities.append(text)
    return cities


def _category_labels(session: Session) -> list[dict]:
    rows = list(session.scalars(select(CategoryCache).order_by(CategoryCache.name)))
    by_id = {row.category_id: row for row in rows}
    labeled = []
    for row in rows:
        parent = by_id.get(row.parent_id or "")
        label = f"{parent.name} / {row.name}" if parent and parent.category_id != row.category_id else row.name
        labeled.append({"id": row.category_id, "name": row.name, "parent_id": row.parent_id or "", "label": label})
    return labeled


def _limits(product: CatalogProduct) -> tuple[int | None, int | None]:
    if not product.content_json:
        return None, None
    try:
        saved = json.loads(product.content_json)
    except json.JSONDecodeError:
        return None, None
    if not isinstance(saved, dict):
        return None, None
    return _as_int(saved.get("min_quantity")), _as_int(saved.get("max_quantity"))


def _as_int(value) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _rupee_input(paise: int | None) -> str:
    if paise is None:
        return ""
    text = f"{from_paise(paise):.2f}"
    return text[:-3] if text.endswith(".00") else text.rstrip("0").rstrip(".")


def _remember_description(request: Request, session: Session, product: CatalogProduct) -> None:
    if (product.description_html or "").strip():
        return
    stock = request.app.state.stock
    if not getattr(stock, "configured", lambda: False)():
        return
    try:
        current = stock.view_product(product.product_id)
    except Exception:
        return
    html_text = ""
    for item in (current or {}).get("language_translation") or []:
        if isinstance(item, dict) and item.get("key") == "description" and item.get("value"):
            html_text = str(item["value"])
            break
    if html_text:
        product.description_html = html_text
        session.commit()


def _money_field(text: str) -> int | None:
    raw = " ".join(str(text or "").split())
    if not raw:
        return None
    return parse_paise(raw)


def _detail_review(product: CatalogProduct, posted: dict) -> list[dict]:
    review = []
    pairs = (
        ("price_sell", "Selling price", product.price_sell_paise),
        ("price_buy", "Cost", product.price_buy_paise),
        ("price_compare", "MRP", product.price_compare_paise),
    )
    for key, label, old in pairs:
        new = _money_field(posted.get(key) or "")
        old_norm = None if old in (None, 0) and key == "price_compare" and not posted.get(key) else old
        if key == "price_compare" and not str(posted.get(key) or "").strip():
            new = None
        if new != old and not (new is None and old in (None, 0) and key == "price_compare"):
            review.append({"field": key, "label": label, "old": _rupee_input(old) or "—", "new": _rupee_input(new) or "—"})
    old_stock = product.stock_count
    new_stock = _as_int(posted.get("stock"))
    if new_stock is not None and new_stock != old_stock:
        review.append({"field": "stock", "label": "Stock", "old": "—" if old_stock is None else str(old_stock), "new": str(new_stock)})
    minimum, maximum = _limits(product)
    for key, label, old in (("min_qty", "Minimum qty", minimum), ("max_qty", "Maximum qty", maximum)):
        new = _as_int(posted.get(key))
        if new is not None and new != old:
            review.append({"field": key, "label": label, "old": "—" if old is None else str(old), "new": str(new)})
    return review


def _apply_details(request: Request, session: Session, product: CatalogProduct, posted: dict, review: list[dict]) -> None:
    before = {
        "name": product.name,
        "sku": product.sku,
        "unit": product.unit,
        "sell": product.price_sell_paise,
        "buy": product.price_buy_paise,
        "compare": product.price_compare_paise,
        "gst": product.gst_bps,
        "category": product.category_id,
        "visible": product.store_visible,
    }
    name = " ".join(posted.get("name", "").split()).strip() or product.name
    sku = posted.get("sku", "").strip().upper() or product.sku
    unit = posted.get("unit", "").strip() or product.unit or "Pcs"
    sell = _money_field(posted.get("price_sell") or "")
    buy = _money_field(posted.get("price_buy") or "")
    compare = _money_field(posted.get("price_compare") or "") if str(posted.get("price_compare") or "").strip() else None
    gst = parse_bps(posted.get("gst") or "0") if str(posted.get("gst") or "").strip() else product.gst_bps
    category = posted.get("subcategory_id") or posted.get("category_id") or product.category_id
    status = posted.get("status") != "hidden"
    product.name = name[:200]
    product.sku = sku[:64]
    product.unit = unit[:24]
    if sell is not None:
        product.price_sell_paise = sell
    if buy is not None:
        product.price_buy_paise = buy
    product.price_compare_paise = compare
    if gst is not None:
        product.gst_bps = gst
    if category:
        product.category_id = category
    product.store_visible = 1 if status else 0
    blob = {}
    if product.content_json:
        try:
            loaded = json.loads(product.content_json)
            if isinstance(loaded, dict):
                blob = loaded
        except json.JSONDecodeError:
            blob = {}
    minimum = _as_int(posted.get("min_qty"))
    maximum = _as_int(posted.get("max_qty"))
    if minimum is not None:
        blob["min_quantity"] = minimum
    if maximum is not None:
        blob["max_quantity"] = maximum
    product.content_json = json.dumps(blob)
    changes: dict = {}
    if product.name != before["name"]:
        changes["name"] = product.name
    if product.sku != before["sku"]:
        changes["sku"] = product.sku
    if product.unit != before["unit"]:
        changes["unit"] = product.unit
    if product.category_id != before["category"]:
        changes["category_ids"] = [product.category_id] if product.category_id else []
    if sell is not None and sell != before["sell"]:
        changes["price_sell"] = float(from_paise(sell))
    if buy is not None and buy != before["buy"]:
        changes["price_buy"] = float(from_paise(buy))
    if compare != before["compare"]:
        changes["price_sell_compare"] = None if compare is None else float(from_paise(compare))
    if product.gst_bps != before["gst"] and product.gst_bps is not None:
        changes["tax"] = product.gst_bps / 100
    if product.store_visible != before["visible"]:
        changes["status"] = bool(product.store_visible)
    if any(row["field"] == "stock" for row in review) and not request.app.state.settings.stock_sync_dry_run:
        new_stock = _as_int(posted.get("stock"))
        if new_stock is not None:
            changes["stock"] = new_stock
            product.stock_count = new_stock
    if any(row["field"] == "min_qty" for row in review) and minimum is not None:
        changes["min_quantity"] = minimum
    if any(row["field"] == "max_qty" for row in review) and maximum is not None:
        changes["max_quantity"] = maximum
    settings = request.app.state.settings
    if not changes or settings.catalog_write_dry_run or str(product.product_id).startswith("pending:"):
        return
    current = request.app.state.stock.view_product(product.product_id)
    body = product_update_body(current, changes=changes)
    request.app.state.stock.update_product(body)


def _product_page(request: Request, session: Session, product: CatalogProduct, tab: str, review=None, posted=None):
    copy = load_copy(product)
    if not copy["specs"]:
        copy["specs"] = [{"key": key, "value": ""} for key in SPEC_SUGGESTIONS]
    if not copy["faqs"]:
        copy["faqs"] = [{"question": "", "answer": ""}]
    cities = _cities(session)
    minimum, maximum = _limits(product)
    settings = request.app.state.settings
    is_admin = getattr(request.state, "role", "") == "admin"
    chosen = tab if tab in {"details", "specs", "qa", "photos"} else "details"
    howto = None
    if settings.howto_enabled and is_admin and tab == "howto":
        chosen = "howto"
        howto = panel_state(
            settings,
            product,
            providers_for(request.app),
            editing=request.query_params.get("edit") == "1",
        )
    return render(
        request,
        "purchase/product.html",
        product=product,
        copy=copy,
        tab=chosen,
        can_edit=_can_edit_copy(request),
        can_photos=_can_edit_photos(request),
        can_add_photos=_can_add_photos(request),
        is_admin=is_admin,
        howto_enabled=settings.howto_enabled and is_admin,
        howto=howto,
        images=load_images(product),
        dry_run=request.app.state.settings.catalog_write_dry_run,
        stock_dry_run=request.app.state.settings.stock_sync_dry_run,
        categories=_category_labels(session),
        cities=cities,
        city_stock=[(city, sellable_units(session, product.product_id, city)) for city in cities],
        sell=_rupee_input(product.price_sell_paise),
        cost=_rupee_input(product.price_buy_paise),
        compare=_rupee_input(product.price_compare_paise),
        gst="" if product.gst_bps is None else _rupee_input(product.gst_bps),
        min_qty="" if minimum is None else minimum,
        max_qty="" if maximum is None else maximum,
        review=review or [],
        posted=posted or {},
    )


@router.get("/purchase/catalog/{product_id}", response_class=HTMLResponse)
def product_copy(request: Request, product_id: str, session: Session = Depends(get_session), tab: str = "details"):
    _guard(request)
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    _remember_description(request, session, product)
    return _product_page(request, session, product, tab)


@router.post("/purchase/catalog/{product_id}/details")
async def save_product_details(request: Request, product_id: str, session: Session = Depends(get_session)):
    _guard(request)
    if not _can_edit_copy(request):
        return _redirect(f"/purchase/catalog/{product_id}", "Accounts can edit the product.")
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect(f"/purchase/catalog/{product_id}", "That page expired. Open it again.")
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    posted = {key: str(form.get(key) or "") for key in (
        "name", "sku", "unit", "price_sell", "price_buy", "price_compare", "gst",
        "category_id", "subcategory_id", "stock", "min_qty", "max_qty", "status",
    )}
    try:
        review = _detail_review(product, posted)
    except (ValueError, ArithmeticError):
        return _redirect(f"/purchase/catalog/{product_id}?tab=details", "Check the prices, tax, and quantities.")
    if review and str(form.get("confirm") or "") != "1":
        return _product_page(request, session, product, "details", review=review, posted=posted)
    _apply_details(request, session, product, posted, review)
    session.commit()
    note = "Saved."
    if request.app.state.settings.catalog_write_dry_run:
        note = "Saved here. The website and app were not changed."
    if any(row["field"] == "stock" for row in review) and request.app.state.settings.stock_sync_dry_run:
        note = "Saved. Stock was not sent. Stock sync is still in preview."
    return _redirect(f"/purchase/catalog/{product_id}?tab=details", note)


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


@router.post("/purchase/catalog/{product_id}/photos")
async def save_photos(request: Request, product_id: str, session: Session = Depends(get_session)):
    _guard(request)
    if not _can_add_photos(request):
        return _redirect(f"/purchase/catalog/{product_id}?tab=photos", "You cannot change photos.")
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect(f"/purchase/catalog/{product_id}?tab=photos", "That page expired. Open it again.")
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    existing = {item["file_url"]: item for item in load_images(product)}
    try:
        manifest = json.loads(str(form.get("manifest") or "[]"))
    except json.JSONDecodeError:
        return _redirect(f"/purchase/catalog/{product_id}?tab=photos", "The photo list could not be read.")
    if not isinstance(manifest, list):
        manifest = []
    uploads = [item for item in form.getlist("photo") if getattr(item, "filename", "")]
    if not _can_edit_photos(request):
        kept = [item.get("file_url") for item in manifest if isinstance(item, dict) and item.get("file_url")]
        cover = next((item["file_url"] for item in existing.values() if item.get("is_cover")), "")
        if kept != list(existing) or (str(form.get("primary") or "") not in {"", cover}):
            return _redirect(f"/purchase/catalog/{product_id}?tab=photos", "Warehouse staff can add photos, not rearrange them.")
    settings = request.app.state.settings
    live = not settings.catalog_write_dry_run and not str(product.product_id).startswith("pending:")
    built = []
    new_index = 0
    for item in manifest:
        if not isinstance(item, dict):
            continue
        if item.get("file_url"):
            prior = existing.get(str(item["file_url"]))
            if prior:
                built.append(dict(prior))
            continue
        if item.get("new") is None:
            continue
        if new_index >= len(uploads):
            continue
        upload = uploads[new_index]
        new_index += 1
        content = await upload.read()
        if not content:
            continue
        if live:
            stored = request.app.state.stock.upload_image(content, upload.filename or "photo.jpg", upload.content_type or "image/jpeg")
        else:
            stored = _keep_local_photo(settings, content)
        built.append({"file_url": stored["file_url"], "thumb_url": stored["thumb_url"], "is_cover": False})
    primary = str(form.get("primary") or "")
    if primary:
        for item in built:
            item["is_cover"] = item["file_url"] == primary
    if built and not any(item["is_cover"] for item in built):
        built[0]["is_cover"] = True
    sent = False
    if live and built:
        try:
            publish_images(request.app.state.stock, product, built)
            sent = True
        except (HyperzodError, ValueError) as exc:
            return _redirect(f"/purchase/catalog/{product_id}?tab=photos", _public_error(str(exc)))
    store_images(product, built)
    from app.inventory.sync import audit

    audit(session, actor(request), "catalog.photos", "product", product.product_id, None, {"count": len(built), "sent": sent}, "Photos saved.")
    note = "Photos saved here. The website and app were not changed." if not sent else "Photos are on the product page."
    return _redirect(f"/purchase/catalog/{product_id}?tab=photos", note)


@router.post("/purchase/catalog/{product_id}/hide")
async def hide_product(request: Request, product_id: str, session: Session = Depends(get_session)):
    _guard(request)
    if getattr(request.state, "role", "") != "admin":
        return _redirect(f"/purchase/catalog/{product_id}", "Only an admin can hide a product.")
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect(f"/purchase/catalog/{product_id}", "That page expired. Open it again.")
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    show = str(form.get("visible") or "") == "1"
    settings = request.app.state.settings
    sent = False
    if not settings.catalog_write_dry_run and not str(product.product_id).startswith("pending:"):
        try:
            request.app.state.stock.set_product_status(product.product_id, show)
            sent = True
        except (HyperzodError, ValueError) as exc:
            return _redirect(f"/purchase/catalog/{product_id}", _public_error(str(exc)))
    if sent or settings.catalog_write_dry_run:
        if sent:
            product.store_visible = 1 if show else 0
    from app.inventory.sync import audit

    audit(
        session,
        actor(request),
        "catalog.show" if show else "catalog.hide",
        "product",
        product.product_id,
        None,
        {"sent": sent, "visible": show},
        "Visibility change.",
    )
    if not sent:
        return _redirect(f"/purchase/catalog/{product_id}", "Not sent. Catalog writes are still in preview.")
    return _redirect(f"/purchase/catalog/{product_id}", "The product is back on the store." if show else "Hidden from the website and app.")


@router.post("/purchase/catalog/{product_id}/delete")
async def delete_product(request: Request, product_id: str, session: Session = Depends(get_session)):
    _guard(request)
    if getattr(request.state, "role", "") != "admin":
        return _redirect(f"/purchase/catalog/{product_id}", "Only an admin can delete a product.")
    form = await request.form()
    if not csrf_ok(request, str(form.get("csrf") or "")):
        return _redirect(f"/purchase/catalog/{product_id}", "That page expired. Open it again.")
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if product is None:
        return _redirect("/purchase/stock", "That product is not in the saved catalog.")
    typed = str(form.get("confirm") or "").strip()
    expected = product.sku or product.name
    if typed != expected:
        return _redirect(f"/purchase/catalog/{product_id}", f"Type {expected} to confirm.")
    settings = request.app.state.settings
    sent = False
    if not settings.catalog_write_dry_run and not str(product.product_id).startswith("pending:"):
        try:
            request.app.state.stock.delete_product(product.product_id)
            sent = True
        except (HyperzodError, ValueError) as exc:
            return _redirect(f"/purchase/catalog/{product_id}", _public_error(str(exc)))
    from app.inventory.sync import audit

    audit(session, actor(request), "catalog.delete", "product", product.product_id, {"name": product.name, "sku": product.sku}, {"sent": sent}, "Delete requested.")
    if not sent:
        return _redirect(f"/purchase/catalog/{product_id}", "Not sent. Catalog writes are still in preview.")
    product.active = 0
    return _redirect("/purchase/stock", f"{product.name} was deleted from the store.")


def _keep_local_photo(settings, content: bytes) -> dict:
    from uuid import uuid4

    from app.inventory.billing import upload_root

    token = uuid4().hex
    folder = upload_root(settings) / "catalog"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{token}.jpg").write_bytes(content)
    url = f"/media/c/{token}"
    return {"file_url": url, "thumb_url": url}


@router.get("/media/c/{token}")
def catalog_photo(token: str, request: Request):
    from app.inventory.billing import upload_root

    if not token.isalnum():
        return Response(status_code=404)
    path = (upload_root(request.app.state.settings) / "catalog" / f"{token}.jpg").resolve()
    root = (upload_root(request.app.state.settings) / "catalog").resolve()
    if path.parent != root or not path.is_file():
        return Response(status_code=404)
    return Response(path.read_bytes(), media_type="image/jpeg")

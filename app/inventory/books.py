"""Purchase orders, receipts, returns, payments, godowns and stock books.

Stock reaches the store only through record_stock, which re-reads, writes an
absolute total, and verifies. A goods receipt and its bill never both add the
same quantity. STOCK_SYNC_DRY_RUN still defaults to on.
"""

from __future__ import annotations

import csv
import io
import json
import re
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.dates import today_ist, utcnow
from app.inventory.hyperzod import HyperzodError, HyperzodStock
from app.inventory.math import gstin_ok, parse_bps, parse_paise, parse_qty_milli, stock_target, units_for_stock
from app.inventory.sync import audit
from app.models import (
    CatalogProduct,
    DebitNote,
    DebitNoteLine,
    Godown,
    GoodsReceipt,
    GoodsReceiptLine,
    Gstr2bRow,
    ItemUnit,
    MoneyAccount,
    PaymentAllocation,
    PurchaseBill,
    PurchaseLine,
    PurchaseOrder,
    PurchaseOrderLine,
    StockAdjustment,
    StockLayer,
    StockMovement,
    StockTransfer,
    Supplier,
    SupplierPayment,
    VoucherSeries,
    Warehouse,
)

# StockLayer is defined below if import fails - I'll add the model. Wait I forgot StockLayer in models.
# I'll add it via a second edit. For now reference it - I need to add the class.


class BooksError(Exception):
    pass


BASE_UNITS = {
    "kg": 1000,
    "piece": 1000,
    "sqft": 1000,
}
# to_base is milli-units of the base unit per 1 of this unit.
STANDARD_FACTORS = {
    "kg": 1000,
    "piece": 1000,
    "pcs": 1000,
    "box": 1000,
    "sqft": 1000,
    "sq ft": 1000,
    "bag": 50_000,  # 50 kg when the base is kg; tests set the factor explicitly
    "ton": 1_000_000,  # 1000 kg
}


def financial_year(day: date) -> str:
    start = day.year if day.month >= 4 else day.year - 1
    return f"{start}-{str(start + 1)[-2:]}"


def next_voucher(session: Session, series: str, day: date) -> str:
    year = financial_year(day)
    row = session.scalar(
        select(VoucherSeries).where(VoucherSeries.series == series, VoucherSeries.financial_year == year)
    )
    if row is None:
        row = VoucherSeries(series=series, financial_year=year, last_number=0)
        session.add(row)
        session.flush()
    row.last_number += 1
    return f"{series}/{year}/{row.last_number:04d}"


def ensure_godowns(session: Session) -> None:
    warehouses = session.scalars(select(Warehouse).where(Warehouse.active == 1)).all()
    for warehouse in warehouses:
        existing = session.scalar(select(Godown).where(Godown.warehouse_id == warehouse.id))
        if existing:
            continue
        session.add(
            Godown(
                warehouse_id=warehouse.id,
                name="Main store",
                code="MAIN",
                city=warehouse.city,
                sellable=1,
            )
        )
        session.add(
            Godown(
                warehouse_id=warehouse.id,
                name="Overflow",
                code="HOLD",
                city=warehouse.city,
                sellable=0,
            )
        )
    if session.scalar(select(func.count()).select_from(MoneyAccount)) == 0:
        session.add(MoneyAccount(name="Cash", kind="cash"))
        session.add(MoneyAccount(name="Bank", kind="bank"))
    session.flush()


def default_godown(session: Session, warehouse_id: int, sellable: bool = True) -> Godown:
    ensure_godowns(session)
    row = session.scalar(
        select(Godown).where(
            Godown.warehouse_id == warehouse_id,
            Godown.sellable == (1 if sellable else 0),
            Godown.active == 1,
        )
    )
    if row is None:
        raise BooksError("Add a godown for this city first.")
    return row


def to_base_milli(session: Session, product_id: str, qty_text: str, unit: str) -> int:
    milli = parse_qty_milli(qty_text)
    key = (unit or "piece").strip().lower()
    factor = session.scalar(
        select(ItemUnit.to_base).where(ItemUnit.product_id == product_id, ItemUnit.unit == key)
    )
    if factor is None:
        factor = STANDARD_FACTORS.get(key, 1000)
    # factor is base milli per 1 unit. qty milli is qty * 1000.
    return (milli * int(factor)) // 1000


def line_money(qty_milli: int, rate_paise: int, gst_bps: int) -> tuple[int, int]:
    taxable = (qty_milli * rate_paise + 500) // 1000
    tax = (taxable * gst_bps + 5000) // 10000
    return taxable, tax


def book_qty(session: Session, product_id: str, godown_id: int | None = None) -> int:
    statement = select(func.coalesce(func.sum(StockMovement.book_units), 0)).where(
        StockMovement.product_id == product_id,
        StockMovement.status.in_(("dry_run", "verified", "booked", "skipped")),
    )
    if godown_id:
        statement = statement.where(StockMovement.godown_id == godown_id)
    return int(session.scalar(statement) or 0)


def sellable_units(session: Session, product_id: str, city: str | None = None) -> int:
    godowns = session.scalars(select(Godown).where(Godown.sellable == 1, Godown.active == 1)).all()
    if city:
        godowns = [row for row in godowns if row.city.lower() == city.lower()]
    return sum(book_qty(session, product_id, row.id) for row in godowns)


def _movement(
    session: Session,
    *,
    key: str,
    product_id: str,
    sku: str,
    name: str,
    godown: Godown,
    units: int,
    rate_paise: int,
    kind: str,
    actor: str,
    voucher_no: str,
) -> StockMovement:
    existing = session.scalar(select(StockMovement).where(StockMovement.idempotency_key == key))
    if existing:
        return existing
    row = StockMovement(
        product_id=product_id,
        sku=sku,
        product_name=name,
        warehouse_id=godown.warehouse_id,
        city=godown.city,
        godown_id=godown.id,
        kind=kind,
        qty_milli=units * 1000,
        requested_units=units,
        book_units=units,
        rate_paise=rate_paise,
        sellable=godown.sellable,
        status="pending",
        idempotency_key=key,
        actor=actor,
        detail=voucher_no,
    )
    session.add(row)
    session.flush()
    return row


def record_stock(
    session: Session,
    client: HyperzodStock,
    settings: Settings,
    *,
    product_id: str,
    sku: str,
    name: str,
    godown: Godown,
    units: int,
    rate_paise: int,
    kind: str,
    key: str,
    actor: str,
    voucher_no: str,
) -> StockMovement:
    """units is signed. Sellable godowns also sync. The same key never posts twice."""
    row = _movement(
        session,
        key=key,
        product_id=product_id,
        sku=sku,
        name=name,
        godown=godown,
        units=units,
        rate_paise=rate_paise,
        kind=kind,
        actor=actor,
        voucher_no=voucher_no,
    )
    if row.status in {"verified", "dry_run", "booked", "skipped"}:
        return row
    if not godown.sellable or units == 0:
        row.status = "booked"
        row.detail = f"{voucher_no}. Held in {godown.name}. Live stock was not changed."
        _layer(session, product_id, godown.id, units, rate_paise, settings.stock_valuation)
        audit(session, actor, "stock.book", "product", product_id, None, {"units": units, "godown": godown.code}, row.detail)
        session.flush()
        return row
    if settings.stock_sync_dry_run or not client.configured():
        current = None
        if client.configured():
            try:
                current = client.read_stock(product_id)
            except HyperzodError:
                current = None
        intended = None if current is None else stock_target(current, units).total
        row.status = "dry_run"
        row.stock_before = current
        row.stock_intended = intended
        row.stock_after = intended
        row.applied_units = 0 if current is None else units
        row.detail = f"{voucher_no}. Dry run. Live stock was not changed."
        _layer(session, product_id, godown.id, units, rate_paise, settings.stock_valuation)
        audit(session, actor, "stock.dry_run", "product", product_id, {"stock": current}, {"intended": intended}, row.detail)
        session.flush()
        return row
    try:
        current = client.read_stock(product_id)
    except HyperzodError as exc:
        row.status = "failed"
        row.detail = str(exc)
        session.flush()
        return row
    if current is None:
        row.status = "failed"
        row.detail = "The store did not return a stock count. Refused to overwrite stock."
        session.flush()
        return row
    target = stock_target(current, units)
    row.stock_before = current
    row.stock_intended = target.total
    row.status = "writing"
    session.commit()
    try:
        result = client.update_counts([(product_id, target.total)])
    except HyperzodError as exc:
        row.status = "failed"
        row.detail = str(exc)
        session.flush()
        return row
    if product_id not in result.applied:
        row.status = "failed"
        row.detail = result.error or "The store rejected the stock update."
        session.flush()
        return row
    try:
        read_back = client.read_stock(product_id)
    except HyperzodError as exc:
        row.status = "unverified"
        row.detail = f"Write accepted. Verify failed: {exc}"
        session.flush()
        return row
    row.stock_after = read_back
    row.applied_units = target.total - current
    row.status = "verified" if read_back == target.total else "mismatch"
    row.detail = f"{voucher_no}. Wrote {target.total}, read back {read_back}."
    if row.status == "verified":
        _layer(session, product_id, godown.id, units, rate_paise, settings.stock_valuation)
    audit(session, actor, "stock.verify", "product", product_id, {"before": current}, {"after": read_back}, row.detail)
    session.flush()
    return row


def _layer(session: Session, product_id: str, godown_id: int, units: int, rate_paise: int, method: str) -> None:
    if units > 0:
        session.add(
            StockLayer(
                product_id=product_id,
                godown_id=godown_id,
                qty_left=units,
                rate_paise=rate_paise,
            )
        )
        session.flush()
        return
    need = -units
    layers = session.scalars(
        select(StockLayer)
        .where(StockLayer.product_id == product_id, StockLayer.godown_id == godown_id, StockLayer.qty_left > 0)
        .order_by(StockLayer.id)
    ).all()
    if method == "average" and layers:
        total_qty = sum(row.qty_left for row in layers)
        total_value = sum(row.qty_left * row.rate_paise for row in layers)
        avg = total_value // total_qty if total_qty else 0
        for row in layers:
            take = min(row.qty_left, need)
            row.qty_left -= take
            need -= take
            if need == 0:
                break
        left = [row for row in layers if row.qty_left > 0]
        if left:
            qty = sum(row.qty_left for row in left)
            for row in left[1:]:
                row.qty_left = 0
            left[0].qty_left = qty
            left[0].rate_paise = avg
        return
    for row in layers:
        take = min(row.qty_left, need)
        row.qty_left -= take
        need -= take
        if need == 0:
            break


def stock_value(session: Session, product_id: str, method: str | None = None) -> dict:
    layers = session.scalars(
        select(StockLayer).where(StockLayer.product_id == product_id, StockLayer.qty_left > 0).order_by(StockLayer.id)
    ).all()
    qty = sum(row.qty_left for row in layers)
    if not qty:
        return {"qty": 0, "value_paise": 0, "rate_paise": 0, "method": method or "average"}
    if (method or "average") == "fifo":
        value = sum(row.qty_left * row.rate_paise for row in layers)
        rate = value // qty
        return {"qty": qty, "value_paise": value, "rate_paise": rate, "method": "fifo"}
    value = sum(row.qty_left * row.rate_paise for row in layers)
    rate = value // qty
    return {"qty": qty, "value_paise": rate * qty, "rate_paise": rate, "method": "average"}


def save_order(session: Session, supplier_id: int, warehouse_id: int, order_date: date, lines: list[dict], actor: str, notes: str = "") -> PurchaseOrder:
    if not lines:
        raise BooksError("Add at least one item to the order.")
    order = PurchaseOrder(
        voucher_no=next_voucher(session, "PO", order_date),
        supplier_id=supplier_id,
        warehouse_id=warehouse_id,
        godown_id=default_godown(session, warehouse_id).id,
        order_date=order_date,
        status="open",
        notes=notes,
        created_by=actor,
    )
    session.add(order)
    session.flush()
    taxable = tax = 0
    for index, line in enumerate(lines):
        qty = to_base_milli(session, line.get("product_id") or "", line["qty"], line.get("unit") or "piece")
        rate = parse_paise(line.get("rate") or "0")
        gst = parse_bps(line.get("gst") or "18")
        row_taxable, row_tax = line_money(qty, rate, gst)
        taxable += row_taxable
        tax += row_tax
        session.add(
            PurchaseOrderLine(
                order_id=order.id,
                position=index,
                product_id=line.get("product_id") or "",
                sku=line.get("sku") or "",
                description=line["description"],
                hsn=line.get("hsn") or "",
                unit=(line.get("unit") or "piece").lower(),
                qty_milli=qty,
                rate_paise=rate,
                gst_bps=gst,
            )
        )
    order.taxable_paise = taxable
    order.tax_paise = tax
    order.grand_paise = taxable + tax
    session.flush()
    audit(session, actor, "po.save", "po", order.id, None, {"voucher": order.voucher_no, "grand": order.grand_paise})
    return order


def save_grn(
    session: Session,
    client: HyperzodStock,
    settings: Settings,
    *,
    order_id: int,
    godown_id: int,
    receipt_date: date,
    receipts: list[dict],
    actor: str,
) -> GoodsReceipt:
    order = session.get(PurchaseOrder, order_id)
    if order is None or order.status == "closed":
        raise BooksError("That purchase order is not open.")
    godown = session.get(Godown, godown_id)
    if godown is None:
        raise BooksError("Choose a godown.")
    grn = GoodsReceipt(
        voucher_no=next_voucher(session, "GRN", receipt_date),
        order_id=order.id,
        supplier_id=order.supplier_id,
        warehouse_id=order.warehouse_id,
        godown_id=godown.id,
        receipt_date=receipt_date,
        status="posted",
        created_by=actor,
    )
    session.add(grn)
    session.flush()
    any_line = False
    for item in receipts:
        line = session.get(PurchaseOrderLine, int(item["line_id"]))
        if line is None or line.order_id != order.id:
            raise BooksError("That line is not on this order.")
        linked = str(item.get("product_id") or "").strip()
        if linked and not line.product_id:
            line.product_id = linked
            if item.get("sku"):
                line.sku = str(item.get("sku"))[:64]
        qty = parse_qty_milli(item["qty"])
        open_qty = line.qty_milli - line.received_milli
        if qty <= 0 or qty > open_qty:
            raise BooksError(f"{line.description}: receive between 0 and the quantity still open.")
        line.received_milli += qty
        any_line = True
        session.add(
            GoodsReceiptLine(
                receipt_id=grn.id,
                order_line_id=line.id,
                product_id=line.product_id,
                sku=line.sku,
                description=line.description,
                hsn=line.hsn,
                unit=line.unit,
                qty_milli=qty,
                rate_paise=line.rate_paise,
                gst_bps=line.gst_bps,
            )
        )
        if settings.stock_post_on == "grn" and line.product_id:
            movement = record_stock(
                session,
                client,
                settings,
                product_id=line.product_id,
                sku=line.sku,
                name=line.description,
                godown=godown,
                units=units_for_stock(qty),
                rate_paise=line.rate_paise,
                kind="grn",
                key=f"grn:{grn.id}:{line.id}",
                actor=actor,
                voucher_no=grn.voucher_no,
            )
            grn.stock_effect = movement.status
        else:
            grn.stock_effect = "deferred"
    if not any_line:
        raise BooksError("Enter a received quantity.")
    lines = session.scalars(select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == order.id)).all()
    order.status = "closed" if all(row.received_milli >= row.qty_milli for row in lines) else "partial"
    session.flush()
    audit(session, actor, "grn.post", "grn", grn.id, None, {"voucher": grn.voucher_no, "stock": grn.stock_effect})
    return grn


def bill_from_grn(session: Session, grn_id: int, actor: str) -> PurchaseBill:
    grn = session.get(GoodsReceipt, grn_id)
    if grn is None:
        raise BooksError("Goods receipt not found.")
    supplier = session.get(Supplier, grn.supplier_id)
    warehouse = session.get(Warehouse, grn.warehouse_id)
    lines = session.scalars(select(GoodsReceiptLine).where(GoodsReceiptLine.receipt_id == grn.id)).all()
    taxable = tax = 0
    prepared = []
    for line in lines:
        row_taxable, row_tax = line_money(line.qty_milli, line.rate_paise, line.gst_bps)
        taxable += row_taxable
        tax += row_tax
        prepared.append((line, row_taxable, row_tax))
    number = next_voucher(session, "BILL", grn.receipt_date)
    bill = PurchaseBill(
        supplier_id=supplier.id,
        warehouse_id=warehouse.id,
        bill_no=number,
        bill_no_key=number.lower(),
        bill_date=grn.receipt_date,
        supplier_name=supplier.name,
        supplier_gstin=supplier.gstin,
        supplier_state_code=supplier.state_code,
        buyer_name=warehouse.name,
        buyer_state_code=warehouse.state_code,
        taxable_paise=taxable,
        cgst_paise=tax // 2 if supplier.state_code == warehouse.state_code else 0,
        sgst_paise=tax - tax // 2 if supplier.state_code == warehouse.state_code else 0,
        igst_paise=0 if supplier.state_code == warehouse.state_code else tax,
        grand_paise=taxable + tax,
        status="draft",
        po_id=grn.order_id,
        grn_id=grn.id,
        godown_id=grn.godown_id,
        credit_days=supplier.credit_days or 0,
        due_date=grn.receipt_date + timedelta(days=supplier.credit_days or 0),
        stock_held_by="grn" if grn.stock_effect in {"verified", "dry_run", "booked"} else "",
        voucher_no=number,
        created_by=actor,
    )
    session.add(bill)
    session.flush()
    for position, (line, row_taxable, row_tax) in enumerate(prepared):
        session.add(
            PurchaseLine(
                bill_id=bill.id,
                position=position,
                description=line.description,
                hsn=line.hsn,
                product_id=line.product_id,
                sku=line.sku,
                product_name=line.description,
                stock_item=1 if line.product_id else 0,
                unit=line.unit,
                qty_milli=line.qty_milli,
                rate_paise=line.rate_paise,
                gst_bps=line.gst_bps,
                taxable_paise=row_taxable,
                cgst_paise=row_tax // 2,
                sgst_paise=row_tax - row_tax // 2,
            )
        )
    session.flush()
    audit(session, actor, "bill.from_grn", "bill", bill.id, {"grn": grn.voucher_no}, {"voucher": number})
    return bill


def save_debit_note(
    session: Session,
    client: HyperzodStock,
    settings: Settings,
    *,
    supplier_id: int,
    warehouse_id: int,
    godown_id: int,
    note_date: date,
    reason: str,
    lines: list[dict],
    actor: str,
    bill_id: int | None = None,
) -> DebitNote:
    if not reason.strip():
        raise BooksError("A debit note needs a reason.")
    godown = session.get(Godown, godown_id)
    if godown is None:
        raise BooksError("Choose a godown.")
    note = DebitNote(
        voucher_no=next_voucher(session, "DN", note_date),
        supplier_id=supplier_id,
        bill_id=bill_id,
        warehouse_id=warehouse_id,
        godown_id=godown.id,
        note_date=note_date,
        status="posted",
        reason=reason.strip(),
        created_by=actor,
    )
    session.add(note)
    session.flush()
    taxable = tax = 0
    for index, line in enumerate(lines):
        qty = to_base_milli(session, line.get("product_id") or "", line["qty"], line.get("unit") or "piece")
        rate = parse_paise(line.get("rate") or "0")
        gst = parse_bps(line.get("gst") or "18")
        row_taxable, row_tax = line_money(qty, rate, gst)
        taxable += row_taxable
        tax += row_tax
        session.add(
            DebitNoteLine(
                note_id=note.id,
                product_id=line.get("product_id") or "",
                sku=line.get("sku") or "",
                description=line["description"],
                hsn=line.get("hsn") or "",
                unit=(line.get("unit") or "piece").lower(),
                qty_milli=qty,
                rate_paise=rate,
                gst_bps=gst,
                taxable_paise=row_taxable,
                tax_paise=row_tax,
            )
        )
        if line.get("product_id"):
            movement = record_stock(
                session,
                client,
                settings,
                product_id=line["product_id"],
                sku=line.get("sku") or "",
                name=line["description"],
                godown=godown,
                units=-units_for_stock(qty),
                rate_paise=rate,
                kind="return",
                key=f"dn:{note.id}:{index}:{line['product_id']}",
                actor=actor,
                voucher_no=note.voucher_no,
            )
            note.sync_status = movement.status
            note.sync_detail = movement.detail
    note.taxable_paise = taxable
    note.tax_paise = tax
    note.grand_paise = taxable + tax
    session.flush()
    audit(session, actor, "debit.post", "debit", note.id, None, {"grand": note.grand_paise})
    return note


def save_payment(
    session: Session,
    *,
    supplier_id: int,
    account_id: int,
    pay_date: date,
    mode: str,
    amount: str,
    reference: str,
    allocations: list[dict],
    actor: str,
) -> SupplierPayment:
    if mode not in {"cash", "bank", "upi", "cheque"}:
        raise BooksError("Choose cash, bank, UPI or cheque.")
    paise = parse_paise(amount)
    if paise <= 0:
        raise BooksError("Enter the amount paid.")
    allocated = 0
    cleaned = []
    for row in allocations:
        part = parse_paise(row.get("amount") or "0")
        if part <= 0:
            continue
        bill = session.get(PurchaseBill, int(row["bill_id"]))
        if bill is None or bill.supplier_id != supplier_id or bill.status != "posted":
            raise BooksError("Allocate only posted bills for this supplier.")
        due = bill_outstanding(session, bill)
        if part > due:
            raise BooksError(f"{bill.bill_no} only has {due} paise open.")
        allocated += part
        cleaned.append((bill.id, part))
    if allocated > paise:
        raise BooksError("Allocations are larger than the payment.")
    payment = SupplierPayment(
        voucher_no=next_voucher(session, "PAY", pay_date),
        supplier_id=supplier_id,
        account_id=account_id,
        pay_date=pay_date,
        mode=mode,
        reference=reference.strip(),
        amount_paise=paise,
        allocated_paise=allocated,
        created_by=actor,
    )
    session.add(payment)
    session.flush()
    for bill_id, part in cleaned:
        session.add(PaymentAllocation(payment_id=payment.id, bill_id=bill_id, amount_paise=part))
    audit(session, actor, "payment.save", "payment", payment.id, None, {"amount": paise, "allocated": allocated, "mode": mode})
    return payment


def bill_outstanding(session: Session, bill: PurchaseBill) -> int:
    paid = int(
        session.scalar(
            select(func.coalesce(func.sum(PaymentAllocation.amount_paise), 0)).where(PaymentAllocation.bill_id == bill.id)
        )
        or 0
    )
    notes = int(
        session.scalar(
            select(func.coalesce(func.sum(DebitNote.grand_paise), 0)).where(
                DebitNote.bill_id == bill.id, DebitNote.status == "posted"
            )
        )
        or 0
    )
    return max(int(bill.grand_paise) - paid - notes, 0)


def supplier_balance(session: Session, supplier_id: int) -> int:
    supplier = session.get(Supplier, supplier_id)
    opening = int(supplier.opening_paise or 0) if supplier else 0
    bills = int(
        session.scalar(
            select(func.coalesce(func.sum(PurchaseBill.grand_paise), 0)).where(
                PurchaseBill.supplier_id == supplier_id, PurchaseBill.status == "posted"
            )
        )
        or 0
    )
    notes = int(
        session.scalar(
            select(func.coalesce(func.sum(DebitNote.grand_paise), 0)).where(
                DebitNote.supplier_id == supplier_id, DebitNote.status == "posted"
            )
        )
        or 0
    )
    paid = int(
        session.scalar(
            select(func.coalesce(func.sum(SupplierPayment.amount_paise), 0)).where(SupplierPayment.supplier_id == supplier_id)
        )
        or 0
    )
    return opening + bills - notes - paid


def ageing(session: Session, as_of: date | None = None) -> list[dict]:
    as_of = as_of or today_ist()
    rows = []
    suppliers = session.scalars(select(Supplier).where(Supplier.active == 1).order_by(Supplier.name)).all()
    for supplier in suppliers:
        buckets = {"current": 0, "d30": 0, "d60": 0, "d90": 0, "d90p": 0}
        bills = session.scalars(
            select(PurchaseBill).where(PurchaseBill.supplier_id == supplier.id, PurchaseBill.status == "posted")
        ).all()
        for bill in bills:
            open_paise = bill_outstanding(session, bill)
            if open_paise <= 0:
                continue
            due = bill.due_date or bill.bill_date
            late = (as_of - due).days
            if late <= 30:
                buckets["d30"] += open_paise
            elif late <= 60:
                buckets["d60"] += open_paise
            elif late <= 90:
                buckets["d90"] += open_paise
            else:
                buckets["d90p"] += open_paise
        balance = supplier_balance(session, supplier.id)
        if balance or any(buckets.values()):
            rows.append({"supplier": supplier, "balance": balance, **buckets})
    return rows


def supplier_ledger(session: Session, supplier_id: int) -> list[dict]:
    supplier = session.get(Supplier, supplier_id)
    rows = []
    if supplier and supplier.opening_paise:
        rows.append({"date": None, "voucher": "Opening", "debit": int(supplier.opening_paise), "credit": 0})
    for bill in session.scalars(select(PurchaseBill).where(PurchaseBill.supplier_id == supplier_id, PurchaseBill.status == "posted")).all():
        rows.append({"date": bill.bill_date, "voucher": bill.voucher_no or bill.bill_no, "debit": int(bill.grand_paise), "credit": 0})
    for note in session.scalars(select(DebitNote).where(DebitNote.supplier_id == supplier_id, DebitNote.status == "posted")).all():
        rows.append({"date": note.note_date, "voucher": note.voucher_no, "debit": 0, "credit": int(note.grand_paise)})
    for payment in session.scalars(select(SupplierPayment).where(SupplierPayment.supplier_id == supplier_id)).all():
        rows.append({"date": payment.pay_date, "voucher": payment.voucher_no, "debit": 0, "credit": int(payment.amount_paise)})
    rows.sort(key=lambda row: (row["date"] or date.min, row["voucher"]))
    running = 0
    for row in rows:
        running += row["debit"] - row["credit"]
        row["balance"] = running
    return rows


def day_book(session: Session, day: date) -> list[dict]:
    rows = []
    for order in session.scalars(select(PurchaseOrder).where(PurchaseOrder.order_date == day)).all():
        rows.append({"voucher": order.voucher_no, "kind": "Purchase order", "amount": order.grand_paise})
    for grn in session.scalars(select(GoodsReceipt).where(GoodsReceipt.receipt_date == day)).all():
        rows.append({"voucher": grn.voucher_no, "kind": "Goods receipt", "amount": 0})
    for bill in session.scalars(select(PurchaseBill).where(PurchaseBill.bill_date == day, PurchaseBill.status == "posted")).all():
        rows.append({"voucher": bill.voucher_no or bill.bill_no, "kind": "Purchase bill", "amount": bill.grand_paise})
    for note in session.scalars(select(DebitNote).where(DebitNote.note_date == day)).all():
        rows.append({"voucher": note.voucher_no, "kind": "Debit note", "amount": note.grand_paise})
    for payment in session.scalars(select(SupplierPayment).where(SupplierPayment.pay_date == day)).all():
        rows.append({"voucher": payment.voucher_no, "kind": f"Payment {payment.mode}", "amount": payment.amount_paise})
    return rows


def cash_book(session: Session, account_id: int) -> list[dict]:
    payments = session.scalars(select(SupplierPayment).where(SupplierPayment.account_id == account_id).order_by(SupplierPayment.pay_date)).all()
    rows = []
    running = 0
    for payment in payments:
        running -= int(payment.amount_paise)
        supplier = session.get(Supplier, payment.supplier_id)
        rows.append(
            {
                "date": payment.pay_date,
                "voucher": payment.voucher_no,
                "party": supplier.name if supplier else "",
                "out": int(payment.amount_paise),
                "balance": running,
            }
        )
    return rows


def transfer_stock(
    session: Session,
    client: HyperzodStock,
    settings: Settings,
    *,
    from_id: int,
    to_id: int,
    product_id: str,
    qty: str,
    unit: str,
    day: date,
    actor: str,
) -> StockTransfer:
    if from_id == to_id:
        raise BooksError("Choose two different godowns.")
    source = session.get(Godown, from_id)
    target = session.get(Godown, to_id)
    if source is None or target is None:
        raise BooksError("Choose both godowns.")
    milli = to_base_milli(session, product_id, qty, unit)
    units = units_for_stock(milli)
    if book_qty(session, product_id, source.id) < units:
        raise BooksError("That godown does not have enough stock.")
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    row = StockTransfer(
        voucher_no=next_voucher(session, "ST", day),
        from_godown_id=source.id,
        to_godown_id=target.id,
        product_id=product_id,
        sku=product.sku if product else "",
        description=product.name if product else product_id,
        qty_milli=milli,
        transfer_date=day,
        created_by=actor,
    )
    session.add(row)
    session.flush()
    out_move = record_stock(
        session, client, settings,
        product_id=product_id, sku=row.sku, name=row.description, godown=source,
        units=-units, rate_paise=0, kind="transfer_out", key=f"st:{row.id}:out", actor=actor, voucher_no=row.voucher_no,
    )
    in_move = record_stock(
        session, client, settings,
        product_id=product_id, sku=row.sku, name=row.description, godown=target,
        units=units, rate_paise=0, kind="transfer_in", key=f"st:{row.id}:in", actor=actor, voucher_no=row.voucher_no,
    )
    row.sync_status = in_move.status if target.sellable != source.sellable else "booked"
    row.sync_detail = "Live stock changes only when the selling godown changes."
    audit(session, actor, "transfer.post", "transfer", row.id, {"from": source.code}, {"to": target.code, "units": units})
    return row


def verify_stock(
    session: Session,
    client: HyperzodStock,
    settings: Settings,
    *,
    godown_id: int,
    product_id: str,
    counted: str,
    unit: str,
    reason: str,
    day: date,
    actor: str,
) -> StockAdjustment:
    if not reason.strip():
        raise BooksError("Say why the count changed.")
    godown = session.get(Godown, godown_id)
    if godown is None:
        raise BooksError("Choose a godown.")
    counted_milli = to_base_milli(session, product_id, counted, unit)
    book = book_qty(session, product_id, godown.id)
    counted_units = units_for_stock(counted_milli)
    delta = counted_units - book
    product = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    row = StockAdjustment(
        voucher_no=next_voucher(session, "ADJ", day),
        godown_id=godown.id,
        product_id=product_id,
        sku=product.sku if product else "",
        description=product.name if product else product_id,
        book_milli=book * 1000,
        counted_milli=counted_milli,
        delta_milli=delta * 1000,
        reason=reason.strip(),
        adjust_date=day,
        created_by=actor,
    )
    session.add(row)
    session.flush()
    if delta:
        movement = record_stock(
            session, client, settings,
            product_id=product_id, sku=row.sku, name=row.description, godown=godown,
            units=delta, rate_paise=0, kind="adjustment", key=f"adj:{row.id}", actor=actor, voucher_no=row.voucher_no,
        )
        row.sync_status = movement.status
    else:
        row.sync_status = "booked"
    audit(session, actor, "adjust.post", "adjust", row.id, {"book": book}, {"counted": counted_units, "reason": reason})
    return row


def itc_rows(session: Session) -> list[PurchaseBill]:
    return list(session.scalars(select(PurchaseBill).where(PurchaseBill.status == "posted").order_by(PurchaseBill.bill_date)).all())


def _invoice_key(gstin: str, number: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (gstin or "").upper()) + "|" + re.sub(r"[^A-Z0-9]", "", (number or "").upper())


def match_gstr2b(session: Session, rows: list[dict]) -> list[Gstr2bRow]:
    for old in session.scalars(select(Gstr2bRow)).all():
        session.delete(old)
    session.flush()
    bills = {
        _invoice_key(bill.supplier_gstin, bill.bill_no): bill
        for bill in session.scalars(select(PurchaseBill).where(PurchaseBill.status == "posted")).all()
    }
    seen = set()
    saved = []
    for row in rows:
        key = _invoice_key(row.get("gstin") or "", row.get("invoice_no") or "")
        taxable = parse_paise(str(row.get("taxable") or "0"))
        tax = parse_paise(str(row.get("tax") or "0"))
        bill = bills.get(key)
        if bill is None:
            status, detail = "missing", "In the return, not in our bills."
        else:
            seen.add(key)
            bill_tax = int(bill.cgst_paise + bill.sgst_paise + bill.igst_paise)
            if int(bill.taxable_paise) == taxable and bill_tax == tax:
                status, detail = "matched", "Taxable value and tax agree."
            else:
                status, detail = "mismatch", "Amounts do not agree with the bill."
        item = Gstr2bRow(
            gstin=(row.get("gstin") or "").upper(),
            invoice_no=row.get("invoice_no") or "",
            invoice_date=str(row.get("invoice_date") or ""),
            taxable_paise=taxable,
            tax_paise=tax,
            status=status,
            detail=detail,
        )
        session.add(item)
        saved.append(item)
    for key, bill in bills.items():
        if key in seen:
            continue
        item = Gstr2bRow(
            gstin=bill.supplier_gstin,
            invoice_no=bill.bill_no,
            invoice_date=bill.bill_date.isoformat(),
            taxable_paise=int(bill.taxable_paise),
            tax_paise=int(bill.cgst_paise + bill.sgst_paise + bill.igst_paise),
            status="missing",
            detail="In our bills, not in the return.",
        )
        session.add(item)
        saved.append(item)
    session.flush()
    return saved


def parse_gstr2b(raw: bytes, filename: str) -> list[dict]:
    name = (filename or "").lower()
    if name.endswith(".json") or raw[:1] in (b"{", b"["):
        payload = json.loads(raw.decode("utf-8"))
        rows = payload.get("invoices") if isinstance(payload, dict) else payload
        return list(rows or [])
    if name.endswith(".csv") or b"," in raw[:200]:
        text = raw.decode("utf-8-sig")
        return list(csv.DictReader(io.StringIO(text)))
    return _xlsx_rows(raw)


def _xlsx_rows(raw: bytes) -> list[dict]:
    import zipfile
    from xml.etree import ElementTree

    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(raw)) as book:
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            root = ElementTree.fromstring(book.read("xl/sharedStrings.xml"))
            for item in root.findall("m:si", ns):
                shared.append("".join(node.text or "" for node in item.iter(f"{{{ns['m']}}}t")))
        sheet = ElementTree.fromstring(book.read("xl/worksheets/sheet1.xml"))
        table = []
        for row in sheet.findall("m:sheetData/m:row", ns):
            values = []
            for cell in row.findall("m:c", ns):
                value = cell.find("m:v", ns)
                text = "" if value is None or value.text is None else value.text
                if cell.attrib.get("t") == "s" and text.isdigit():
                    text = shared[int(text)]
                values.append(text)
            table.append(values)
    if not table:
        return []
    headers = [item.strip().lower() for item in table[0]]
    return [dict(zip(headers, row)) for row in table[1:] if any(row)]


def code39_svg(text: str) -> str:
    alphabet = {
        "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
        "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
        "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw",
        "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn",
        "G": "nnnnnwwnw", "H": "wnnnnwwnn", "I": "nnwnnwwnn", "J": "nnnnwwwnn",
        "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
        "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn",
        "S": "nnwnnnwwn", "T": "nnnnwnwwn", "U": "wwnnnnnnw", "V": "nwwnnnnnw",
        "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
        "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "*": "nwnnwnwnn",
    }
    value = "*" + re.sub(r"[^0-9A-Z \-\.]", "", text.upper()) + "*"
    x = 0
    bars = []
    for char in value:
        pattern = alphabet.get(char, alphabet["-"])
        for index, bit in enumerate(pattern):
            width = 2.4 if bit == "w" else 1
            if index % 2 == 0:
                bars.append(f'<rect x="{x}" y="0" width="{width}" height="48" fill="#0c1b33"/>')
            x += width
        x += 1
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x} 48" width="{x}" height="48">{"".join(bars)}</svg>'


def validate_gstin(value: str) -> bool:
    return gstin_ok(value)

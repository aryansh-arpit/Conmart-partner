"""Stock and ledger effect of each purchase voucher."""

from datetime import date, timedelta

from sqlalchemy import func, select

from app.inventory.billing import post_bill
from app.inventory.books import (
    ageing,
    bill_from_grn,
    book_qty,
    financial_year,
    match_gstr2b,
    save_debit_note,
    save_grn,
    save_order,
    save_payment,
    stock_value,
    supplier_balance,
    to_base_milli,
    transfer_stock,
    validate_gstin,
)
from app.inventory.hyperzod import HyperzodStock
from app.models import Godown, MoneyAccount, PurchaseBill, PurchaseLine, PurchaseOrderLine, StockLayer, StockMovement, Supplier, Warehouse
from tests.test_purchase import FakeStock


def _open(client):
    return client.app.state.session_factory()


def _party(client):
    session = _open(client)
    warehouse = session.scalar(select(Warehouse))
    supplier = Supplier(
        name="VAIBHAV ENTERPRISES",
        gstin="09APTPG6455K1ZZ",
        state_code="09",
        state_name="Uttar Pradesh",
        city="Lucknow",
        credit_days=30,
        active=1,
    )
    session.add(supplier)
    session.commit()
    ids = supplier.id, warehouse.id
    session.close()
    return ids


def test_financial_year_and_units_and_gstin():
    assert financial_year(date(2026, 11, 24)) == "2026-27"
    assert financial_year(date(2026, 3, 31)) == "2025-26"
    assert validate_gstin("09APTPG6455K1ZZ")
    assert not validate_gstin("09APTPG6455K1Z")


def test_partial_grn_posts_stock_once(client):
    client.app.state.settings.stock_post_on = "grn"
    client.app.state.settings.stock_sync_dry_run = True
    supplier_id, warehouse_id = _party(client)
    session = _open(client)
    order = save_order(
        session,
        supplier_id,
        warehouse_id,
        date(2026, 11, 24),
        [{"description": "Cement", "qty": "10", "rate": "100", "gst": "18", "unit": "piece", "product_id": "p1", "sku": "PRD-1"}],
        "Raju",
    )
    assert order.voucher_no.startswith("PO/2026-27/")
    assert book_qty(session, "p1") == 0
    line = session.scalar(select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == order.id))
    godown = session.scalar(select(Godown).where(Godown.sellable == 1))
    fake = FakeStock()
    first = save_grn(
        session, fake, client.app.state.settings,
        order_id=order.id, godown_id=godown.id, receipt_date=date(2026, 11, 24),
        receipts=[{"line_id": line.id, "qty": "4"}], actor="Raju",
    )
    assert first.stock_effect == "dry_run"
    assert book_qty(session, "p1", godown.id) == 4
    assert order.status == "partial"
    save_grn(
        session, fake, client.app.state.settings,
        order_id=order.id, godown_id=godown.id, receipt_date=date(2026, 11, 25),
        receipts=[{"line_id": line.id, "qty": "6"}], actor="Raju",
    )
    assert order.status == "closed"
    assert book_qty(session, "p1") == 10
    bill = bill_from_grn(session, first.id, "Raju")
    assert bill.stock_held_by == "grn"
    session.commit()
    note = post_bill(client.app.state.session_factory, session, bill.id, fake, client.app.state.settings, "Raju")
    assert "does not add it again" in note
    assert book_qty(session, "p1") == 10
    assert fake.updates == []
    session.close()


def test_bill_posts_stock_when_grn_defers_it(client):
    client.app.state.settings.stock_post_on = "bill"
    client.app.state.settings.stock_sync_dry_run = True
    supplier_id, warehouse_id = _party(client)
    session = _open(client)
    order = save_order(
        session, supplier_id, warehouse_id, date(2026, 11, 24),
        [{"description": "Bit", "qty": "2", "rate": "50", "gst": "18", "unit": "piece", "product_id": "p2"}],
        "Meera",
    )
    line = session.scalar(select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == order.id))
    godown = session.scalar(select(Godown).where(Godown.sellable == 1))
    fake = FakeStock()
    grn = save_grn(
        session, fake, client.app.state.settings,
        order_id=order.id, godown_id=godown.id, receipt_date=date(2026, 11, 24),
        receipts=[{"line_id": line.id, "qty": "2"}], actor="Meera",
    )
    assert grn.stock_effect == "deferred"
    assert book_qty(session, "p2") == 0
    bill = bill_from_grn(session, grn.id, "Meera")
    assert bill.stock_held_by == ""
    session.commit()
    post_bill(client.app.state.session_factory, session, bill.id, fake, client.app.state.settings, "Meera")
    assert book_qty(session, "p2") == 2
    assert fake.updates == []
    session.close()


def test_debit_note_and_payment_move_the_supplier_ledger(client):
    client.app.state.settings.stock_sync_dry_run = True
    supplier_id, warehouse_id = _party(client)
    session = _open(client)
    godown = session.scalar(select(Godown).where(Godown.sellable == 1))
    fake = FakeStock()
    note = save_debit_note(
        session, fake, client.app.state.settings,
        supplier_id=supplier_id, warehouse_id=warehouse_id, godown_id=godown.id,
        note_date=date(2026, 11, 26), reason="Short supply",
        lines=[{"description": "Cement", "qty": "1", "rate": "100", "gst": "18", "unit": "piece", "product_id": "p1"}],
        actor="Meera",
    )
    assert note.voucher_no.startswith("DN/")
    assert book_qty(session, "p1") == -1
    assert supplier_balance(session, supplier_id) == -note.grand_paise
    account = session.scalar(select(MoneyAccount).where(MoneyAccount.kind == "cash"))
    payment = save_payment(
        session, supplier_id=supplier_id, account_id=account.id, pay_date=date(2026, 11, 27),
        mode="upi", amount="50", reference="UTR1", allocations=[], actor="Meera",
    )
    assert payment.voucher_no.startswith("PAY/")
    assert supplier_balance(session, supplier_id) == -note.grand_paise - payment.amount_paise
    assert fake.updates == []
    session.close()


def test_transfer_changes_godowns_and_not_the_store_when_both_sell(client):
    client.app.state.settings.stock_sync_dry_run = False
    supplier_id, warehouse_id = _party(client)
    session = _open(client)
    main = session.scalar(select(Godown).where(Godown.code == "MAIN"))
    hold = session.scalar(select(Godown).where(Godown.code == "HOLD"))
    fake = FakeStock()
    fake.stock["p9"] = 20
    order = save_order(
        session, supplier_id, warehouse_id, date(2026, 11, 24),
        [{"description": "Sand", "qty": "5", "rate": "10", "unit": "piece", "product_id": "p9"}],
        "Raju",
    )
    line = session.scalar(select(PurchaseOrderLine).where(PurchaseOrderLine.order_id == order.id))
    client.app.state.settings.stock_post_on = "grn"
    save_grn(
        session, fake, client.app.state.settings,
        order_id=order.id, godown_id=main.id, receipt_date=date(2026, 11, 24),
        receipts=[{"line_id": line.id, "qty": "5"}], actor="Raju",
    )
    before = len(fake.updates)
    moved = transfer_stock(
        session, fake, client.app.state.settings,
        from_id=main.id, to_id=hold.id, product_id="p9", qty="2", unit="piece",
        day=date(2026, 11, 28), actor="Raju",
    )
    assert moved.voucher_no.startswith("ST/")
    assert book_qty(session, "p9", main.id) == 3
    assert book_qty(session, "p9", hold.id) == 2
    assert len(fake.updates) == before + 1
    assert fake.stock["p9"] == 23
    session.close()


def test_average_collapses_and_fifo_keeps_the_old_rate(client):
    session = _open(client)
    godown = session.scalar(select(Godown).where(Godown.sellable == 1))
    settings = client.app.state.settings
    settings.stock_sync_dry_run = True
    fake = FakeStock()
    from app.inventory.books import record_stock

    for product, method in (("avg", "average"), ("fifo", "fifo")):
        settings.stock_valuation = method
        record_stock(session, fake, settings, product_id=product, sku=product, name=product, godown=godown, units=10, rate_paise=10000, kind="grn", key=f"{product}-a", actor="t", voucher_no="A")
        record_stock(session, fake, settings, product_id=product, sku=product, name=product, godown=godown, units=10, rate_paise=30000, kind="grn", key=f"{product}-b", actor="t", voucher_no="B")
        record_stock(session, fake, settings, product_id=product, sku=product, name=product, godown=godown, units=-10, rate_paise=0, kind="issue", key=f"{product}-c", actor="t", voucher_no="C")
    assert stock_value(session, "avg", "average")["rate_paise"] == 20000
    assert stock_value(session, "fifo", "fifo")["rate_paise"] == 30000
    session.close()


def test_ageing_and_gstr_match_and_bag_factor(client):
    session = _open(client)
    assert to_base_milli(session, "bag-item", "1", "bag") == 50000
    supplier_id, warehouse_id = _party(client)
    session.close()
    session = _open(client)
    supplier = session.get(Supplier, supplier_id)
    warehouse = session.get(Warehouse, warehouse_id)
    bill = PurchaseBill(
        supplier_id=supplier.id,
        warehouse_id=warehouse.id,
        bill_no="VE/26-27/01199",
        bill_no_key="ve/26-27/01199",
        bill_date=date.today() - timedelta(days=45),
        due_date=date.today() - timedelta(days=40),
        supplier_gstin=supplier.gstin,
        supplier_name=supplier.name,
        status="posted",
        taxable_paise=100000,
        cgst_paise=9000,
        sgst_paise=9000,
        grand_paise=118000,
    )
    session.add(bill)
    session.commit()
    buckets = {row["supplier"].id: row for row in ageing(session)}
    assert buckets[supplier.id]["d60"] == 118000
    rows = match_gstr2b(session, [{"gstin": supplier.gstin, "invoice_no": "VE/26-27/01199", "taxable": "1000", "tax": "180"}])
    assert any(row.status == "matched" for row in rows)
    missed = match_gstr2b(session, [{"gstin": supplier.gstin, "invoice_no": "VE/26-27/01199", "taxable": "10", "tax": "1"}])
    assert any(row.status == "mismatch" for row in missed)
    absent = match_gstr2b(session, [])
    assert any(row.status == "missing" and row.invoice_no == bill.bill_no for row in absent)
    session.close()


def test_warehouse_cannot_open_payments(client):
    client.app.state.settings.warehouse_password = "wh-pass"
    signed = client.post("/login", data={"password": "wh-pass", "desk": "warehouse"}, follow_redirects=False)
    assert signed.status_code == 303
    blocked = client.get("/purchase/payments", follow_redirects=False)
    assert blocked.status_code == 303
    assert client.get("/purchase/grn", follow_redirects=False).status_code == 303
    assert client.get("/purchase/stock").status_code == 200

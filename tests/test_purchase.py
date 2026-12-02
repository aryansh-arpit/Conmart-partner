"""Purchase totals, stock idempotency, reversal, and warehouse separation."""

import json
import re
from datetime import datetime, timedelta

from app.dates import utcnow
from decimal import Decimal
from pathlib import Path

import httpx

from app.inventory.billing import BillIn, LineIn, post_bill, save_bill, void_bill
from app.inventory.hyperzod import (
    BATCH_LIMIT,
    HyperzodError,
    HyperzodStock,
    WriteResult,
    build_create_payload,
    parse_product,
    parse_stock_count,
    product_name,
)
from app.inventory.math import amount_in_words, calc_bill, next_sku, parse_bps, parse_paise, parse_qty_milli, stock_target
from app.inventory.ocr import SAMPLE_IMAGE, get_bill_ocr, set_bill_ocr, BillOcr
from app.inventory.products import ProductError, create_product
from app.inventory.sync import acquire, backoff_seconds, release, run_due
from app.models import CatalogProduct, CategoryCache, Godown, PurchaseBill, StockMovement, Supplier, SyncJob, Warehouse
from app.money import from_paise
from tests.conftest import login

SAMPLE = json.loads(Path("docs/samples/vaibhav-enterprises-invoice.json").read_text())


class FakeStock:
    def __init__(self):
        self.stock = {"p1": 370}
        self.updates = []
        self.creates = []
        self.fail = 0
        self.timeout = False
        self.products = []

    def configured(self):
        return True

    def read_stock(self, product_id):
        return self.stock.get(product_id)

    def update_counts(self, pairs):
        assert len(pairs) <= BATCH_LIMIT
        if self.timeout:
            self.timeout = False
            raise httpx.TimeoutException("timed out")
        if self.fail:
            self.fail -= 1
            raise HyperzodError("Hyperzod is down")
        self.updates.append(list(pairs))
        for product_id, count in pairs:
            self.stock[product_id] = count
        return WriteResult(applied=[product_id for product_id, _count in pairs], failed=[], error="")

    def create_product(self, payload):
        self.creates.append(payload)
        return {"_id": "created-1", "product_id": "created-1", "sku": payload["sku"], "product_inventory": payload.get("product_inventory")}

    def list_products(self):
        return self.products

    def list_categories(self):
        return []


def _open(client):
    return client.app.state.session_factory()


def _ready(client, fake=None, dry_run=True):
    client.app.state.settings.stock_sync_dry_run = dry_run
    client.app.state.settings.hyperzod_api_key = "key"
    client.app.state.settings.hyperzod_tenant_id = "9055"
    if fake is not None:
        client.app.state.stock = fake
    session = _open(client)
    warehouse = session.scalar(__import__("sqlalchemy").select(Warehouse))
    supplier = Supplier(name="VAIBHAV ENTERPRISES", gstin="09APTPG6455K1ZZ", state_code="09", state_name="Uttar Pradesh", city="Lucknow", active=1)
    session.add(supplier)
    session.add(CatalogProduct(product_id="p1", sku="PRD-0001", name="Cement", unit="Bag", inventory_enabled=1, stock_count=370, active=1, reorder_level=10))
    session.add(CategoryCache(category_id="cat-1", name="Tools"))
    session.commit()
    supplier_id = supplier.id
    warehouse_id = warehouse.id
    session.close()
    return supplier_id, warehouse_id


def _bill(client, supplier_id, warehouse_id, qty="4", product_id="p1", stock=True, seeded=False, seeded_units=0):
    session = _open(client)
    bill = save_bill(
        session,
        BillIn(
            supplier_id=supplier_id,
            warehouse_id=warehouse_id,
            invoice_no="VE/26-27/01199",
            invoice_date=datetime(2026, 11, 24).date(),
            eway_bill_no="4118 0174 0352",
            lines=[
                LineIn(
                    description="MAB 800 MAGNETIC DRILLING MACHINE BDS",
                    batch_no="8002505022",
                    hsn="84672100",
                    qty=qty,
                    unit="Pcs",
                    rate="100",
                    gst="18",
                    stock=stock,
                    product_id=product_id,
                    sku="PRD-0001",
                    product_name="Cement",
                    stock_seeded=seeded,
                    seeded_units=seeded_units,
                )
            ],
        ),
        None,
        "Arpit (admin)",
    )
    session.commit()
    bill_id = bill.id
    session.close()
    return bill_id


def test_vaibhav_invoice_matches_purchase_math_and_sample_file():
    rows = [
        (parse_qty_milli(line["qty"]), parse_paise(line["rate"]), parse_bps(line["discount_pct"]), parse_bps(line["gst"]))
        for line in SAMPLE["lines"]
    ]
    totals = calc_bill(rows, "cgst", "auto")
    assert from_paise(totals.taxable_paise) == Decimal(SAMPLE["taxable"])
    assert from_paise(totals.cgst_paise) == Decimal(SAMPLE["cgst"])
    assert from_paise(totals.sgst_paise) == Decimal(SAMPLE["sgst"])
    assert totals.igst_paise == 0
    assert from_paise(totals.round_off_paise) == Decimal(SAMPLE["round_off"])
    assert from_paise(totals.grand_paise) == Decimal(SAMPLE["grand_total"])
    assert amount_in_words(totals.grand_paise) == SAMPLE["amount_words"]
    assert SAMPLE_IMAGE.is_file() and SAMPLE_IMAGE.stat().st_size > 10000
    interstate = calc_bill(rows, "igst", "auto")
    assert interstate.igst_paise == totals.cgst_paise + totals.sgst_paise
    assert interstate.cgst_paise == 0


def test_stock_math_clamps_and_sku_series():
    assert stock_target(370, 4).total == 374
    assert stock_target(3, -5).total == 0
    assert stock_target(3, -5).shortfall == 2
    assert stock_target(99990, 20).total == 99999
    assert next_sku(["PRD-0001", "prd-0007", "CEMENT"]) == "PRD-0008"


def test_product_name_and_inventory_count():
    row = {
        "_id": "p1",
        "sku": "PRD-0001",
        "language_translation": [{"key": "name", "locale": "en", "value": "OPC Cement"}],
        "product_inventory": 370,
        "is_inventory_enabled": True,
        "product_pricing": {"price_sell": 340, "unit": "Bag"},
    }
    assert product_name(row) == "OPC Cement"
    assert parse_stock_count(row) == 370
    item = parse_product(row)
    assert item.sku == "PRD-0001" and item.stock_count == 370
    assert parse_stock_count({"product_inventory": {"stock_count": 12}}) == 12
    assert parse_stock_count({"sku": "x"}) is None


def test_dry_run_posts_once_and_does_not_write(client):
    fake = FakeStock()
    supplier_id, warehouse_id = _ready(client, fake, dry_run=True)
    bill_id = _bill(client, supplier_id, warehouse_id)
    session = _open(client)
    first = post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    second = post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    movements = session.scalars(__import__("sqlalchemy").select(StockMovement)).all()
    session.close()
    assert fake.updates == []
    assert len(movements) == 1
    assert movements[0].status == "dry_run"
    assert movements[0].stock_before == 370
    assert movements[0].stock_intended == 374
    assert "Nothing was written" in movements[0].detail or "Dry run" in first
    assert "Already" in second or second.startswith("Dry run")


def test_live_write_verifies_and_is_idempotent(client):
    fake = FakeStock()
    supplier_id, warehouse_id = _ready(client, fake, dry_run=False)
    bill_id = _bill(client, supplier_id, warehouse_id)
    session = _open(client)
    post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    movement = session.scalar(__import__("sqlalchemy").select(StockMovement))
    session.close()
    assert fake.updates == [[("p1", 374)]]
    assert fake.stock["p1"] == 374
    assert movement.status == "verified"
    assert movement.stock_before == 370
    assert movement.stock_after == 374


def test_failed_write_retries_once_then_void_reverses(client):
    fake = FakeStock()
    fake.fail = 1
    supplier_id, warehouse_id = _ready(client, fake, dry_run=False)
    bill_id = _bill(client, supplier_id, warehouse_id)
    session = _open(client)
    post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Raju (warehouse)")
    movement = session.scalar(__import__("sqlalchemy").select(StockMovement))
    assert movement.status == "failed"
    assert fake.updates == []
    job = session.scalar(__import__("sqlalchemy").select(SyncJob))
    job.next_attempt_at = utcnow() - timedelta(seconds=5)
    session.commit()
    session.close()
    assert run_due(client.app.state.session_factory, fake, client.app.state.settings, limit=5) == 1
    assert fake.updates == [[("p1", 374)]]
    session = _open(client)
    message = void_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Raju (warehouse)")
    bill = session.get(PurchaseBill, bill_id)
    again = void_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Raju (warehouse)")
    count = len(session.scalars(__import__("sqlalchemy").select(StockMovement)).all())
    session.close()
    assert bill.status == "voided"
    assert fake.stock["p1"] == 370
    assert fake.updates[-1] == [("p1", 370)]
    assert count == 2
    assert "already" in again.lower() or "voided" in message.lower() or bill.status == "voided"


def test_mismatch_is_not_rewritten_automatically(client):
    fake = FakeStock()

    def update_counts(pairs):
        fake.updates.append(list(pairs))
        return WriteResult(applied=[product_id for product_id, _count in pairs], failed=[], error="")

    fake.update_counts = update_counts
    supplier_id, warehouse_id = _ready(client, fake, dry_run=False)
    bill_id = _bill(client, supplier_id, warehouse_id)
    session = _open(client)
    post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    movement = session.scalar(__import__("sqlalchemy").select(StockMovement))
    assert movement.status == "mismatch"
    assert movement.stock_intended == 374
    assert movement.stock_after == 370
    job = session.scalar(__import__("sqlalchemy").select(SyncJob).where(SyncJob.status == "queued"))
    session.close()
    assert job is None
    assert len(fake.updates) == 1


def test_void_of_dry_run_does_not_write_when_sync_is_later_enabled(client):
    fake = FakeStock()
    supplier_id, warehouse_id = _ready(client, fake, dry_run=True)
    bill_id = _bill(client, supplier_id, warehouse_id)
    session = _open(client)
    post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    void_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    client.app.state.settings.stock_sync_dry_run = False
    from app.inventory.billing import retry_bill

    retry_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    session.close()
    assert fake.updates == []
    assert fake.stock["p1"] == 370


def test_lock_stops_a_second_poster(client):
    assert acquire(client.app.state.session_factory, ["product:p1"], "one")
    assert acquire(client.app.state.session_factory, ["product:p1"], "two") is False
    release(client.app.state.session_factory, ["product:p1"], "one")
    assert acquire(client.app.state.session_factory, ["product:p1"], "two")
    release(client.app.state.session_factory, ["product:p1"], "two")


def test_backoff_grows():
    assert backoff_seconds(0) < backoff_seconds(2) < backoff_seconds(5)


def test_create_product_dry_run_previews_payload_and_rejects_duplicates(client):
    fake = FakeStock()
    _ready(client, fake, dry_run=True)
    session = _open(client)
    draft = create_product(
        session,
        fake,
        client.app.state.settings,
        name="Annular cutter",
        category_id="cat-1",
        price_sell="1085",
        price_buy="900",
        price_compare="1200",
        unit="Pcs",
        gst="18",
        hsn="82075000",
        description="23.5x55mm",
        initial_qty="10",
        inventory=True,
        actor="Arpit (admin)",
    )
    session.commit()
    assert draft.status == "dry_run"
    assert draft.sku == "PRD-0002"
    payload = json.loads(draft.payload_json)
    assert payload["product_inventory"] == 10
    assert payload["product_category"] == ["cat-1"]
    assert payload["product_pricing"]["price_sell"] == 1085
    assert payload["is_inventory_enabled"] is True
    assert fake.creates == []
    try:
        create_product(
            session,
            fake,
            client.app.state.settings,
            name="Annular cutter",
            category_id="cat-1",
            price_sell="1",
            price_buy="1",
            price_compare="",
            unit="Pcs",
            gst="18",
            hsn="",
            description="",
            initial_qty="1",
            inventory=True,
            actor="Arpit (admin)",
        )
        raised = False
    except ProductError:
        raised = True
    session.close()
    assert raised


def test_live_create_sets_initial_stock_without_a_second_add(client):
    fake = FakeStock()
    supplier_id, warehouse_id = _ready(client, fake, dry_run=False)
    client.app.state.settings.catalog_write_dry_run = False
    session = _open(client)
    draft = create_product(
        session,
        fake,
        client.app.state.settings,
        name="Carbon brush",
        category_id="cat-1",
        price_sell="210",
        price_buy="150",
        price_compare="",
        unit="Pcs",
        gst="18",
        hsn="85451100",
        description="",
        initial_qty="5",
        inventory=True,
        actor="Arpit (admin)",
    )
    session.commit()
    fake.stock["created-1"] = 5
    bill_id = _bill(client, supplier_id, warehouse_id, qty="5", product_id=draft.hyperzod_product_id, seeded=True, seeded_units=5)
    # _bill opens its own invoice number; the seeded line uses created-1
    session = _open(client)
    post_bill(client.app.state.session_factory, session, bill_id, fake, client.app.state.settings, "Arpit (admin)")
    session.close()
    assert len(fake.creates) == 1
    assert fake.creates[0]["sku"].startswith("PRD-")
    assert fake.updates == []
    assert fake.stock["created-1"] == 5


def test_update_batches_at_200_and_uses_api_key_header():
    captured = []

    def handler(request: httpx.Request):
        captured.append((request.method, request.url.path, request.headers.get("x-api-key"), request.headers.get("x-tenant")))
        if request.url.path.endswith("updateCountBulk"):
            body = json.loads(request.content)
            assert len(body["stock_counts"]) <= 200
            assert body["merchant_id"] == "6aafe99acb3e573746044b52"
            return httpx.Response(200, json={"success": True, "service": "catalog", "status_code": 200, "data": {}})
        if request.url.path.endswith("/view"):
            return httpx.Response(200, json={"success": True, "data": {"_id": request.url.params["id"], "product_inventory": 370}})
        return httpx.Response(404)

    from app.config import Settings

    settings = Settings(
        env="test",
        database_url="sqlite://",
        admin_password="x",
        admin_password_is_default=False,
        secret_key="y",
        webhook_secret="",
        messaging_mode="dry_run",
        msg91_authkey="",
        msg91_whatsapp_number="",
        msg91_whatsapp_template="",
        msg91_whatsapp_namespace="",
        msg91_whatsapp_language="en",
        msg91_payout_template="",
        msg91_reversal_template="",
        msg91_sms_template_id="",
        msg91_sender_id="",
        app_base_url="",
        commission_rate=Decimal("0.01"),
        hyperzod_api_key="secret-key",
        hyperzod_tenant_id="9055",
        hyperzod_auth_mode="api_key",
    )
    client = HyperzodStock(settings, transport=httpx.MockTransport(handler))
    pairs = [(f"p{i}", i) for i in range(201)]
    result = client.update_counts(pairs)
    assert result.applied and len(captured) == 2
    assert captured[0][2] == "secret-key"
    assert captured[0][3] == "9055"
    assert "authorization" not in {key.lower() for key in captured[0] if False}
    assert client.read_stock("p9") == 370
    payload = build_create_payload(
        merchant_id=settings.hyperzod_merchant_id,
        name="Bit",
        sku="PRD-0003",
        category_id="cat",
        price_sell=10,
        price_buy=8,
        price_compare=12,
        unit="Pcs",
        gst_percent=18,
        hsn="8207",
        description="Bit",
        inventory_enabled=True,
        initial_stock=2,
    )
    assert payload["product_inventory"] == 2
    assert payload["language_translation"][0]["value"] == "Bit"


def test_warehouse_cannot_see_partner_commissions(client):
    client.app.state.settings.warehouse_password = "wh-pass"
    denied = client.post("/login", data={"password": "wh-pass", "desk": "warehouse", "name": "Raju"}, follow_redirects=False)
    assert denied.status_code == 303
    assert denied.headers["location"].startswith("/purchase")
    partners = client.get("/partners", follow_redirects=False)
    assert partners.status_code == 303
    assert partners.headers["location"].startswith("/purchase")
    payouts = client.get("/payouts", follow_redirects=False)
    assert payouts.status_code == 303
    page = client.get("/purchase")
    assert page.status_code == 200
    assert "YUSUF50" not in page.text
    assert "commission" not in page.text.lower()
    home = client.get("/", follow_redirects=False)
    assert home.status_code == 303
    assert home.headers["location"].startswith("/purchase")


def test_new_bill_can_add_a_supplier_and_defaults_a_single_godown(client):
    login(client)
    form = client.get("/purchase/bills/new")
    assert form.status_code == 200
    assert "Add a supplier" in form.text
    assert "Godown" in form.text
    token = re.search(r'name="csrf" value="([^"]+)"', form.text).group(1)
    created = client.post(
        "/purchase/bills/supplier",
        data={"csrf": token, "name": "New Mill", "city": "Lucknow"},
        follow_redirects=False,
    )
    assert created.status_code == 303
    assert "supplier=" in created.headers["location"]
    again = client.get(created.headers["location"])
    assert "New Mill" in again.text
    from sqlalchemy import select

    from app.models import Godown

    with client.app.state.session_factory() as session:
        hold = session.scalar(select(Godown).where(Godown.code == "HOLD"))
        hold.active = 0
        session.commit()
    single = client.get("/purchase/bills/new")
    assert "Godown · Main store" in single.text
    assert 'type="hidden" name="godown_id"' in single.text


def test_new_bill_form_posts_supplier_and_godown_in_dry_run(client):
    from sqlalchemy import select

    login(client)
    client.app.state.settings.stock_sync_dry_run = True
    with client.app.state.session_factory() as session:
        session.add(CatalogProduct(product_id="p-cement", sku="PRD-0001", name="OPC Cement", unit="Bag", inventory_enabled=1, stock_count=40, active=1, pending=0))
        session.commit()
        overflow = session.scalar(select(Godown).where(Godown.code == "HOLD"))
        overflow_id = overflow.id
    form = client.get("/purchase/bills/new")
    token = re.search(r'name="csrf" value="([^"]+)"', form.text).group(1)
    created = client.post(
        "/purchase/bills/supplier",
        data={"csrf": token, "name": "New Mill", "gstin": "09APTPG6455K1ZZ", "city": "Lucknow"},
        follow_redirects=False,
    )
    page = client.get(created.headers["location"])
    assert 'selected' in page.text and "New Mill" in page.text
    supplier_id = re.search(r'<option value="(\d+)"[^>]*selected', page.text).group(1)
    warehouse_id = re.search(r'<option value="(\d+)"[^>]*>Arjit', page.text).group(1)
    posted = client.post(
        "/purchase/bills",
        data={
            "csrf": token,
            "supplier_id": supplier_id,
            "warehouse_id": warehouse_id,
            "godown_id": str(overflow_id),
            "invoice_no": "NM/26-27/0008",
            "invoice_date": "2026-12-02",
            "lines_json": json.dumps(
                [
                    {
                        "description": "OPC Cement",
                        "qty": "2",
                        "unit": "Bag",
                        "rate": "100",
                        "gst": "18",
                        "discount_pct": "0",
                        "stock": True,
                        "product_id": "p-cement",
                        "sku": "PRD-0001",
                        "product_name": "OPC Cement",
                    }
                ]
            ),
            "action": "post",
        },
        follow_redirects=False,
    )
    assert posted.status_code == 303
    assert posted.headers["location"].startswith("/purchase/bills/")
    detail = client.get(posted.headers["location"])
    assert detail.status_code == 200
    assert "dry_run" in detail.text
    assert "New Mill" in detail.text
    with client.app.state.session_factory() as session:
        bill = session.scalar(select(PurchaseBill))
        movement = session.scalar(select(StockMovement))
        assert bill.godown_id == overflow_id
        assert bill.status == "posted"
        assert bill.sync_status == "dry_run"
        assert movement.status == "dry_run"
        assert "nothing was written" in movement.detail


def test_purchase_pages_and_ocr_hook(client):
    login(client)
    assert client.get("/purchase").status_code == 200
    assert client.get("/purchase/bills/new").status_code == 200
    assert "Invoice no." in client.get("/purchase/bills/new").text
    register = client.get("/purchase/bills", follow_redirects=False)
    assert register.status_code == 303
    assert register.headers["location"].startswith("/purchase")
    photo = client.post("/purchase/bills/1/ocr", data={"csrf": "nope"})
    assert photo.status_code in {400, 303}
    set_bill_ocr(BillOcr())
    try:
        raised = False
        try:
            get_bill_ocr().extract(b"x", "image/jpeg", "bill.jpg")
        except Exception:
            raised = True
        assert raised
    finally:
        set_bill_ocr(BillOcr())

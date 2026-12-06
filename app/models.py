"""SQLite/Postgres tables. Money is integer paise."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import BigInteger, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.dates import utcnow


class Base(DeclarativeBase):
    pass


class Partner(Base):
    __tablename__ = "partners"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    trade: Mapped[str] = mapped_column(String(40), default="")
    area: Mapped[str | None] = mapped_column(String(120), nullable=True)
    pincode: Mapped[str | None] = mapped_column(String(12), nullable=True)
    city: Mapped[str] = mapped_column(String(60), default="Lucknow")
    upi_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    status: Mapped[str] = mapped_column(String(20), default="active")
    hyperzod_sync_status: Mapped[str] = mapped_column(String(20), default="manual")
    hyperzod_coupon_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    hyperzod_synced_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    hyperzod_sync_detail: Mapped[str] = mapped_column(Text, default="")
    hyperzod_synced_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    external_id: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    partner_id: Mapped[int | None] = mapped_column(ForeignKey("partners.id"), nullable=True, index=True)
    coupon_code: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(24), default="pending")
    commission_state: Mapped[str] = mapped_column(String(20), default="none")
    credit_generation: Mapped[int] = mapped_column(Integer, default=0)
    subtotal_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    discount_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    delivery_fee_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    delivery_tax_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    grand_total_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    net_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    commission_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    credited_paise: Mapped[int] = mapped_column(Integer, default=0)
    discount_assumed: Mapped[int] = mapped_column(Integer, default=0)
    city: Mapped[str | None] = mapped_column(String(60), nullable=True)
    source: Mapped[str] = mapped_column(String(20), default="webhook")
    last_event: Mapped[str | None] = mapped_column(String(80), nullable=True)
    raw_status: Mapped[str | None] = mapped_column(String(40), nullable=True)
    attention: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str] = mapped_column(String(300), default="")
    completed_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class TryOrderLine(Base):
    """Lines for a /try checkout. These orders are not sent to Hyperzod."""

    __tablename__ = "test_order_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id"), index=True)
    product_id: Mapped[str] = mapped_column(String(64), default="")
    name: Mapped[str] = mapped_column(String(200))
    qty: Mapped[int] = mapped_column(Integer)
    unit_paise: Mapped[int] = mapped_column(Integer)


class LedgerEntry(Base):
    __tablename__ = "ledger_entries"
    __table_args__ = (UniqueConstraint("idempotency_key", name="uq_ledger_idempotency"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    partner_id: Mapped[int] = mapped_column(ForeignKey("partners.id"), index=True)
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id"), nullable=True, index=True)
    payout_id: Mapped[int | None] = mapped_column(ForeignKey("payouts.id"), nullable=True)
    kind: Mapped[str] = mapped_column(String(20))
    amount_paise: Mapped[int] = mapped_column(Integer)
    idempotency_key: Mapped[str] = mapped_column(String(120))
    note: Mapped[str] = mapped_column(String(300), default="")
    occurred_on: Mapped[date] = mapped_column(Date, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Payout(Base):
    __tablename__ = "payouts"
    __table_args__ = (UniqueConstraint("partner_id", "week_start", name="uq_payout_week"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    partner_id: Mapped[int] = mapped_column(ForeignKey("partners.id"), index=True)
    week_start: Mapped[date] = mapped_column(Date)
    week_end: Mapped[date] = mapped_column(Date)
    amount_paise: Mapped[int] = mapped_column(Integer)
    utr: Mapped[str] = mapped_column(String(80), default="")
    paid_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class WebhookEvent(Base):
    __tablename__ = "webhook_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    event_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    order_id: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    coupon_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    result: Mapped[str] = mapped_column(String(40), default="stored")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    parsed_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    headers_json: Mapped[str] = mapped_column(Text, default="{}")
    body: Mapped[str] = mapped_column(Text)
    body_sha256: Mapped[str] = mapped_column(String(64), index=True)


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    partner_id: Mapped[int | None] = mapped_column(ForeignKey("partners.id"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(30))
    phone: Mapped[str] = mapped_column(String(20), default="")
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20))
    detail: Mapped[str] = mapped_column(Text, default="")
    payload_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    ref: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Warehouse(Base):
    __tablename__ = "warehouses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    city: Mapped[str] = mapped_column(String(60), default="Lucknow")
    state_name: Mapped[str] = mapped_column(String(60), default="Uttar Pradesh")
    state_code: Mapped[str] = mapped_column(String(2), default="09")
    code: Mapped[str] = mapped_column(String(16), default="LKO")
    address: Mapped[str] = mapped_column(Text, default="")
    gstin: Mapped[str] = mapped_column(String(20), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    active: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Supplier(Base):
    __tablename__ = "suppliers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    gstin: Mapped[str] = mapped_column(String(20), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    email: Mapped[str] = mapped_column(String(120), default="")
    address: Mapped[str] = mapped_column(Text, default="")
    city: Mapped[str] = mapped_column(String(60), default="Lucknow")
    state_name: Mapped[str] = mapped_column(String(60), default="")
    state_code: Mapped[str] = mapped_column(String(2), default="")
    active: Mapped[int] = mapped_column(Integer, default=1)
    opening_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    credit_days: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PurchaseBill(Base):
    __tablename__ = "purchase_bills"
    __table_args__ = (UniqueConstraint("supplier_id", "bill_no_key", name="uq_supplier_bill_no"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), index=True)
    bill_no: Mapped[str] = mapped_column(String(60))
    bill_no_key: Mapped[str] = mapped_column(String(60))
    bill_date: Mapped[date] = mapped_column(Date, index=True)
    eway_bill_no: Mapped[str] = mapped_column(String(40), default="")
    buyer_order_no: Mapped[str] = mapped_column(String(60), default="")
    delivery_note: Mapped[str] = mapped_column(String(80), default="")
    delivery_note_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    payment_terms: Mapped[str] = mapped_column(String(120), default="")
    reference_no: Mapped[str] = mapped_column(String(80), default="")
    reference_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    other_references: Mapped[str] = mapped_column(String(160), default="")
    dispatch_doc_no: Mapped[str] = mapped_column(String(80), default="")
    dispatched_through: Mapped[str] = mapped_column(String(160), default="")
    destination: Mapped[str] = mapped_column(String(160), default="")
    delivery_terms: Mapped[str] = mapped_column(String(160), default="")
    supplier_name: Mapped[str] = mapped_column(String(160), default="")
    supplier_address: Mapped[str] = mapped_column(Text, default="")
    supplier_gstin: Mapped[str] = mapped_column(String(20), default="")
    supplier_state: Mapped[str] = mapped_column(String(60), default="")
    supplier_state_code: Mapped[str] = mapped_column(String(2), default="")
    supplier_phone: Mapped[str] = mapped_column(String(40), default="")
    buyer_name: Mapped[str] = mapped_column(String(160), default="")
    buyer_address: Mapped[str] = mapped_column(Text, default="")
    buyer_gstin: Mapped[str] = mapped_column(String(20), default="")
    buyer_state: Mapped[str] = mapped_column(String(60), default="")
    buyer_state_code: Mapped[str] = mapped_column(String(2), default="09")
    buyer_phone: Mapped[str] = mapped_column(String(40), default="")
    tax_mode: Mapped[str] = mapped_column(String(12), default="auto")
    tax_split: Mapped[str] = mapped_column(String(8), default="cgst")
    round_mode: Mapped[str] = mapped_column(String(8), default="auto")
    taxable_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    discount_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    cgst_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    sgst_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    igst_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    round_off_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    grand_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    amount_words: Mapped[str] = mapped_column(String(240), default="")
    received_by: Mapped[str] = mapped_column(String(120), default="")
    received_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    credit_days: Mapped[int] = mapped_column(Integer, default=0)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    reverse_charge: Mapped[int] = mapped_column(Integer, default=0)
    po_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    grn_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    godown_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_held_by: Mapped[str] = mapped_column(String(12), default="")
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="draft", index=True)
    sync_status: Mapped[str] = mapped_column(String(20), default="none")
    sync_detail: Mapped[str] = mapped_column(Text, default="")
    posted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[str] = mapped_column(String(80), default="")
    updated_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PurchaseLine(Base):
    __tablename__ = "purchase_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bill_id: Mapped[int] = mapped_column(ForeignKey("purchase_bills.id"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    description: Mapped[str] = mapped_column(String(300), default="")
    batch_no: Mapped[str] = mapped_column(String(60), default="")
    hsn: Mapped[str] = mapped_column(String(16), default="")
    product_id: Mapped[str] = mapped_column(String(64), default="", index=True)
    sku: Mapped[str] = mapped_column(String(64), default="")
    product_name: Mapped[str] = mapped_column(String(200), default="")
    stock_item: Mapped[int] = mapped_column(Integer, default=1)
    stock_seeded: Mapped[int] = mapped_column(Integer, default=0)
    seeded_units: Mapped[int] = mapped_column(Integer, default=0)
    unit: Mapped[str] = mapped_column(String(24), default="Pcs")
    qty_milli: Mapped[int] = mapped_column(Integer, default=0)
    rate_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    discount_bps: Mapped[int] = mapped_column(Integer, default=0)
    discount_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    gst_bps: Mapped[int] = mapped_column(Integer, default=0)
    taxable_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    cgst_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    sgst_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    igst_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    sync_status: Mapped[str] = mapped_column(String(20), default="pending")
    sync_detail: Mapped[str] = mapped_column(Text, default="")


class SupplierItemMap(Base):
    __tablename__ = "supplier_item_maps"
    __table_args__ = (UniqueConstraint("supplier_id", "item_key", name="uq_supplier_item"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    item_key: Mapped[str] = mapped_column(String(180))
    sample_text: Mapped[str] = mapped_column(String(300), default="")
    product_id: Mapped[str] = mapped_column(String(64), index=True)
    sku: Mapped[str] = mapped_column(String(64), default="")
    product_name: Mapped[str] = mapped_column(String(200), default="")
    hsn: Mapped[str] = mapped_column(String(16), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CatalogProduct(Base):
    __tablename__ = "catalog_products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    sku: Mapped[str] = mapped_column(String(64), default="", index=True)
    name: Mapped[str] = mapped_column(String(200), default="")
    unit: Mapped[str] = mapped_column(String(24), default="Pcs")
    price_sell_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    price_buy_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    price_compare_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    gst_bps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hsn: Mapped[str] = mapped_column(String(16), default="")
    category_id: Mapped[str] = mapped_column(String(64), default="")
    image_url: Mapped[str] = mapped_column(String(400), default="")
    description_html: Mapped[str] = mapped_column(Text, default="")
    content_json: Mapped[str] = mapped_column(Text, default="")
    images_json: Mapped[str] = mapped_column(Text, default="")
    store_visible: Mapped[int] = mapped_column(Integer, default=1)
    inventory_enabled: Mapped[int | None] = mapped_column(Integer, nullable=True)
    in_stock: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reorder_level: Mapped[int] = mapped_column(Integer, default=10)
    active: Mapped[int] = mapped_column(Integer, default=1)
    pending: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CatalogSync(Base):
    """When the store catalog was last read into this database. Reads only."""

    __tablename__ = "catalog_sync"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    refreshed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    product_count: Mapped[int] = mapped_column(Integer, default=0)
    detail: Mapped[str] = mapped_column(String(200), default="")


class CategoryCache(Base):
    __tablename__ = "category_cache"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    category_id: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    parent_id: Mapped[str] = mapped_column(String(64), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ProductDraft(Base):
    """A create-product payload, including dry-run previews that were not sent."""

    __tablename__ = "product_drafts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sku: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(200))
    category_id: Mapped[str] = mapped_column(String(64), default="")
    category_name: Mapped[str] = mapped_column(String(160), default="")
    price_sell_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    price_buy_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    price_compare_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    unit: Mapped[str] = mapped_column(String(24), default="Pcs")
    gst_bps: Mapped[int] = mapped_column(Integer, default=0)
    hsn: Mapped[str] = mapped_column(String(16), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    inventory_enabled: Mapped[int] = mapped_column(Integer, default=1)
    initial_units: Mapped[int] = mapped_column(Integer, default=0)
    photo_token: Mapped[str] = mapped_column(String(80), default="")
    photo_path: Mapped[str] = mapped_column(String(240), default="")
    status: Mapped[str] = mapped_column(String(20), default="dry_run")
    hyperzod_product_id: Mapped[str] = mapped_column(String(64), default="")
    payload_json: Mapped[str] = mapped_column(Text, default="")
    error: Mapped[str] = mapped_column(Text, default="")
    bill_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StockMovement(Base):
    __tablename__ = "stock_movements"
    __table_args__ = (UniqueConstraint("idempotency_key", name="uq_stock_movement"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bill_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_bills.id"), nullable=True, index=True)
    line_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_lines.id"), nullable=True, index=True)
    product_id: Mapped[str] = mapped_column(String(64), index=True)
    sku: Mapped[str] = mapped_column(String(64), default="")
    product_name: Mapped[str] = mapped_column(String(200), default="")
    warehouse_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    city: Mapped[str] = mapped_column(String(60), default="")
    kind: Mapped[str] = mapped_column(String(20))
    qty_milli: Mapped[int] = mapped_column(Integer, default=0)
    requested_units: Mapped[int] = mapped_column(Integer, default=0)
    applied_units: Mapped[int] = mapped_column(Integer, default=0)
    book_units: Mapped[int] = mapped_column(Integer, default=0)
    rate_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    godown_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    sellable: Mapped[int] = mapped_column(Integer, default=1)
    stock_before: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_intended: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stock_after: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    detail: Mapped[str] = mapped_column(Text, default="")
    idempotency_key: Mapped[str] = mapped_column(String(120))
    actor: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class SyncJob(Base):
    __tablename__ = "sync_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bill_id: Mapped[int] = mapped_column(ForeignKey("purchase_bills.id"), index=True)
    action: Mapped[str] = mapped_column(String(20), default="purchase")
    status: Mapped[str] = mapped_column(String(20), default="queued", index=True)
    attempt: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    last_error: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SyncLock(Base):
    __tablename__ = "sync_locks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    key: Mapped[str] = mapped_column(String(80), unique=True)
    owner: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    actor: Mapped[str] = mapped_column(String(80), default="")
    action: Mapped[str] = mapped_column(String(40), index=True)
    entity: Mapped[str] = mapped_column(String(40), default="")
    entity_id: Mapped[str] = mapped_column(String(40), default="")
    before_json: Mapped[str] = mapped_column(Text, default="")
    after_json: Mapped[str] = mapped_column(Text, default="")
    detail: Mapped[str] = mapped_column(Text, default="")


class BillAttachment(Base):
    __tablename__ = "bill_attachments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bill_id: Mapped[int] = mapped_column(ForeignKey("purchase_bills.id"), index=True)
    original_name: Mapped[str] = mapped_column(String(180), default="")
    stored_name: Mapped[str] = mapped_column(String(80))
    content_type: Mapped[str] = mapped_column(String(80), default="")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Godown(Base):
    __tablename__ = "godowns"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    code: Mapped[str] = mapped_column(String(16), default="")
    city: Mapped[str] = mapped_column(String(60), default="Lucknow")
    sellable: Mapped[int] = mapped_column(Integer, default=1)
    active: Mapped[int] = mapped_column(Integer, default=1)


class VoucherSeries(Base):
    __tablename__ = "voucher_series"
    __table_args__ = (UniqueConstraint("series", "financial_year", name="uq_voucher_series"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    series: Mapped[str] = mapped_column(String(8))
    financial_year: Mapped[str] = mapped_column(String(9))
    last_number: Mapped[int] = mapped_column(Integer, default=0)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"))
    godown_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    order_date: Mapped[date] = mapped_column(Date, index=True)
    expected_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="open")
    notes: Mapped[str] = mapped_column(Text, default="")
    taxable_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    tax_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    grand_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    created_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PurchaseOrderLine(Base):
    __tablename__ = "purchase_order_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    product_id: Mapped[str] = mapped_column(String(64), default="")
    sku: Mapped[str] = mapped_column(String(64), default="")
    description: Mapped[str] = mapped_column(String(300), default="")
    hsn: Mapped[str] = mapped_column(String(16), default="")
    unit: Mapped[str] = mapped_column(String(24), default="piece")
    qty_milli: Mapped[int] = mapped_column(Integer, default=0)
    received_milli: Mapped[int] = mapped_column(Integer, default=0)
    rate_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    gst_bps: Mapped[int] = mapped_column(Integer, default=1800)


class GoodsReceipt(Base):
    __tablename__ = "goods_receipts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    order_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_orders.id"), nullable=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"))
    godown_id: Mapped[int] = mapped_column(ForeignKey("godowns.id"))
    receipt_date: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(16), default="draft")
    stock_effect: Mapped[str] = mapped_column(String(16), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GoodsReceiptLine(Base):
    __tablename__ = "goods_receipt_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    receipt_id: Mapped[int] = mapped_column(ForeignKey("goods_receipts.id"), index=True)
    order_line_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    product_id: Mapped[str] = mapped_column(String(64), default="")
    sku: Mapped[str] = mapped_column(String(64), default="")
    description: Mapped[str] = mapped_column(String(300), default="")
    hsn: Mapped[str] = mapped_column(String(16), default="")
    unit: Mapped[str] = mapped_column(String(24), default="piece")
    qty_milli: Mapped[int] = mapped_column(Integer, default=0)
    rate_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    gst_bps: Mapped[int] = mapped_column(Integer, default=1800)


class DebitNote(Base):
    __tablename__ = "debit_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    bill_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"))
    godown_id: Mapped[int] = mapped_column(ForeignKey("godowns.id"))
    note_date: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(16), default="draft")
    reason: Mapped[str] = mapped_column(String(200), default="")
    taxable_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    tax_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    grand_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    sync_status: Mapped[str] = mapped_column(String(20), default="none")
    sync_detail: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class DebitNoteLine(Base):
    __tablename__ = "debit_note_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    note_id: Mapped[int] = mapped_column(ForeignKey("debit_notes.id"), index=True)
    product_id: Mapped[str] = mapped_column(String(64), default="")
    sku: Mapped[str] = mapped_column(String(64), default="")
    description: Mapped[str] = mapped_column(String(300), default="")
    hsn: Mapped[str] = mapped_column(String(16), default="")
    unit: Mapped[str] = mapped_column(String(24), default="piece")
    qty_milli: Mapped[int] = mapped_column(Integer, default=0)
    rate_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    gst_bps: Mapped[int] = mapped_column(Integer, default=1800)
    taxable_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    tax_paise: Mapped[int] = mapped_column(BigInteger, default=0)


class MoneyAccount(Base):
    __tablename__ = "money_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(12))
    active: Mapped[int] = mapped_column(Integer, default=1)


class SupplierPayment(Base):
    __tablename__ = "supplier_payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("money_accounts.id"))
    pay_date: Mapped[date] = mapped_column(Date, index=True)
    mode: Mapped[str] = mapped_column(String(16))
    reference: Mapped[str] = mapped_column(String(80), default="")
    amount_paise: Mapped[int] = mapped_column(BigInteger)
    allocated_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    created_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PaymentAllocation(Base):
    __tablename__ = "payment_allocations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    payment_id: Mapped[int] = mapped_column(ForeignKey("supplier_payments.id"), index=True)
    bill_id: Mapped[int] = mapped_column(ForeignKey("purchase_bills.id"), index=True)
    amount_paise: Mapped[int] = mapped_column(BigInteger)


class StockTransfer(Base):
    __tablename__ = "stock_transfers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    from_godown_id: Mapped[int] = mapped_column(ForeignKey("godowns.id"))
    to_godown_id: Mapped[int] = mapped_column(ForeignKey("godowns.id"))
    product_id: Mapped[str] = mapped_column(String(64), index=True)
    sku: Mapped[str] = mapped_column(String(64), default="")
    description: Mapped[str] = mapped_column(String(200), default="")
    qty_milli: Mapped[int] = mapped_column(Integer, default=0)
    transfer_date: Mapped[date] = mapped_column(Date, index=True)
    sync_status: Mapped[str] = mapped_column(String(20), default="none")
    sync_detail: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StockAdjustment(Base):
    __tablename__ = "stock_adjustments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    voucher_no: Mapped[str] = mapped_column(String(40), default="")
    godown_id: Mapped[int] = mapped_column(ForeignKey("godowns.id"))
    product_id: Mapped[str] = mapped_column(String(64), index=True)
    sku: Mapped[str] = mapped_column(String(64), default="")
    description: Mapped[str] = mapped_column(String(200), default="")
    book_milli: Mapped[int] = mapped_column(Integer, default=0)
    counted_milli: Mapped[int] = mapped_column(Integer, default=0)
    delta_milli: Mapped[int] = mapped_column(Integer, default=0)
    reason: Mapped[str] = mapped_column(String(200))
    adjust_date: Mapped[date] = mapped_column(Date, index=True)
    sync_status: Mapped[str] = mapped_column(String(20), default="none")
    created_by: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ItemUnit(Base):
    __tablename__ = "item_units"
    __table_args__ = (UniqueConstraint("product_id", "unit", name="uq_item_unit"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[str] = mapped_column(String(64), index=True)
    unit: Mapped[str] = mapped_column(String(24))
    to_base: Mapped[int] = mapped_column(Integer, default=1000)


class StockLayer(Base):
    __tablename__ = "stock_layers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[str] = mapped_column(String(64), index=True)
    godown_id: Mapped[int] = mapped_column(Integer, index=True)
    qty_left: Mapped[int] = mapped_column(Integer, default=0)
    rate_paise: Mapped[int] = mapped_column(BigInteger, default=0)


class Gstr2bRow(Base):
    __tablename__ = "gstr2b_rows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    gstin: Mapped[str] = mapped_column(String(20), index=True)
    invoice_no: Mapped[str] = mapped_column(String(60))
    invoice_date: Mapped[str] = mapped_column(String(20), default="")
    taxable_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    tax_paise: Mapped[int] = mapped_column(BigInteger, default=0)
    status: Mapped[str] = mapped_column(String(20), default="missing")
    detail: Mapped[str] = mapped_column(String(200), default="")
    imported_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StaffUser(Base):
    __tablename__ = "staff_users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    login_key: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    role: Mapped[str] = mapped_column(String(20), default="warehouse")
    city: Mapped[str] = mapped_column(String(60), default="")
    password_hash: Mapped[str] = mapped_column(String(200), default="")
    active: Mapped[int] = mapped_column(Integer, default=1)
    must_change_password: Mapped[int] = mapped_column(Integer, default=1)
    session_epoch: Mapped[int] = mapped_column(Integer, default=0)
    totp_secret: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StaffGodown(Base):
    __tablename__ = "staff_godowns"
    __table_args__ = (UniqueConstraint("staff_id", "godown_id", name="uq_staff_godown"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey("staff_users.id"), index=True)
    godown_id: Mapped[int] = mapped_column(ForeignKey("godowns.id"), index=True)


class QuoteRequest(Base):
    """A bulk-price lead. Practice-shop rows are always marked test. Nothing is sent."""

    __tablename__ = "quote_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    public_id: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    city_slug: Mapped[str] = mapped_column(String(40), default="")
    name: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str] = mapped_column(String(20), default="")
    pincode: Mapped[str] = mapped_column(String(6), default="")
    items_text: Mapped[str] = mapped_column(Text, default="")
    original_name: Mapped[str] = mapped_column(String(200), default="")
    stored_name: Mapped[str] = mapped_column(String(80), default="")
    status: Mapped[str] = mapped_column(String(16), default="new")
    is_test: Mapped[int] = mapped_column(Integer, default=1)
    source: Mapped[str] = mapped_column(String(20), default="try")
    outside_area: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class LoginEvent(Base):
    __tablename__ = "login_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    login_id: Mapped[str] = mapped_column(String(40), default="", index=True)
    success: Mapped[int] = mapped_column(Integer, default=0)
    detail: Mapped[str] = mapped_column(String(200), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")

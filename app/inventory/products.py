"""Create Hyperzod products from a supplier line. Dry-run stores the payload only."""

from __future__ import annotations

import json
import secrets

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.dates import utcnow
from app.inventory.hyperzod import HyperzodError, HyperzodStock, build_create_payload, product_id_of
from app.inventory.math import item_key, next_sku, parse_bps, parse_paise, parse_qty_milli, units_for_stock
from app.inventory.sync import audit
from app.models import CatalogProduct, CatalogSync, CategoryCache, ProductDraft, PurchaseBill, PurchaseLine, SupplierItemMap
from app.money import from_paise


class ProductError(Exception):
    pass


def remember_mapping(session: Session, supplier_id: int, description: str, product_id: str, sku: str, name: str, hsn: str) -> None:
    key = item_key(description)
    if not key or not product_id:
        return
    row = session.scalar(
        select(SupplierItemMap).where(SupplierItemMap.supplier_id == supplier_id, SupplierItemMap.item_key == key)
    )
    if row is None:
        row = SupplierItemMap(supplier_id=supplier_id, item_key=key, product_id=product_id)
        session.add(row)
    row.sample_text = description[:300]
    row.product_id = product_id
    row.sku = sku
    row.product_name = name
    row.hsn = hsn
    row.updated_at = utcnow()


def suggest_mapping(session: Session, supplier_id: int, description: str) -> SupplierItemMap | None:
    key = item_key(description)
    if not key:
        return None
    return session.scalar(
        select(SupplierItemMap).where(SupplierItemMap.supplier_id == supplier_id, SupplierItemMap.item_key == key)
    )


def _known_skus(session: Session, client: HyperzodStock) -> list[str]:
    skus = [sku for sku in session.scalars(select(CatalogProduct.sku)).all() if sku]
    skus.extend(sku for sku in session.scalars(select(ProductDraft.sku)).all() if sku)
    if client.configured():
        try:
            skus.extend(item.sku for item in client.list_products() if item.sku)
        except HyperzodError:
            pass
    return skus


def _duplicate(session: Session, client: HyperzodStock, name: str, sku: str) -> CatalogProduct | None:
    wanted_name = " ".join(name.lower().split())
    wanted_sku = sku.strip().lower()
    rows = session.scalars(select(CatalogProduct).where(CatalogProduct.active == 1)).all()
    for row in rows:
        if wanted_sku and row.sku.strip().lower() == wanted_sku:
            return row
        if wanted_name and " ".join(row.name.lower().split()) == wanted_name:
            return row
    if client.configured():
        try:
            for item in client.list_products():
                if wanted_sku and item.sku.strip().lower() == wanted_sku:
                    return _upsert_catalog(session, item.product_id, item.sku, item.name, item.unit, item)
                if wanted_name and " ".join(item.name.lower().split()) == wanted_name:
                    return _upsert_catalog(session, item.product_id, item.sku, item.name, item.unit, item)
        except HyperzodError:
            pass
    return None


def _upsert_catalog(session, product_id, sku, name, unit, item=None, **extra) -> CatalogProduct:
    row = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    if row is None:
        row = CatalogProduct(product_id=product_id)
        session.add(row)
    row.sku = sku or row.sku
    row.name = name or row.name
    row.unit = unit or row.unit or "Pcs"
    row.active = 1
    row.updated_at = utcnow()
    if item is not None:
        if item.price_sell is not None:
            row.price_sell_paise = int(round(item.price_sell * 100))
        if item.price_buy is not None:
            row.price_buy_paise = int(round(item.price_buy * 100))
        if item.price_compare is not None:
            row.price_compare_paise = int(round(item.price_compare * 100))
        if item.gst_percent is not None:
            row.gst_bps = int(round(item.gst_percent * 100))
        if item.inventory_enabled is not None:
            row.inventory_enabled = 1 if item.inventory_enabled else 0
        if item.stock_count is not None:
            row.stock_count = item.stock_count
            row.stock_read_at = utcnow()
        if item.hsn:
            row.hsn = item.hsn
        if item.category_ids:
            row.category_id = item.category_ids[0]
        if getattr(item, "image_url", ""):
            row.image_url = str(item.image_url)[:400]
        if getattr(item, "description_html", ""):
            row.description_html = str(item.description_html)
        images = getattr(item, "images", None)
        if images:
            row.images_json = json.dumps(images)
            cover = next((item for item in images if item.get("is_cover")), images[0])
            row.image_url = str(cover.get("thumb_url") or cover.get("file_url") or "")[:400]
    for key, value in extra.items():
        if hasattr(row, key) and key != "reorder_level":
            setattr(row, key, value)
    session.flush()
    return row


def create_product(
    session: Session,
    client: HyperzodStock,
    settings: Settings,
    *,
    name: str,
    category_id: str,
    price_sell: str,
    price_buy: str,
    price_compare: str,
    unit: str,
    gst: str,
    hsn: str,
    description: str,
    initial_qty: str,
    inventory: bool,
    actor: str,
    image_url: str = "",
    photo_token: str = "",
    photo_path: str = "",
    bill_id: int | None = None,
    sku: str = "",
) -> ProductDraft:
    clean_name = " ".join((name or "").split()).strip()
    if not clean_name:
        raise ProductError("Product name is required.")
    if not category_id:
        raise ProductError("Pick a category.")
    sell_paise = parse_paise(price_sell or "0")
    buy_paise = parse_paise(price_buy or "0")
    compare_paise = parse_paise(price_compare) if str(price_compare or "").strip() else None
    gst_bps = parse_bps(gst or "0")
    qty_text = str(initial_qty or "").strip()
    qty_units = units_for_stock(parse_qty_milli(qty_text)) if qty_text not in {"", "0"} else 0
    chosen_sku = (sku or "").strip().upper() or next_sku(_known_skus(session, client))
    duplicate = _duplicate(session, client, clean_name, chosen_sku)
    if duplicate:
        raise ProductError(f"Already in the catalog: {duplicate.name} ({duplicate.sku or duplicate.product_id}). Link that product instead.")
    category = session.scalar(select(CategoryCache).where(CategoryCache.category_id == category_id))
    sell = float(from_paise(sell_paise))
    buy = float(from_paise(buy_paise))
    compare = None if compare_paise is None else float(from_paise(compare_paise))
    payload = build_create_payload(
        merchant_id=settings.hyperzod_merchant_id,
        name=clean_name,
        sku=chosen_sku,
        category_id=category_id,
        price_sell=sell,
        price_buy=buy,
        price_compare=compare,
        unit=unit or "Pcs",
        gst_percent=gst_bps / 100,
        hsn=hsn.strip(),
        description=description.strip() or clean_name,
        inventory_enabled=inventory,
        initial_stock=qty_units if inventory else 0,
        image_url=image_url,
    )
    draft = ProductDraft(
        sku=chosen_sku,
        name=clean_name,
        category_id=category_id,
        category_name=category.name if category else "",
        price_sell_paise=sell_paise,
        price_buy_paise=buy_paise,
        price_compare_paise=compare_paise,
        unit=unit or "Pcs",
        gst_bps=gst_bps,
        hsn=hsn.strip(),
        description=description.strip(),
        inventory_enabled=1 if inventory else 0,
        initial_units=qty_units if inventory else 0,
        photo_token=photo_token,
        photo_path=photo_path,
        payload_json=json.dumps(payload),
        bill_id=bill_id,
        actor=actor,
        status="dry_run",
    )
    if settings.catalog_write_dry_run or not client.configured():
        draft.hyperzod_product_id = f"pending:{chosen_sku}"
        draft.error = "" if settings.catalog_write_dry_run else "The store is not configured, so this is a preview only."
        session.add(draft)
        _upsert_catalog(
            session,
            draft.hyperzod_product_id,
            chosen_sku,
            clean_name,
            draft.unit,
        )
        row = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == draft.hyperzod_product_id))
        row.pending = 1
        row.gst_bps = gst_bps
        row.hsn = draft.hsn
        row.price_sell_paise = sell_paise
        row.price_buy_paise = buy_paise
        row.category_id = category_id
        row.inventory_enabled = draft.inventory_enabled
        audit(session, actor, "product.preview", "product", chosen_sku, None, payload, "Dry run. The product was not created on the website or app.")
        return draft

    try:
        outgoing = dict(payload)
        if settings.stock_sync_dry_run:
            outgoing.pop("product_inventory", None)
            outgoing["is_inventory_enabled"] = False
        created = client.create_product(outgoing)
    except HyperzodError as exc:
        draft.status = "failed"
        draft.error = str(exc)
        session.add(draft)
        audit(session, actor, "product.create", "product", chosen_sku, None, {"error": str(exc)}, str(exc))
        raise ProductError(str(exc)) from exc
    new_id = product_id_of(created) or str(created.get("_id") or created.get("id") or "")
    if not new_id:
        draft.status = "failed"
        draft.error = "The store did not return a product id."
        session.add(draft)
        raise ProductError(draft.error)
    draft.status = "created"
    draft.hyperzod_product_id = new_id
    session.add(draft)
    row = _upsert_catalog(session, new_id, chosen_sku, clean_name, draft.unit)
    row.pending = 0
    row.gst_bps = gst_bps
    row.hsn = draft.hsn
    row.price_sell_paise = sell_paise
    row.price_buy_paise = buy_paise
    row.price_compare_paise = compare_paise
    row.category_id = category_id
    row.inventory_enabled = 1 if inventory else 0
    if inventory:
        row.stock_count = qty_units
        row.stock_read_at = utcnow()
    audit(session, actor, "product.create", "product", new_id, None, payload, f"Created {chosen_sku}.")
    return draft


def publish_pending_lines(session, bill: PurchaseBill, client: HyperzodStock, settings: Settings, actor: str) -> None:
    """When live sync is turned on, create products that were only previewed."""
    if settings.stock_sync_dry_run or not client.configured():
        return
    for line in session.scalars(select(PurchaseLine).where(PurchaseLine.bill_id == bill.id)).all():
        if not line.product_id.startswith("pending:"):
            continue
        draft = session.scalar(select(ProductDraft).where(ProductDraft.hyperzod_product_id == line.product_id))
        if draft is None or not draft.payload_json:
            continue
        payload = json.loads(draft.payload_json)
        payload["merchant_id"] = settings.hyperzod_merchant_id
        try:
            created = client.create_product(payload)
        except HyperzodError as exc:
            draft.status = "failed"
            draft.error = str(exc)
            line.sync_status = "failed"
            line.sync_detail = str(exc)
            continue
        new_id = product_id_of(created) or str(created.get("_id") or created.get("id") or "")
        if not new_id:
            draft.status = "failed"
            draft.error = "The store did not return a product id."
            continue
        old_id = line.product_id
        draft.status = "created"
        draft.hyperzod_product_id = new_id
        line.product_id = new_id
        line.stock_seeded = 1 if draft.inventory_enabled else 0
        line.seeded_units = draft.initial_units if draft.inventory_enabled else 0
        cached = session.scalar(select(CatalogProduct).where(CatalogProduct.product_id == old_id))
        if cached:
            cached.product_id = new_id
            cached.pending = 0
            cached.stock_count = draft.initial_units if draft.inventory_enabled else cached.stock_count
        for mapping in session.scalars(select(SupplierItemMap).where(SupplierItemMap.product_id == old_id)).all():
            mapping.product_id = new_id
        audit(session, actor, "product.create", "product", new_id, {"pending": old_id}, payload, "Published a dry-run product.")


def refresh_categories(session: Session, client: HyperzodStock) -> list[CategoryCache]:
    items = client.list_categories()
    for item in items:
        row = session.scalar(select(CategoryCache).where(CategoryCache.category_id == item.category_id))
        if row is None:
            row = CategoryCache(category_id=item.category_id, name=item.name)
            session.add(row)
        row.name = item.name or row.name
        row.parent_id = item.parent_id
        row.updated_at = utcnow()
    return list(session.scalars(select(CategoryCache).order_by(CategoryCache.name)).all())


def refresh_catalog(session: Session, client: HyperzodStock) -> int:
    items = client.list_products()
    seen = set()
    for item in items:
        seen.add(item.product_id)
        row = _upsert_catalog(session, item.product_id, item.sku, item.name, item.unit, item)
        row.pending = 0
    if items:
        for row in session.scalars(select(CatalogProduct).where(CatalogProduct.pending == 0)).all():
            if row.product_id not in seen:
                row.active = 0
    sync = session.scalar(select(CatalogSync).order_by(CatalogSync.id.desc()).limit(1))
    if sync is None:
        sync = CatalogSync()
        session.add(sync)
    sync.refreshed_at = utcnow()
    sync.product_count = len(items)
    sync.detail = f"{len(items)} products read from the store."
    return len(items)


# Whole words we can look up in either script. The catalog itself is shared by every city.
_WORD_PAIRS = (
    ("cap", "कैप"),
    ("cement", "सीमेंट"),
    ("tape", "टेप"),
    ("pipe", "पाइप"),
    ("drill", "ड्रिल"),
    ("paint", "पेंट"),
    ("screw", "स्क्रू"),
    ("nail", "कील"),
    ("hammer", "हथौड़ा"),
    ("glove", "दस्ताना"),
    ("cleaner", "क्लीनर"),
    ("mirror", "शीशा"),
)


def search_needles(query: str) -> list[str]:
    text = " ".join((query or "").split()).casefold()
    if not text:
        return []
    padded = f" {text} "
    needles = {text}
    for english, hindi in _WORD_PAIRS:
        if f" {english} " in padded or f" {hindi} " in padded or text in {english, hindi}:
            needles.add(text.replace(english, hindi).replace(hindi, english))
            needles.add(english)
            needles.add(hindi)
    return [needle for needle in needles if needle]


def product_matches(name: str, sku: str, query: str, extra: str = "") -> bool:
    """Case-insensitive substring on name or SKU, plus a Hindi/English word when we know one."""
    needles = search_needles(query)
    if not needles:
        return True
    haystack = " ".join((name or "", sku or "", extra or "")).casefold()
    return any(needle.casefold() in haystack for needle in needles)


def search_products(session: Session, query: str, limit: int = 50, *, include_pending: bool = False) -> list[CatalogProduct]:
    statement = select(CatalogProduct).where(CatalogProduct.active == 1).order_by(CatalogProduct.name)
    if not include_pending:
        statement = statement.where(CatalogProduct.pending == 0)
    rows = list(session.scalars(statement).all())
    text = " ".join((query or "").split())
    if text:
        rows = [row for row in rows if product_matches(row.name, row.sku, text)]
    return rows[:limit]


def new_photo_token() -> str:
    return secrets.token_urlsafe(24)

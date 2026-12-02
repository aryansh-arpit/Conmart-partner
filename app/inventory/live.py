"""Live inventory is a cached read of the store catalog. It does not write stock."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import CatalogProduct, CatalogSync, CategoryCache, Godown, PurchaseBill, PurchaseLine, StockMovement

_BOOKED = ("dry_run", "verified", "booked", "skipped")
SORTS = ("name", "sku", "stock", "price", "rate", "category")


def latest_rates(session: Session) -> dict[str, int]:
    rows = session.execute(
        select(PurchaseLine.product_id, PurchaseLine.rate_paise, PurchaseBill.bill_date, PurchaseBill.id, PurchaseLine.id)
        .join(PurchaseBill, PurchaseBill.id == PurchaseLine.bill_id)
        .where(PurchaseBill.status == "posted", PurchaseLine.product_id != "")
        .order_by(PurchaseBill.bill_date.desc(), PurchaseBill.id.desc(), PurchaseLine.id.desc())
    ).all()
    rates: dict[str, int] = {}
    for product_id, rate, _day, _bill_id, _line_id in rows:
        if product_id not in rates:
            rates[product_id] = int(rate or 0)
    return rates


def godown_splits(session: Session, godown_ids: list[int] | None) -> dict[str, list[str]]:
    godowns = list(session.scalars(select(Godown).where(Godown.active == 1).order_by(Godown.name)).all())
    if godown_ids is not None:
        allowed = set(godown_ids)
        godowns = [row for row in godowns if row.id in allowed]
    names = {row.id: row.name for row in godowns}
    if not names:
        return {}
    totals = session.execute(
        select(StockMovement.product_id, StockMovement.godown_id, func.coalesce(func.sum(StockMovement.book_units), 0))
        .where(StockMovement.status.in_(_BOOKED), StockMovement.godown_id.in_(list(names)))
        .group_by(StockMovement.product_id, StockMovement.godown_id)
    ).all()
    grouped: dict[str, list[str]] = {}
    for product_id, godown_id, qty in totals:
        count = int(qty or 0)
        if not product_id or count == 0:
            continue
        grouped.setdefault(product_id, []).append(f"{names.get(godown_id, 'Godown')} {count}")
    return grouped


def load_inventory(
    session: Session,
    *,
    q: str = "",
    category: str = "",
    low: bool = False,
    sort: str = "name",
    godown_ids: list[int] | None = None,
) -> list[dict]:
    categories = {row.category_id: row.name for row in session.scalars(select(CategoryCache)).all()}
    rates = latest_rates(session)
    splits = godown_splits(session, godown_ids)
    text = " ".join((q or "").split()).lower()
    rows = []
    products = session.scalars(
        select(CatalogProduct).where(CatalogProduct.active == 1, CatalogProduct.pending == 0)
    ).all()
    for product in products:
        category_name = categories.get(product.category_id or "", "")
        if category and (product.category_id or "") != category:
            continue
        haystack = " ".join((product.name or "", product.sku or "", category_name)).lower()
        if text and text not in haystack:
            continue
        stock = product.stock_count
        reorder = int(product.reorder_level or 0)
        is_low = stock is not None and stock <= reorder
        if low and not is_low:
            continue
        rows.append(
            {
                "product_id": product.product_id,
                "sku": product.sku or "",
                "name": product.name or "Unnamed product",
                "category": category_name or "—",
                "category_id": product.category_id or "",
                "unit": product.unit or "",
                "price_paise": product.price_sell_paise,
                "stock": stock,
                "reorder": reorder,
                "low": is_low,
                "last_rate": rates.get(product.product_id),
                "godowns": splits.get(product.product_id) or [],
                "image_url": product.image_url or "",
                "read_at": product.stock_read_at,
            }
        )
    key = sort if sort in SORTS else "name"
    if key == "sku":
        rows.sort(key=lambda row: (row["sku"].lower(), row["name"].lower()))
    elif key == "stock":
        rows.sort(key=lambda row: (row["stock"] is None, row["stock"] if row["stock"] is not None else 0, row["name"].lower()))
    elif key == "price":
        rows.sort(key=lambda row: (row["price_paise"] is None, row["price_paise"] or 0, row["name"].lower()))
    elif key == "rate":
        rows.sort(key=lambda row: (row["last_rate"] is None, row["last_rate"] or 0, row["name"].lower()))
    elif key == "category":
        rows.sort(key=lambda row: (row["category"].lower(), row["name"].lower()))
    else:
        rows.sort(key=lambda row: row["name"].lower())
    return rows


def category_choices(session: Session) -> list[CategoryCache]:
    return list(session.scalars(select(CategoryCache).order_by(CategoryCache.name)).all())


def last_sync(session: Session) -> CatalogSync | None:
    return session.scalar(select(CatalogSync).order_by(CatalogSync.id.desc()).limit(1))

"""Read-only catalog for the practice shop.

Prices come from the desk's cached store catalog. If that cache is empty, one
public GET fills an in-memory copy. Nothing here posts to Hyperzod.
"""

from __future__ import annotations

import threading
import time
from urllib.parse import quote

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CatalogProduct, CategoryCache

_LOCK = threading.Lock()
_MEMORY: dict = {"at": 0.0, "products": []}
_TTL = 900


def _row(product: CatalogProduct, category: str) -> dict:
    return {
        "id": product.product_id,
        "sku": product.sku or "",
        "name": product.name or "Unnamed product",
        "price_paise": int(product.price_sell_paise or 0),
        "compare_paise": int(product.price_compare_paise or 0),
        "category": category or "Materials",
        "category_id": product.category_id or "",
        "image": product.image_url or "",
        "summary": (product.description_html or "").replace("<", " ")[:280],
    }


def _from_database(session: Session) -> list[dict]:
    names = {row.category_id: row.name for row in session.scalars(select(CategoryCache)).all()}
    products = session.scalars(
        select(CatalogProduct).where(CatalogProduct.active == 1, CatalogProduct.pending == 0, CatalogProduct.store_visible == 1)
    ).all()
    return [_row(product, names.get(product.category_id or "", "")) for product in products if (product.price_sell_paise or 0) > 0]


def _public_get(settings) -> list[dict]:
    base = (settings.hyperzod_api_base or "https://api.hyperzod.app").rstrip("/")
    headers = {"accept": "application/json", "x-tenant": "conmart.hyperzod.me"}
    products: list[dict] = []
    with httpx.Client(timeout=20.0) as client:
        first = client.get(f"{base}/store/v1/catalog/products", params={"page": 1, "per_page": 100}, headers=headers)
        first.raise_for_status()
        body = first.json().get("data") or {}
        pages = int(body.get("last_page") or 1)
        batches = [body.get("data") or []]
        for page in range(2, min(pages, 8) + 1):
            nxt = client.get(f"{base}/store/v1/catalog/products", params={"page": page, "per_page": 100}, headers=headers)
            nxt.raise_for_status()
            batches.append((nxt.json().get("data") or {}).get("data") or [])
        cats = client.get(
            f"{base}/store/v1/catalog/productCategories",
            params={"merchant_id": settings.hyperzod_merchant_id},
            headers=headers,
        )
        names = {}
        if cats.status_code == 200:
            for category in cats.json().get("data") or []:
                cid = category.get("_id") or category.get("id") or ""
                names[cid] = category.get("name") or "Materials"
    for batch in batches:
        for item in batch:
            if item.get("status") is False:
                continue
            price = int(round(float((item.get("product_pricing") or {}).get("price_sell") or 0) * 100))
            if price <= 0:
                continue
            images = item.get("product_images") or []
            image = ""
            if images:
                image = images[0].get("file_url") or images[0].get("thumb_url") or ""
            category_ids = item.get("product_category") or []
            category_id = category_ids[0] if category_ids else ""
            products.append(
                {
                    "id": item.get("_id") or item.get("id") or "",
                    "sku": item.get("sku") or "",
                    "name": item.get("name") or "Unnamed product",
                    "price_paise": price,
                    "compare_paise": int(round(float((item.get("product_pricing") or {}).get("price_sell_compare") or 0) * 100)),
                    "category": names.get(category_id, "Materials"),
                    "category_id": category_id,
                    "image": image,
                    "summary": "",
                }
            )
    return [row for row in products if row["id"]]


def products(session: Session, settings) -> list[dict]:
    cached = _from_database(session)
    if cached:
        return cached
    now = time.time()
    with _LOCK:
        if _MEMORY["products"] and now - _MEMORY["at"] < _TTL:
            return list(_MEMORY["products"])
        try:
            loaded = _public_get(settings)
        except httpx.HTTPError:
            loaded = []
        _MEMORY["at"] = now
        _MEMORY["products"] = loaded
        return list(loaded)


def by_id(session: Session, settings, product_id: str) -> dict | None:
    for product in products(session, settings):
        if product["id"] == product_id:
            return product
    return None


def categories(rows: list[dict]) -> list[dict]:
    grouped: dict[str, dict] = {}
    for row in rows:
        key = row["category"] or "Materials"
        bucket = grouped.setdefault(key, {"name": key, "href": quote(key, safe=""), "count": 0})
        bucket["count"] += 1
    return sorted(grouped.values(), key=lambda item: item["name"].lower())

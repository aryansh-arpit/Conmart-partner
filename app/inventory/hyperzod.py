"""Hyperzod catalog and stock.

Verified live (read-only) against Conmart:

- Headers that work: `x-api-key`, `x-tenant: 9055`, `Accept: application/json`.
- Product list is Laravel-paginated at `/merchant/v1/catalog/product/list`.
- Current stock is `product_inventory` on `/merchant/v1/catalog/product/view`
  (an integer such as 370).
- Writes use `/merchant/v1/catalog/product/stock/updateCountBulk` with an
  absolute `stock_count`, at most 200 rows. That write is not sent while
  `STOCK_SYNC_DRY_RUN` is on.

Bearer auth is available via `HYPERZOD_AUTH_MODE=bearer` for the stock and
catalog calls. Coupon sync keeps its own `X-API-KEY` client.
"""

from __future__ import annotations

import copy
import logging
from dataclasses import dataclass, field

import httpx

from app.config import Settings

log = logging.getLogger("conmart.inventory")

LIST_PATH = "/merchant/v1/catalog/product/list"
VIEW_PATH = "/merchant/v1/catalog/product/view"
UPDATE_PATH = "/merchant/v1/catalog/product/stock/updateCountBulk"
UPDATE_PRODUCT_PATH = "/merchant/v1/catalog/product/update"
DELETE_PATH = "/merchant/v1/catalog/product/delete"
STATUS_PATH = "/merchant/v1/catalog/product/status"
CREATE_PATH = "/merchant/v1/catalog/product/create"
UPLOAD_PATH = "/upload"
CATEGORY_PATH = "/merchant/v1/catalog/product-category/list"
STORE_CATEGORY_PATH = "/store/v1/catalog/productCategories"
BATCH_LIMIT = 200


class HyperzodError(Exception):
    pass


@dataclass
class CatalogItem:
    product_id: str
    sku: str
    name: str
    unit: str
    price_sell: float | None
    price_buy: float | None
    price_compare: float | None
    gst_percent: float | None
    inventory_enabled: bool | None
    in_stock: bool | None
    stock_count: int | None
    category_ids: list[str] = field(default_factory=list)
    hsn: str = ""
    image_url: str = ""
    images: list[dict] = field(default_factory=list)
    description_html: str = ""


@dataclass
class CategoryItem:
    category_id: str
    name: str
    parent_id: str = ""


@dataclass
class WriteResult:
    applied: list[str]
    failed: list[str]
    error: str = ""


def product_name(row: dict) -> str:
    translations = row.get("language_translation") or []
    english = ""
    fallback = ""
    if isinstance(translations, list):
        for item in translations:
            if not isinstance(item, dict) or item.get("key") != "name":
                continue
            value = str(item.get("value") or "").strip()
            if not value:
                continue
            if str(item.get("locale") or "").lower() == "en" and not english:
                english = value
            elif not fallback:
                fallback = value
    return english or fallback or str(row.get("name") or "").strip() or "Unnamed product"


def product_id_of(row: dict) -> str:
    return str(row.get("_id") or row.get("product_id") or row.get("id") or "").strip()


def parse_stock_count(row: dict) -> int | None:
    """`product_inventory` is the live count. Missing means unknown, never zero."""
    if "product_inventory" not in row:
        return None
    inventory = row.get("product_inventory")
    if inventory is None or isinstance(inventory, bool):
        return None
    if isinstance(inventory, dict):
        for key in ("stock_count", "count", "quantity", "stock", "available"):
            if inventory.get(key) is not None and not isinstance(inventory.get(key), bool):
                return _as_int(inventory.get(key))
        return None
    return _as_int(inventory)


def _as_int(value) -> int | None:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def _as_float(value) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _hsn_of(row: dict) -> str:
    if row.get("hsn"):
        return str(row.get("hsn")).strip()
    meta = row.get("meta")
    if isinstance(meta, list):
        for item in meta:
            if isinstance(item, dict) and str(item.get("key") or "").lower() == "hsn":
                return str(item.get("value") or "").strip()
    if isinstance(meta, dict) and meta.get("hsn"):
        return str(meta.get("hsn")).strip()
    return ""


def image_entries(row: dict) -> list[dict]:
    images = row.get("product_images") or row.get("images") or []
    if isinstance(images, str) and images.strip():
        url = images.strip()
        return [{"file_url": url, "thumb_url": url, "is_cover": True}]
    if isinstance(images, dict):
        images = [images]
    if not isinstance(images, list):
        return []
    entries = []
    for image in images:
        if isinstance(image, str) and image.strip():
            url = image.strip()
            entries.append({"file_url": url, "thumb_url": url, "is_cover": False})
            continue
        if not isinstance(image, dict):
            continue
        file_url = str(image.get("file_url") or image.get("url") or "").strip()
        thumb = str(image.get("thumb_url") or image.get("thumbnail") or file_url).strip()
        if not file_url and not thumb:
            continue
        entries.append({"file_url": file_url or thumb, "thumb_url": thumb or file_url, "is_cover": bool(image.get("is_cover"))})
    if entries and not any(item["is_cover"] for item in entries):
        entries[0]["is_cover"] = True
    return entries


def _upload_urls(payload: dict) -> dict:
    data = payload.get("data", payload) if isinstance(payload, dict) else {}
    if isinstance(data, dict) and isinstance(data.get("data"), dict):
        data = data["data"]
    if isinstance(data, list) and data:
        data = data[0]
    if not isinstance(data, dict):
        data = {}
    file_url = str(data.get("file_url") or data.get("url") or data.get("path") or "").strip()
    thumb = str(data.get("thumb_url") or data.get("thumbnail") or file_url).strip()
    if not file_url:
        raise HyperzodError("The store did not return an image address.")
    return {"file_url": file_url, "thumb_url": thumb or file_url}


def _description_html(row: dict) -> str:
    for item in row.get("language_translation") or []:
        if isinstance(item, dict) and item.get("key") == "description" and item.get("value"):
            return str(item.get("value"))
    return str(row.get("description") or "")


def image_url_of(row: dict) -> str:
    images = row.get("product_images") or row.get("images") or []
    if isinstance(images, str):
        return images.strip()
    if isinstance(images, dict):
        images = [images]
    if not isinstance(images, list):
        return ""
    chosen = None
    for image in images:
        if isinstance(image, str) and image.strip():
            return image.strip()
        if isinstance(image, dict) and image.get("is_cover"):
            chosen = image
            break
    if chosen is None:
        for image in images:
            if isinstance(image, dict):
                chosen = image
                break
    if not isinstance(chosen, dict):
        return ""
    return str(chosen.get("thumb_url") or chosen.get("thumbnail") or chosen.get("file_url") or chosen.get("url") or "").strip()


def parse_product(row: dict) -> CatalogItem | None:
    if not isinstance(row, dict):
        return None
    product_id = product_id_of(row)
    if not product_id:
        return None
    pricing = row.get("product_pricing") if isinstance(row.get("product_pricing"), dict) else {}
    unit = str(pricing.get("unit") or row.get("unit") or "Pcs").strip() or "Pcs"
    categories = row.get("product_category") or []
    if not isinstance(categories, list):
        categories = []
    enabled = row.get("is_inventory_enabled")
    in_stock = row.get("in_stock")
    return CatalogItem(
        product_id=product_id,
        sku=str(row.get("sku") or "").strip(),
        name=product_name(row),
        unit=unit,
        price_sell=_as_float(pricing.get("price_sell") if pricing else row.get("price")),
        price_buy=_as_float(pricing.get("price_buy")),
        price_compare=_as_float(pricing.get("price_sell_compare")),
        gst_percent=_as_float(pricing.get("tax") if pricing.get("tax") is not None else row.get("tax")),
        inventory_enabled=None if enabled is None else bool(enabled),
        in_stock=None if in_stock is None else bool(in_stock),
        stock_count=parse_stock_count(row),
        category_ids=[str(item) for item in categories if item],
        hsn=_hsn_of(row),
        image_url=image_url_of(row),
        images=image_entries(row),
        description_html=_description_html(row),
    )


def parse_category(row: dict) -> CategoryItem | None:
    if not isinstance(row, dict):
        return None
    category_id = str(row.get("category_id") or row.get("_id") or row.get("id") or "").strip()
    if not category_id:
        return None
    return CategoryItem(
        category_id=category_id,
        name=product_name(row) if not row.get("name") else str(row.get("name") or product_name(row)),
        parent_id=str(row.get("parent_id") or "").strip(),
    )


def unwrap_object(payload) -> dict:
    if not isinstance(payload, dict):
        return {}
    data = payload.get("data", payload)
    if isinstance(data, dict):
        inner = data.get("data")
        if isinstance(inner, dict) and any(key in inner for key in ("_id", "id", "product_id", "product_inventory", "sku")):
            return inner
        for key in ("product", "item"):
            if isinstance(data.get(key), dict):
                return data[key]
        return data
    return {}


def page_rows(payload) -> tuple[list, dict]:
    if not isinstance(payload, dict):
        return [], {}
    data = payload.get("data", payload)
    if isinstance(data, dict) and isinstance(data.get("data"), list):
        return data["data"], data
    if isinstance(data, list):
        return data, {}
    if isinstance(data, dict):
        for key in ("products", "items", "categories"):
            if isinstance(data.get(key), list):
                return data[key], data
    return [], {}


def build_create_payload(
    *,
    merchant_id: str,
    name: str,
    sku: str,
    category_id: str,
    price_sell: float,
    price_buy: float,
    price_compare: float | None,
    unit: str,
    gst_percent: float,
    hsn: str,
    description: str,
    inventory_enabled: bool,
    initial_stock: int,
    image_url: str = "",
) -> dict:
    sell = round(float(price_sell), 2)
    buy = round(float(price_buy), 2)
    profit = round(sell - buy, 2)
    margin = round((profit / sell) * 100, 2) if sell else 0
    body = {
        "merchant_id": merchant_id,
        "sku": sku,
        "language_translation": [
            {"key": "name", "locale": "en", "value": name},
            {"key": "description", "locale": "en", "value": description or name},
        ],
        "product_category": [category_id],
        "product_pricing": {
            "type": "flat",
            "price_buy": buy,
            "price_sell": sell,
            "price_sell_compare": None if price_compare is None else round(float(price_compare), 2),
            "profit": profit,
            "margin": margin,
            "is_tax_chargaeble": gst_percent > 0,
            "tax": gst_percent,
            "unit": unit or "Pcs",
        },
        "sort_order": 1,
        "is_featured": False,
        "status": True,
        "is_quantity_enabled": False,
        "is_inventory_enabled": bool(inventory_enabled),
        "has_product_options": False,
    }
    if inventory_enabled:
        body["product_inventory"] = int(initial_stock)
    if hsn:
        body["meta"] = [{"key": "hsn", "value": hsn}]
        body["hsn"] = hsn
    if image_url:
        body["product_images"] = [{"file_url": image_url, "is_cover": True, "thumb_url": image_url}]
    return body


# Fields POST /merchant/v1/catalog/product/update accepts. Anything else on the
# view (created_at, price_formatted, taxonomy) is left off the write.
_UPDATE_FIELDS = (
    "sku",
    "language_translation",
    "product_category",
    "category_sort",
    "product_pricing",
    "sort_order",
    "is_featured",
    "status",
    "is_quantity_enabled",
    "product_quantity",
    "is_inventory_enabled",
    "product_inventory",
    "has_product_options",
    "product_options",
    "product_labels",
    "product_tags",
    "product_images",
    "id",
    "is_dummy",
    "import_id",
    "models_3d",
    "meta",
    "product_instruction_enabled",
    "product_instruction_required",
    "measurements",
)


def pricing_for_update(current: dict, unit: str = "Pcs") -> dict:
    """Copy pricing as stored. Fill only required keys that the product lacks.

    price_sell, price_buy, profit, margin, and tax stay as they are when the
    store already has them.
    """
    raw = current.get("product_pricing") if isinstance(current.get("product_pricing"), dict) else {}
    pricing = copy.deepcopy(raw)
    sell = pricing.get("price_sell")
    if sell is None and pricing.get("price") is not None:
        sell = pricing.get("price")
        pricing["price_sell"] = sell
    if pricing.get("price_buy") is None:
        pricing["price_buy"] = sell if sell is not None else 0
    if pricing.get("profit") is None:
        known = sell if sell is not None else 0
        pricing["profit"] = round(float(known) - float(pricing.get("price_buy") or 0), 2)
    if pricing.get("margin") is None:
        known = float(sell or 0)
        profit = float(pricing.get("profit") or 0)
        pricing["margin"] = round((profit / known) * 100, 2) if known else 0
    if not str(pricing.get("type") or "").strip():
        pricing["type"] = "flat"
    if pricing.get("is_tax_chargaeble") is None:
        pricing["is_tax_chargaeble"] = bool(pricing.get("tax"))
    if "unit" not in pricing:
        pricing["unit"] = (unit or "Pcs").strip() or "Pcs"
    return pricing


def product_update_body(
    current: dict,
    *,
    description_html: str | None = None,
    images: list | None = None,
    changes: dict | None = None,
) -> dict:
    """Start from the fetched product and change only the description or images."""
    if not isinstance(current, dict) or not current:
        raise HyperzodError("The store did not return this product, so it was not updated.")
    body = {}
    for key in _UPDATE_FIELDS:
        if key in current and current[key] is not None:
            body[key] = copy.deepcopy(current[key])
    body["id"] = product_id_of(current) or body.get("id") or ""
    body["sku"] = str(current.get("sku") or "")
    body["language_translation"] = _translation_rows(current, description_html)
    body["product_category"] = _category_ids(current)
    body["product_pricing"] = pricing_for_update(current)
    body["sort_order"] = int(current.get("sort_order") or 0) if current.get("sort_order") is not None else 1
    body["is_featured"] = bool(current.get("is_featured"))
    body["status"] = True if "status" not in current or current.get("status") is None else bool(current.get("status"))
    body["is_quantity_enabled"] = bool(current.get("is_quantity_enabled"))
    body["is_inventory_enabled"] = bool(current.get("is_inventory_enabled"))
    body["has_product_options"] = bool(current.get("has_product_options"))
    if body["is_quantity_enabled"]:
        quantity = current.get("product_quantity") if isinstance(current.get("product_quantity"), dict) else {}
        body["product_quantity"] = copy.deepcopy(quantity)
        if quantity.get("min_quantity") is None or quantity.get("max_quantity") is None:
            raise HyperzodError("The store did not return the quantity limits, so the product was not updated.")
    elif isinstance(current.get("product_quantity"), dict):
        body["product_quantity"] = copy.deepcopy(current["product_quantity"])
    if body["is_inventory_enabled"] or "product_inventory" in current:
        count = parse_stock_count(current)
        if body["is_inventory_enabled"] and count is None:
            raise HyperzodError("The store did not return the stock count, so the product was not updated.")
        if count is not None:
            body["product_inventory"] = count
    if images is not None:
        body["product_images"] = [
            {
                "file_url": item["file_url"],
                "thumb_url": item.get("thumb_url") or item["file_url"],
                "is_cover": bool(item.get("is_cover")),
            }
            for item in images
            if isinstance(item, dict) and item.get("file_url")
        ]
    if changes:
        _apply_changes(body, changes)
    return body


def _apply_changes(body: dict, changes: dict) -> None:
    """Overwrite only the keys the desk edited. Everything else stays from the fetch."""
    if changes.get("sku"):
        body["sku"] = str(changes["sku"]).strip()
    if changes.get("name"):
        rows = body.setdefault("language_translation", [])
        renamed = False
        for row in rows:
            if isinstance(row, dict) and row.get("key") == "name":
                row["value"] = changes["name"]
                renamed = True
        if not renamed:
            rows.insert(0, {"key": "name", "locale": "en", "value": changes["name"]})
    pricing = dict(body.get("product_pricing") or {})
    touched_price = False
    for key in ("price_sell", "price_buy", "unit", "tax"):
        if key in changes and changes[key] is not None:
            pricing[key] = changes[key]
            touched_price = key in {"price_sell", "price_buy"}
    if "price_sell_compare" in changes:
        pricing["price_sell_compare"] = changes["price_sell_compare"]
    if touched_price:
        sell = float(pricing.get("price_sell") or 0)
        buy = float(pricing.get("price_buy") or 0)
        pricing["profit"] = round(sell - buy, 2)
        pricing["margin"] = round((pricing["profit"] / sell) * 100, 2) if sell else 0
    if pricing:
        body["product_pricing"] = pricing
    if changes.get("category_ids"):
        body["product_category"] = [str(item) for item in changes["category_ids"] if str(item).strip()]
    if changes.get("stock") is not None:
        body["product_inventory"] = int(changes["stock"])
        body["is_inventory_enabled"] = True
    if changes.get("min_quantity") is not None or changes.get("max_quantity") is not None:
        quantity = dict(body.get("product_quantity") or {})
        if changes.get("min_quantity") is not None:
            quantity["min_quantity"] = int(changes["min_quantity"])
        if changes.get("max_quantity") is not None:
            quantity["max_quantity"] = int(changes["max_quantity"])
        body["product_quantity"] = quantity
        body["is_quantity_enabled"] = True
    if "status" in changes and changes["status"] is not None:
        body["status"] = bool(changes["status"])


def _translation_rows(current: dict, description_html: str | None) -> list[dict]:
    rows = []
    seen_description = False
    for item in current.get("language_translation") or []:
        if not isinstance(item, dict):
            continue
        row = {
            "key": item.get("key") or "name",
            "locale": item.get("locale") or "en",
            "value": item.get("value") if item.get("value") is not None else "",
        }
        if description_html is not None and row["key"] == "description":
            if seen_description:
                continue
            seen_description = True
            row["value"] = description_html
        rows.append(row)
    if description_html is not None and not seen_description:
        rows.append({"key": "description", "locale": "en", "value": description_html})
    if not any(item.get("key") == "name" and item.get("value") for item in rows):
        rows.insert(0, {"key": "name", "locale": "en", "value": current.get("name") or "Product"})
    return rows


def _category_ids(current: dict) -> list:
    raw = current.get("product_category") or []
    ids = []
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str) and item.strip():
                ids.append(item)
            elif isinstance(item, dict):
                cid = str(item.get("id") or item.get("_id") or item.get("category_id") or "").strip()
                if cid:
                    ids.append(cid)
    return ids or ["general"]


def _money(value) -> float | None:
    number = _as_float(value)
    if number is None:
        return None
    return round(number, 2)


class HyperzodStock:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.transport = transport

    def configured(self) -> bool:
        settings = self.settings
        return bool(settings.hyperzod_api_key and settings.hyperzod_tenant_id and settings.hyperzod_merchant_id)

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/json",
            "x-tenant": str(self.settings.hyperzod_tenant_id),
            "x-client-device": "web",
        }
        mode = (self.settings.hyperzod_auth_mode or "api_key").strip().lower()
        if mode == "bearer":
            headers["Authorization"] = f"Bearer {self.settings.hyperzod_api_key}"
        else:
            headers["x-api-key"] = self.settings.hyperzod_api_key
        return headers

    def _client(self) -> httpx.Client:
        return httpx.Client(
            base_url=self.settings.hyperzod_api_base,
            headers=self._headers(),
            transport=self.transport,
            timeout=30,
        )

    def _require(self) -> None:
        if not self.configured():
            raise HyperzodError("The store API key, tenant, or merchant id is not set.")

    def list_products(self) -> list[CatalogItem]:
        self._require()
        found: list[CatalogItem] = []
        seen: set[str] = set()
        with self._client() as client:
            page = 1
            while page <= 100:
                response = client.get(
                    LIST_PATH,
                    params={
                        "merchant_id": self.settings.hyperzod_merchant_id,
                        "page": page,
                        "page_limit": 100,
                    },
                )
                payload = self._read(response, "list products")
                rows, meta = page_rows(payload)
                added = 0
                for row in rows:
                    item = parse_product(row)
                    if item and item.product_id not in seen:
                        seen.add(item.product_id)
                        found.append(item)
                        added += 1
                if not rows or added == 0:
                    break
                current = int(meta.get("current_page") or page)
                last = meta.get("last_page")
                total = meta.get("total")
                if last is not None and current >= int(last):
                    break
                if total is not None and len(found) >= int(total):
                    break
                if meta.get("next_page_url") in (None, "") and last is None and len(rows) < 100:
                    break
                page += 1
                if page > 100:
                    break
            self._fill_missing_stock(client, found)
        return found

    def _fill_missing_stock(self, client: httpx.Client, items: list[CatalogItem]) -> None:
        """List rows sometimes omit product_inventory. The view call is the stock count."""
        for item in items:
            if item.stock_count is not None:
                continue
            try:
                response = client.get(
                    VIEW_PATH,
                    params={"id": item.product_id, "merchant_id": self.settings.hyperzod_merchant_id},
                )
                payload = self._read(response, "view product")
            except HyperzodError:
                continue
            item.stock_count = parse_stock_count(unwrap_object(payload))

    def view_product(self, product_id: str) -> dict:
        self._require()
        with self._client() as client:
            response = client.get(
                VIEW_PATH,
                params={"id": product_id, "merchant_id": self.settings.hyperzod_merchant_id},
            )
            payload = self._read(response, "view product")
        return unwrap_object(payload)

    def read_stock(self, product_id: str) -> int | None:
        return parse_stock_count(self.view_product(product_id))

    def update_counts(self, pairs: list[tuple[str, int]]) -> WriteResult:
        """Absolute stock totals, at most 200 products per request."""
        self._require()
        applied: list[str] = []
        failed: list[str] = []
        error = ""
        with self._client() as client:
            for start in range(0, len(pairs), BATCH_LIMIT):
                chunk = pairs[start : start + BATCH_LIMIT]
                body = {
                    "merchant_id": self.settings.hyperzod_merchant_id,
                    "stock_counts": [
                        {"product_id": product_id, "stock_count": int(count)} for product_id, count in chunk
                    ],
                }
                if len(body["stock_counts"]) > BATCH_LIMIT:
                    raise HyperzodError("Stock batch exceeded 200.")
                try:
                    response = client.post(UPDATE_PATH, json=body)
                    self._read(response, "update stock")
                    applied.extend(product_id for product_id, _count in chunk)
                except HyperzodError as exc:
                    failed.extend(product_id for product_id, _count in chunk)
                    error = str(exc)
                    failed.extend(product_id for product_id, _count in pairs[start + BATCH_LIMIT :])
                    break
        return WriteResult(applied=applied, failed=failed, error=error)

    def delete_product(self, product_id: str) -> dict:
        """POST /merchant/v1/catalog/product/delete. Does not change stock counts."""
        self._require()
        body = {"id": product_id, "merchant_id": self.settings.hyperzod_merchant_id}
        with self._client() as client:
            response = client.post(DELETE_PATH, json=body)
            return self._read(response, "delete product")

    def set_product_status(self, product_id: str, visible: bool) -> dict:
        """POST /merchant/v1/catalog/product/status/{id}. status false hides the product."""
        self._require()
        body = {"status": bool(visible), "merchant_id": self.settings.hyperzod_merchant_id}
        with self._client() as client:
            response = client.post(f"{STATUS_PATH}/{product_id}", json=body)
            return self._read(response, "update product status")

    def update_product(self, body: dict) -> dict:
        """POST /merchant/v1/catalog/product/update. Caller supplies the product fields."""
        self._require()
        payload = dict(body)
        payload["merchant_id"] = self.settings.hyperzod_merchant_id
        with self._client() as client:
            response = client.post(UPDATE_PRODUCT_PATH, json=payload)
            return self._read(response, "update product")

    def upload_image(self, content: bytes, filename: str, content_type: str) -> dict:
        """POST {upload host}/upload as multipart field `file`."""
        self._require()
        base = (getattr(self.settings, "hyperzod_upload_base", "") or "https://upload.hyperzod.app").rstrip("/")
        headers = self._headers()
        headers.pop("Accept", None)
        with httpx.Client(base_url=base, headers=headers, transport=self.transport, timeout=60) as client:
            response = client.post(
                UPLOAD_PATH,
                files={"file": (filename or "photo.jpg", content, content_type or "image/jpeg")},
            )
            payload = self._read(response, "upload image")
        return _upload_urls(payload)

    def list_categories(self) -> list[CategoryItem]:
        self._require()
        with self._client() as client:
            response = client.get(CATEGORY_PATH, params={"merchant_id": self.settings.hyperzod_merchant_id})
            try:
                payload = self._read(response, "list categories")
            except HyperzodError:
                response = client.get(
                    STORE_CATEGORY_PATH,
                    params={"merchant_id": self.settings.hyperzod_merchant_id},
                )
                payload = self._read(response, "list store categories")
        rows, _meta = page_rows(payload)
        if not rows and isinstance(payload.get("data"), list):
            rows = payload["data"]
        items = []
        for row in rows:
            item = parse_category(row)
            if item:
                items.append(item)
        return items

    def create_product(self, payload: dict) -> dict:
        self._require()
        with self._client() as client:
            response = client.post(CREATE_PATH, json=payload)
            body = self._read(response, "create product")
        return unwrap_object(body) or body

    def _read(self, response: httpx.Response, action: str) -> dict:
        if response.status_code >= 300:
            raise HyperzodError(f"The store {action} failed ({response.status_code}). {self._message(response)}")
        try:
            payload = response.json()
        except ValueError as exc:
            raise HyperzodError(f"The store {action} did not return JSON.") from exc
        if isinstance(payload, dict) and payload.get("success") is False:
            raise HyperzodError(f"The store {action} failed. {payload.get('message') or 'Request was rejected.'}")
        return payload if isinstance(payload, dict) else {"data": payload}

    def _message(self, response: httpx.Response) -> str:
        try:
            payload = response.json()
        except ValueError:
            return " ".join(response.text.split())
        if isinstance(payload, dict):
            message = str(payload.get("message") or "")
            data = payload.get("data")
            if isinstance(data, str) and data.strip():
                message = f"{message} {data}".strip()
            elif isinstance(data, dict):
                bits = []
                for key, value in data.items():
                    if isinstance(value, list):
                        bits.append(f"{key}: {', '.join(str(item) for item in value)}")
                    elif value:
                        bits.append(f"{key}: {value}")
                if bits:
                    message = f"{message} {' '.join(bits)}".strip()
            return " ".join(message.split()) or "Request was rejected."
        return "Request was rejected."

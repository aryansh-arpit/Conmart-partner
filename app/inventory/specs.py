"""Specifications and Q&A live inside the store description.

The website and app read `language_translation` key `description`.
Specifications are the "Full product details" block (Brand:, Grade:, and the
other labelled lines). Questions and answers are the "FAQ" block, as Q: / A:
pairs. There is no separate specifications or FAQ field on the product.
"""

from __future__ import annotations

import html
import json
import re

from app.inventory.hyperzod import HyperzodError, HyperzodStock
from app.models import CatalogProduct

SPEC_SUGGESTIONS = ("Brand", "Grade", "Weight", "Size", "Material", "ISI mark")


def parse_copy(raw_html: str) -> dict:
    source = raw_html or ""
    description = _summary_text(source)
    specs = _spec_rows(source)
    faqs = _faq_rows(source)
    if not description and not specs:
        description = _plain(source)
    return {"description": description, "specs": specs, "faqs": faqs}


def load_copy(product: CatalogProduct) -> dict:
    if product.content_json:
        try:
            saved = json.loads(product.content_json)
        except json.JSONDecodeError:
            saved = None
        if isinstance(saved, dict):
            return {
                "description": str(saved.get("description") or ""),
                "specs": _clean_pairs(saved.get("specs"), "key", "value"),
                "faqs": _clean_pairs(saved.get("faqs"), "question", "answer"),
            }
    return parse_copy(product.description_html or "")


def build_description_html(description: str, specs: list[dict], faqs: list[dict]) -> str:
    spec_lines = [f"{row['key']}: {row['value']}" for row in specs if row.get("key") and row.get("value")]
    summary_bits = [description.strip(), *spec_lines]
    summary = " ".join(bit for bit in summary_bits if bit)
    parts = [
        f'<div class="conmart-pdp-summary"><p>{_esc(summary)}</p></div>',
        (
            '<details style="margin-top:12px;border:1px solid #e5e5e5;border-radius:8px;padding:8px 12px;background:#fafafa">'
            '<summary style="cursor:pointer;font-weight:600">Full product details</summary>'
            '<div style="margin-top:10px;line-height:1.55">'
        ),
    ]
    for line in spec_lines:
        parts.append(f"<p>{_esc(line)}</p>")
    if description.strip():
        parts.append(f"<p>{_esc(description.strip())}</p>")
    parts.append("</div></details>")
    if faqs:
        parts.append(
            '<details style="margin-top:12px;border:1px solid #e5e5e5;border-radius:8px;padding:8px 12px;background:#fafafa">'
            '<summary style="cursor:pointer;font-weight:600">FAQ</summary><div style="margin-top:10px;line-height:1.55">'
        )
        for row in faqs:
            parts.append(f"<p>Q: {_esc(row['question'])}</p><p>A: {_esc(row['answer'])}</p>")
        parts.append("</div></details>")
    return "".join(parts)


def load_images(product: CatalogProduct) -> list[dict]:
    if product.images_json:
        try:
            saved = json.loads(product.images_json)
        except json.JSONDecodeError:
            saved = None
        if isinstance(saved, list) and saved:
            return [_image_row(item) for item in saved if _image_row(item)]
    if product.image_url:
        return [{"file_url": product.image_url, "thumb_url": product.image_url, "is_cover": True}]
    return []


def store_images(product: CatalogProduct, images: list[dict]) -> None:
    cleaned = []
    for item in images:
        row = _image_row(item)
        if row:
            cleaned.append(row)
    if cleaned and not any(item["is_cover"] for item in cleaned):
        cleaned[0]["is_cover"] = True
    product.images_json = json.dumps(cleaned)
    cover = next((item for item in cleaned if item["is_cover"]), None)
    product.image_url = (cover or {}).get("thumb_url") or (cover or {}).get("file_url") or ""


def publish_images(client: HyperzodStock, product: CatalogProduct, images: list[dict]) -> None:
    """Replace product_images and leave every other field as the store has it."""
    _push(client, product, images=images)


def publish_copy(client: HyperzodStock, product: CatalogProduct, description_html: str) -> None:
    """Push the description onto the store product. Stock and photos stay as they are."""
    _push(client, product, description_html=description_html)


def _push(client: HyperzodStock, product: CatalogProduct, description_html: str | None = None, images: list[dict] | None = None) -> None:
    current = client.view_product(product.product_id)
    if not isinstance(current, dict) or not current:
        raise HyperzodError("The store did not return this product, so it was not updated.")
    translations = []
    seen_description = False
    for item in current.get("language_translation") or []:
        if not isinstance(item, dict):
            continue
        if item.get("key") == "description" and description_html is not None:
            if seen_description:
                continue
            seen_description = True
            translations.append({"key": "description", "locale": item.get("locale") or "en", "value": description_html})
            continue
        translations.append(
            {"key": item.get("key") or "name", "locale": item.get("locale") or "en", "value": item.get("value") or ""}
        )
    if description_html is not None and not seen_description:
        translations.append({"key": "description", "locale": "en", "value": description_html})
    if not any(item.get("key") == "name" and item.get("value") for item in translations):
        translations.insert(0, {"key": "name", "locale": "en", "value": product.name or current.get("name") or "Product"})
    pricing = current.get("product_pricing") if isinstance(current.get("product_pricing"), dict) else {}
    categories = current.get("product_category") or ([product.category_id] if product.category_id else [])
    body = {
        "id": product.product_id,
        "sku": current.get("sku") or product.sku or "",
        "language_translation": translations,
        "product_category": categories or ["general"],
        "product_pricing": pricing
        or {
            "type": "flat",
            "price_buy": 0,
            "price_sell": 0,
            "price_sell_compare": None,
            "profit": 0,
            "margin": 0,
            "is_tax_chargaeble": False,
            "tax": 0,
            "unit": product.unit or "Pcs",
        },
        "sort_order": current.get("sort_order") if current.get("sort_order") is not None else 1,
        "is_featured": bool(current.get("is_featured")),
        "status": current.get("status") is not False,
        "is_quantity_enabled": bool(current.get("is_quantity_enabled")),
        "is_inventory_enabled": current.get("is_inventory_enabled") is not False,
        "has_product_options": bool(current.get("has_product_options")),
    }
    if images is not None:
        body["product_images"] = [
            {"file_url": item["file_url"], "thumb_url": item["thumb_url"], "is_cover": item["is_cover"]} for item in images
        ]
    elif current.get("product_images"):
        body["product_images"] = current["product_images"]
    if current.get("product_tags"):
        body["product_tags"] = current["product_tags"]
    if current.get("meta"):
        body["meta"] = current["meta"]
    client.update_product(body)


def _image_row(item) -> dict | None:
    if not isinstance(item, dict):
        return None
    file_url = str(item.get("file_url") or "").strip()
    if not file_url:
        return None
    thumb = str(item.get("thumb_url") or file_url).strip()
    return {"file_url": file_url[:500], "thumb_url": thumb[:500], "is_cover": bool(item.get("is_cover"))}


def rows_from_form(keys: list[str], values: list[str], left: str, right: str) -> list[dict]:
    rows = []
    for key, value in zip(keys, values):
        label = " ".join(str(key or "").split()).strip()
        text = " ".join(str(value or "").split()).strip()
        if not label or not text:
            continue
        rows.append({left: label[:80], right: text[:2000]})
    return rows


def _esc(value: str) -> str:
    return html.escape(value or "", quote=True)


def _plain(source: str) -> str:
    text = re.sub(r"<[^>]+>", " ", source)
    return " ".join(text.split()).strip()


def _summary_text(source: str) -> str:
    match = re.search(r'class="conmart-pdp-summary"[^>]*>\s*<p>([\s\S]*?)</p>', source, re.I)
    if not match:
        return ""
    text = _plain(match.group(1))
    # Drop the spec labels that we also store as rows, leaving the prose.
    text = re.sub(r"\b(?:Brand|Grade|Weight|Size|Material|ISI mark)\s*:\s*[^.]{0,80}", " ", text, flags=re.I)
    return " ".join(text.split()).strip()


def _spec_rows(source: str) -> list[dict]:
    rows = []
    seen = set()
    for match in re.finditer(r"<p>\s*([^<:]{1,40})\s*:\s*([\s\S]*?)</p>", source, re.I):
        key = _plain(match.group(1))
        value = _plain(match.group(2))
        if key.lower() in {"q", "a"} or key.lower().startswith("q") and len(key) < 3:
            continue
        if not key or not value or key.lower() in seen:
            continue
        seen.add(key.lower())
        rows.append({"key": key[:80], "value": value[:2000]})
    return rows


def _faq_rows(source: str) -> list[dict]:
    match = re.search(r"<summary[^>]*>[^<]*faq[^<]*</summary>([\s\S]*?)</details>", source, re.I)
    if not match:
        return []
    block = match.group(1)
    questions = re.findall(r"Q:\s*([\s\S]*?)</p>", block, re.I)
    answers = re.findall(r"A:\s*([\s\S]*?)</p>", block, re.I)
    rows = []
    for question, answer in zip(questions, answers):
        q = _plain(question)
        a = _plain(answer)
        if q and a:
            rows.append({"question": q[:500], "answer": a[:2000]})
    return rows


def _clean_pairs(raw, left: str, right: str) -> list[dict]:
    if not isinstance(raw, list):
        return []
    rows = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        a = str(item.get(left) or "").strip()
        b = str(item.get(right) or "").strip()
        if a and b:
            rows.append({left: a[:500], right: b[:2000]})
    return rows

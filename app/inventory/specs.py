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

from app.inventory.hyperzod import HyperzodError, HyperzodStock, product_update_body
from app.models import CatalogProduct

SPEC_SUGGESTIONS = ("Brand", "Grade", "Weight", "Size", "Material", "ISI mark")


def parse_copy(raw_html: str) -> dict:
    source = raw_html or ""
    faqs = _faq_rows(source)
    spec_source = _without_questions(source)
    specs = _spec_rows(spec_source)
    description = _prose(spec_source, specs)
    if not description and not specs:
        description = _plain(spec_source)
    return {"description": description, "specs": specs, "faqs": faqs}


def load_copy(product: CatalogProduct) -> dict:
    parsed = parse_copy(product.description_html or "")
    if product.content_json:
        try:
            saved = json.loads(product.content_json)
        except json.JSONDecodeError:
            saved = None
        if isinstance(saved, dict):
            specs = _clean_pairs(saved.get("specs"), "key", "value")
            faqs = _clean_pairs(saved.get("faqs"), "question", "answer")
            description = str(saved.get("description") or "")
            if specs or faqs or description:
                return {
                    "description": description or parsed["description"],
                    "specs": specs or parsed["specs"],
                    "faqs": faqs or parsed["faqs"],
                }
    return parsed


def build_description_html(description: str, specs: list[dict], faqs: list[dict]) -> str:
    """Same blocks the website already renders: summary, details, then nested questions."""
    spec_lines = [f"{row['key']}: {row['value']}" for row in specs if row.get("key") and row.get("value")]
    prose = " ".join((description or "").split()).strip()
    body = " ".join(bit for bit in [prose, *spec_lines] if bit)
    parts = [
        f'<div class="conmart-pdp-summary"><p>{_esc(body)}</p></div>',
        (
            '<details style="margin-top:12px;border:1px solid #e5e5e5;border-radius:8px;padding:8px 12px;background:#fafafa">'
            '<summary style="cursor:pointer;font-weight:600">Full product details ▾</summary>'
            f'<div style="margin-top:10px;line-height:1.55"><p>{_esc(body)}</p></div></details>'
        ),
    ]
    if faqs:
        parts.append(
            '<details style="margin-top:12px;border:1px solid #e5e5e5;border-radius:8px;padding:8px 12px;background:#f5f7fb">'
            '<summary style="cursor:pointer;font-weight:600">Questions &amp; answers ▾</summary>'
            '<div style="margin-top:10px;line-height:1.55">'
        )
        for row in faqs:
            if not row.get("question") or not row.get("answer"):
                continue
            parts.append(
                '<details style="margin:6px 0;border:1px solid #eee;border-radius:6px;padding:6px 10px;background:#fff">'
                f'<summary style="cursor:pointer;font-weight:600">{_esc(row["question"])}</summary>'
                f'<div style="margin-top:8px">{_esc(row["answer"])}</div></details>'
            )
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
    body = product_update_body(current, description_html=description_html, images=images)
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


_COLON = re.compile(r":\s+")
_LABEL_PREFIXES = {
    "product",
    "quick",
    "full",
    "key",
    "physical",
    "formulation",
    "use",
    "surface",
    "available",
    "pack",
    "isi",
    "active",
    "critical",
}


def _plain(source: str) -> str:
    text = re.sub(r"<[^>]+>", " ", source or "")
    return " ".join(html.unescape(text).split()).strip()


def _without_questions(source: str) -> str:
    match = re.search(r"<details[^>]*>\s*<summary[^>]*>[^<]*(?:questions|faq)[^<]*</summary>", source, re.I)
    if not match:
        return source
    return source[: match.start()]


def _word_before(text: str) -> tuple[str, str]:
    match = re.search(r"(\S+)\s*$", text)
    if not match:
        return "", text
    return match.group(1).strip(".,;()"), text[: match.start()]


def _label_before(text: str, colon_at: int) -> tuple[str, int]:
    closest, _rest = _word_before(text[:colon_at].rstrip())
    if not closest or not closest[0].isalpha():
        return "", colon_at
    words = [closest]
    prefix = text[:colon_at].rstrip()
    word_at = prefix.rfind(closest)
    earlier, _left = _word_before(prefix[:word_at])
    if earlier and (
        closest[0].islower()
        or earlier.lower() in _LABEL_PREFIXES
    ) and earlier[0].isupper():
        words.insert(0, earlier)
        word_at = prefix[:word_at].rstrip().rfind(earlier)
    if words[0][0].islower():
        return "", colon_at
    return " ".join(words), word_at


def _labels(text: str) -> list[dict]:
    marks = []
    for match in _COLON.finditer(text):
        key, start = _label_before(text, match.start())
        if not key or key.lower() in {"q", "a"}:
            continue
        marks.append((start, match.end(), key))
    rows = []
    for index, (start, value_at, key) in enumerate(marks):
        end = marks[index + 1][0] if index + 1 < len(marks) else len(text)
        value = " ".join(text[value_at:end].split()).strip(" .")
        if value:
            rows.append({"key": key[:80], "value": value[:2000]})
    return rows


def _spec_rows(source: str) -> list[dict]:
    chunks = [_plain(block) for block in re.findall(r"<p[^>]*>([\s\S]*?)</p>", source, re.I)]
    if not chunks:
        chunks = [_plain(source)]
    rows = []
    seen = set()
    for text in chunks:
        for row in _labels(text):
            if row["key"].lower() in seen:
                continue
            seen.add(row["key"].lower())
            rows.append(row)
    return rows


def _prose(source: str, specs: list[dict]) -> str:
    text = _plain(source)
    if not specs:
        return ""
    marker = f"{specs[0]['key']}:"
    index = text.find(marker)
    if index <= 0:
        return ""
    return text[:index].strip()


def _faq_rows(source: str) -> list[dict]:
    rows = []
    seen = set()
    for match in re.finditer(
        r"<details[^>]*>\s*<summary[^>]*>([^<]*)</summary>\s*<div[^>]*>((?:(?!<details).)*?)</div>\s*</details>",
        source,
        re.I | re.S,
    ):
        question = _plain(match.group(1)).rstrip("▾").strip()
        answer = _plain(match.group(2))
        title = question.lower()
        if title.startswith("question") or title.startswith("full product") or title in {"faq", "faqs"}:
            continue
        if not question or not answer or title in seen:
            continue
        seen.add(title)
        rows.append({"question": question[:500], "answer": answer[:2000]})
    if rows:
        return rows
    block = re.search(r"<summary[^>]*>[^<]*(?:faq|questions)[^<]*</summary>([\s\S]*?)</details>", source, re.I)
    if not block:
        return []
    questions = re.findall(r"Q:\s*([\s\S]*?)</p>", block.group(1), re.I)
    answers = re.findall(r"A:\s*([\s\S]*?)</p>", block.group(1), re.I)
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

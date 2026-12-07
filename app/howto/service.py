"""Draft, review, draw, and attach a how-to pictorial for one product.

Pictures are stored per product id, so the same steps work for every city.
Nothing in the prompts or the search query names a city. The store client
already sends the tenant and merchant from configuration.
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image, UnidentifiedImageError

from app.howto.compose import compose_bytes
from app.howto.errors import HowToError, redact
from app.howto.prompts import EXPLANATION_FOOTER, image_prompt, search_query
from app.howto.providers import HttpProviders
from app.inventory.billing import upload_root
from app.inventory.hyperzod import HyperzodError, parse_stock_count, product_update_body
from app.inventory.sync import audit

log = logging.getLogger("conmart.howto")

_LOCKS: dict[str, threading.Lock] = {}
_LOCKS_GUARD = threading.Lock()
_CAPTION_LIMIT = 140


def providers_for(app):
    custom = getattr(app.state, "howto_providers", None)
    if custom is not None:
        return custom
    return HttpProviders(app.state.settings)


def product_lock(product_id: str) -> threading.Lock:
    with _LOCKS_GUARD:
        lock = _LOCKS.get(product_id)
        if lock is None:
            lock = threading.Lock()
            _LOCKS[product_id] = lock
        return lock


def product_dir(settings, product_id: str) -> Path:
    token = str(product_id or "").strip()
    if not token or token in {".", ".."} or "/" in token or "\\" in token or ".." in token:
        raise HowToError("That product is not in the saved catalog.")
    root = (upload_root(settings) / "howto").resolve()
    path = (root / token).resolve()
    if path.parent != root:
        raise HowToError("That product is not in the saved catalog.")
    path.mkdir(parents=True, exist_ok=True)
    return path


def panel_state(settings, product, providers, editing: bool = False) -> dict:
    folder = product_dir(settings, product.product_id)
    spec = read_spec(folder)
    job = read_job(folder)
    has_image = bool(spec and spec.get("generated_at") and (folder / "pictorial.png").is_file())
    reviewed = bool(spec and spec.get("reviewed"))
    running = job.get("state") == "running"
    return {
        "spec": spec,
        "job_state": job.get("state") or "",
        "job_message": job.get("message") or "",
        "job_done": int(job.get("done") or 0),
        "job_total": int(job.get("total") or 0),
        "has_image": has_image and not running,
        "show_form": bool(spec) and (not reviewed or editing) and not running,
        "problems": {
            "search": providers.problem("search"),
            "llm": providers.problem("llm"),
            "image": providers.problem("image"),
        },
        "cap": int(settings.howto_daily_cap),
        "used": generations_today(read_log(folder / "log.jsonl")),
        "attached_url": (spec or {}).get("attached_url") or "",
        "same_picture_attached": bool(
            spec and spec.get("png_sha256") and spec.get("png_sha256") == spec.get("attached_sha256")
        ),
    }


def draft_steps(settings, product, source_type: str, explanation: str, providers, actor: str) -> dict:
    if source_type not in {"web_search", "explanation"}:
        raise HowToError("Choose web search or your own explanation.")
    writer_problem = providers.problem("llm")
    if writer_problem:
        raise HowToError(writer_problem)
    if source_type == "web_search":
        search_problem = providers.problem("search")
        if search_problem:
            raise HowToError(search_problem)
        found = rank_sources(providers.search(search_query(product.name)))
        if not found:
            raise HowToError("No manufacturer page was found. Use I'll explain, or try again.")
        excerpts = []
        for item in found:
            excerpts.append(
                {
                    "url": item["url"],
                    "title": item.get("title") or item["url"],
                    "excerpt": (item.get("content") or "")[:500],
                }
            )
        source = {
            "type": "web_search",
            "label": "Manufacturer page",
            "urls": [item["url"] for item in excerpts],
            "excerpts": excerpts,
            "notes": "Steps use only these pages. Check them against the bag before generating.",
            "fetched_at": _now(),
        }
        brief = {
            "name": product.name,
            "sku": product.sku or "",
            "source_type": "web_search",
            "sources": [
                {"url": item["url"], "title": item["title"], "excerpt": (item.get("content") or "")[:3500]}
                for item in found
            ],
            "explanation": "",
        }
    else:
        text = " ".join((explanation or "").split())
        if len(text) < 40:
            raise HowToError("Write a bit more about how you apply it. Hindi, English, or Hinglish is fine.")
        if len(text) > 4000:
            raise HowToError("That explanation is too long. Keep it under 4000 characters.")
        source = {
            "type": "uploader_explanation",
            "label": "Explanation entered on this desk",
            "urls": [],
            "excerpts": [],
            "uploader_paragraph": text,
            "notes": "Steps use only this explanation. Check the bag before generating.",
            "fetched_at": _now(),
        }
        brief = {
            "name": product.name,
            "sku": product.sku or "",
            "source_type": "uploader_explanation",
            "sources": [],
            "explanation": text,
        }
    spec = spec_from_model(product, source, providers.write_steps(brief))
    folder = product_dir(settings, product.product_id)
    png = folder / "pictorial.png"
    if png.exists():
        png.unlink()
    write_spec(folder, spec, settings)
    append_log(
        folder,
        {
            "at": _now(),
            "actor": _actor(actor),
            "action": "draft",
            "source": source["type"],
            "urls": source.get("urls") or [],
            "steps": len(spec["steps"]),
        },
        settings,
    )
    return spec


def review_steps(settings, product, form: dict, actor: str) -> dict:
    folder = product_dir(settings, product.product_id)
    spec = read_spec(folder)
    if not spec or not spec.get("steps"):
        raise HowToError("Draft the steps first.")
    previous = _fingerprint(spec)
    steps = []
    for step in spec["steps"]:
        number = int(step["n"])
        english = " ".join(str(form.get(f"en_{number}") or "").split())
        hindi = " ".join(str(form.get(f"hi_{number}") or "").split())
        scene = " ".join(str(form.get(f"art_{number}") or "").split())
        if not english or not hindi or not scene:
            raise HowToError(f"Step {number} needs English, Hindi, and a picture description.")
        if len(english) > _CAPTION_LIMIT or len(hindi) > _CAPTION_LIMIT:
            raise HowToError(f"Step {number} is too long for the picture. Keep it near 100 characters.")
        if len(scene) > 400:
            scene = scene[:400]
        steps.append({"n": number, "en": english, "hi": hindi, "art_prompt": scene, "art": step.get("art") or ""})
    title = " ".join(str(form.get("short_title") or "").split())[:80]
    footer = " ".join(str(form.get("footer_source") or "").split())[:120]
    if not title or not footer:
        raise HowToError("The picture needs a title and a source line.")
    spec["steps"] = steps
    spec.setdefault("product", {})["short_title"] = title
    spec["footer_source"] = footer
    spec["reviewed"] = True
    spec["reviewed_at"] = _now()
    spec["reviewed_by"] = _actor(actor)
    if _fingerprint(spec) != previous:
        spec["generated_at"] = ""
        spec["png_sha256"] = ""
        png = folder / "pictorial.png"
        if png.exists():
            png.unlink()
    write_spec(folder, spec, settings)
    append_log(folder, {"at": _now(), "actor": _actor(actor), "action": "review", "steps": len(steps)}, settings)
    return spec


def begin_generate(settings, product, providers, actor: str, *, session_factory, inline: bool) -> str:
    folder = product_dir(settings, product.product_id)
    lock = product_lock(product.product_id)
    if not lock.acquire(blocking=False):
        raise HowToError("A picture is already being drawn for this product.")
    started = False
    try:
        image_problem = providers.problem("image")
        if image_problem:
            raise HowToError(image_problem)
        spec = read_spec(folder)
        if not spec or not spec.get("reviewed"):
            raise HowToError("Review the steps before generating the picture.")
        cap = int(settings.howto_daily_cap)
        used = generations_today(read_log(folder / "log.jsonl"))
        if used >= cap:
            noun = "picture" if cap == 1 else "pictures"
            raise HowToError(f"This product already reached today's limit of {cap} {noun}. Try again tomorrow.")
        append_log(
            folder,
            {"at": _now(), "actor": _actor(actor), "action": "generate", "steps": len(spec["steps"])},
            settings,
        )
        if inline:
            run_generate(settings, product, providers)
            return "done"
        total = len(spec["steps"])

        def _background():
            try:
                run_generate(settings, product, providers)
                _audit(session_factory, actor, product.product_id, "Picture drawn.")
            except HowToError as exc:
                _audit(session_factory, actor, product.product_id, str(exc))
            except Exception as exc:
                message = redact(str(exc), settings)[:300] or "The picture could not be drawn."
                write_job(folder, {"state": "error", "message": message, "done": 0, "total": total, "at": _now()})
                log.info("howto generate failed for %s: %s", product.product_id, message)
                _audit(session_factory, actor, product.product_id, message)
            finally:
                lock.release()

        threading.Thread(target=_background, name=f"howto-{product.product_id[:24]}", daemon=True).start()
        started = True
        return "started"
    finally:
        if not started:
            lock.release()


def run_generate(settings, product, providers) -> None:
    folder = product_dir(settings, product.product_id)
    spec = read_spec(folder)
    if not spec or not spec.get("reviewed"):
        raise HowToError("Review the steps before generating the picture.")
    steps = spec["steps"]
    total = len(steps)
    images = []
    art_dir = folder / "art"
    art_dir.mkdir(parents=True, exist_ok=True)
    try:
        for index, step in enumerate(steps, start=1):
            write_job(
                folder,
                {
                    "state": "running",
                    "message": f"Drawing step {index} of {total}.",
                    "done": index - 1,
                    "total": total,
                    "at": _now(),
                },
            )
            raw = providers.draw(image_prompt(step.get("art_prompt") or ""))
            image = _load_image(raw)
            image.save(art_dir / f"{index}.png", "PNG")
            step["art"] = f"art/{index}.png"
            images.append(image)
        png = compose_bytes(spec, images)
        temporary = folder / "pictorial.png.tmp"
        temporary.write_bytes(png)
        temporary.replace(folder / "pictorial.png")
        spec["generated_at"] = _now()
        spec["png_sha256"] = hashlib.sha256(png).hexdigest()
        write_spec(folder, spec, settings)
        write_job(folder, {"state": "done", "message": "", "done": total, "total": total, "at": _now()})
    except HowToError as exc:
        write_job(folder, {"state": "error", "message": str(exc)[:300], "done": 0, "total": total, "at": _now()})
        raise
    except Exception as exc:
        message = redact(str(exc), settings)[:300] or "The picture could not be drawn."
        write_job(folder, {"state": "error", "message": message, "done": 0, "total": total, "at": _now()})
        log.info("howto generate failed for %s: %s", product.product_id, message)
        raise HowToError(message) from exc


@dataclass
class AttachResult:
    message: str
    images: list | None = None
    sent: bool = False


def attach_picture(settings, product, stock, actor: str) -> AttachResult:
    folder = product_dir(settings, product.product_id)
    spec = read_spec(folder)
    png_path = folder / "pictorial.png"
    if not spec or not spec.get("reviewed") or not spec.get("generated_at") or not png_path.is_file():
        raise HowToError("Generate the picture after reviewing the steps.")
    png = png_path.read_bytes()
    digest = hashlib.sha256(png).hexdigest()
    if spec.get("attached_sha256") and spec.get("attached_sha256") == digest:
        return AttachResult("This picture is already on the product.")
    if str(product.product_id).startswith("pending:"):
        raise HowToError("This product is not on the store yet, so the picture was not attached.")
    if settings.catalog_write_dry_run:
        append_log(
            folder,
            {"at": _now(), "actor": _actor(actor), "action": "attach_skipped", "reason": "catalog preview"},
            settings,
        )
        return AttachResult("Picture saved on this desk. Catalog writes are in preview, so the live product was not changed.")
    if not stock.configured():
        raise HowToError("The store API key, tenant, or merchant id is not set, so the picture was not attached.")
    try:
        current = stock.view_product(product.product_id)
    except HyperzodError as exc:
        raise HowToError(redact(str(exc), settings)[:300]) from exc
    if not isinstance(current, dict) or not current:
        raise HowToError("The store did not return this product, so it was not updated.")
    backup = _backup(folder, current)
    try:
        uploaded = stock.upload_image(png, "how-to-use.png", "image/png")
    except HyperzodError as exc:
        raise HowToError(redact(str(exc), settings)[:300]) from exc
    file_url = str(uploaded.get("file_url") or "").strip()
    thumb = str(uploaded.get("thumb_url") or file_url).strip()
    if not file_url:
        raise HowToError("The store did not return an image address, so the product was not updated.")
    body = attach_body(current, file_url, thumb)
    try:
        stock.update_product(body)
        after = stock.view_product(product.product_id)
    except HyperzodError as exc:
        raise HowToError(redact(str(exc), settings)[:300]) from exc
    try:
        assert_live(current, after, file_url)
    except HowToError:
        try:
            stock.update_product(product_update_body(current))
        except HyperzodError as exc:
            log.info("howto restore failed for %s: %s", product.product_id, redact(str(exc), settings)[:200])
            raise HowToError(
                "The picture was not kept because the product did not match after saving. "
                "The previous copy could not be sent back. A backup is on this desk."
            ) from exc
        append_log(
            folder,
            {"at": _now(), "actor": _actor(actor), "action": "restore", "backup": backup.name},
            settings,
        )
        raise HowToError(
            "The picture was not kept because price, stock, cover, or status did not match. The previous product was sent back."
        )
    spec["attached_url"] = file_url
    spec["attached_sha256"] = digest
    spec["attached_at"] = _now()
    write_spec(folder, spec, settings)
    pricing = current.get("product_pricing") if isinstance(current.get("product_pricing"), dict) else {}
    append_log(
        folder,
        {
            "at": _now(),
            "actor": _actor(actor),
            "action": "attach",
            "file_url": file_url,
            "cover": cover_urls(current),
            "price_sell": sell_of(current),
            "stock": parse_stock_count(current),
            "status": status_of(current),
            "backup": backup.name,
            "price_buy": pricing.get("price_buy"),
        },
        settings,
    )
    return AttachResult("The how-to picture is on the product. The cover photo was left as it was.", images=body["product_images"], sent=True)


def attach_body(current: dict, file_url: str, thumb_url: str) -> dict:
    images = gallery(current)
    before_covers = cover_urls(current)
    before_urls = [item["file_url"] for item in images]
    if any(item["file_url"] == file_url for item in images):
        raise HowToError("This picture is already on the product.")
    images.append({"file_url": file_url, "thumb_url": thumb_url or file_url, "is_cover": False})
    body = product_update_body(current, images=images)
    after_covers = [item["file_url"] for item in body.get("product_images") or [] if item.get("is_cover")]
    if before_covers != after_covers:
        raise HowToError("The cover photo would have changed, so the product was not updated.")
    if any(item.get("file_url") == file_url and item.get("is_cover") for item in body.get("product_images") or []):
        raise HowToError("The how-to picture would have replaced the cover, so the product was not updated.")
    if not any(item.get("file_url") == file_url and not item.get("is_cover") for item in body.get("product_images") or []):
        raise HowToError("The how-to picture was not added, so the product was not updated.")
    for url in before_urls:
        if url not in [item.get("file_url") for item in body.get("product_images") or []]:
            raise HowToError("An existing photo would have been removed, so the product was not updated.")
    _assert_price_stock_status(current, body)
    return body


def assert_live(before: dict, after: dict, file_url: str) -> None:
    if not isinstance(after, dict) or not after:
        raise HowToError("The store did not return the product after saving.")
    _assert_price_stock_status(before, after)
    if cover_urls(before) != cover_urls(after):
        raise HowToError("The cover photo changed.")
    match = [item for item in gallery(after) if item["file_url"] == file_url]
    if not match or match[0]["is_cover"]:
        raise HowToError("The how-to picture is not an extra photo on the product.")
    for url in [item["file_url"] for item in gallery(before)]:
        if url not in [item["file_url"] for item in gallery(after)]:
            raise HowToError("An existing photo is missing.")


def gallery(document: dict) -> list[dict]:
    raw = document.get("product_images") or []
    if isinstance(raw, dict):
        raw = [raw]
    if isinstance(raw, str) and raw.strip():
        raw = [{"file_url": raw.strip(), "is_cover": True}]
    if not isinstance(raw, list):
        return []
    rows = []
    for image in raw:
        if isinstance(image, str) and image.strip():
            rows.append({"file_url": image.strip(), "thumb_url": image.strip(), "is_cover": False})
            continue
        if not isinstance(image, dict):
            continue
        file_url = str(image.get("file_url") or image.get("url") or "").strip()
        if not file_url:
            continue
        thumb = str(image.get("thumb_url") or image.get("thumbnail") or file_url).strip()
        rows.append({"file_url": file_url, "thumb_url": thumb, "is_cover": bool(image.get("is_cover"))})
    return rows


def cover_urls(document: dict) -> list[str]:
    return [item["file_url"] for item in gallery(document) if item["is_cover"]]


def sell_of(document: dict):
    pricing = document.get("product_pricing") if isinstance(document.get("product_pricing"), dict) else {}
    if pricing.get("price_sell") is not None:
        return _money(pricing.get("price_sell"))
    if pricing.get("price") is not None:
        return _money(pricing.get("price"))
    return None


def status_of(document: dict) -> bool:
    if "status" not in document or document.get("status") is None:
        return True
    return bool(document.get("status"))


def rank_sources(results: list[dict]) -> list[dict]:
    def score(item: dict) -> int:
        url = str(item.get("url") or "").lower()
        title = str(item.get("title") or "").lower()
        blob = f"{url} {title}"
        value = 0
        if ".pdf" in url:
            value += 4
        if any(word in blob for word in ("tds", "technical data", "data-sheet", "datasheet", "how to", "instruction", "application")):
            value += 3
        if any(host in url for host in ("indiamart.", "amazon.", "flipkart.", "justdial.", "facebook.", "instagram.", "youtube.")):
            value -= 3
        return value

    cleaned = []
    for item in results or []:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        if url.startswith(("https://", "http://")):
            cleaned.append(item)
    cleaned.sort(key=score, reverse=True)
    return cleaned[:3]


def spec_from_model(product, source: dict, model: dict) -> dict:
    if not isinstance(model, dict):
        raise HowToError("The draft was not usable. Try again.")
    incoming = model.get("steps")
    if not isinstance(incoming, list) or not 4 <= len(incoming) <= 6:
        raise HowToError("The draft needs 4 to 6 steps. Try again.")
    steps = []
    for index, item in enumerate(incoming, start=1):
        if not isinstance(item, dict):
            raise HowToError("The draft was not usable. Try again.")
        english = " ".join(str(item.get("en") or "").split())
        hindi = " ".join(str(item.get("hi") or "").split())
        scene = " ".join(str(item.get("art_prompt") or item.get("art") or "").split())
        if not english or not hindi or not scene:
            raise HowToError(f"Step {index} is missing a caption. Try again.")
        if len(english) > _CAPTION_LIMIT or len(hindi) > _CAPTION_LIMIT:
            raise HowToError(f"Step {index} is too long. Try again.")
        steps.append({"n": index, "en": english, "hi": hindi, "art_prompt": scene[:400], "art": ""})
    title = " ".join(str(model.get("short_title") or product.name or "").split())[:80] or (product.name or "How to use")[:80]
    footer = " ".join(str(model.get("footer_source") or "").split())[:120] or _default_footer(source)
    confidence = str(model.get("confidence") or "low").lower()
    if confidence not in {"high", "medium", "low"}:
        confidence = "low"
    return {
        "product": {
            "product_id": product.product_id,
            "sku": product.sku or "",
            "name": product.name or "",
            "short_title": title,
        },
        "source": source,
        "footer_source": footer,
        "confidence": confidence,
        "needs_review": True,
        "model_needs_review": bool(model.get("needs_review", True)),
        "reviewed": False,
        "reviewed_at": "",
        "reviewed_by": "",
        "generated_at": "",
        "png_sha256": "",
        "attached_url": "",
        "attached_sha256": "",
        "attached_at": "",
        "steps": steps,
    }


def png_path(settings, product_id: str) -> Path:
    path = product_dir(settings, product_id) / "pictorial.png"
    if not path.is_file():
        raise HowToError("There is no picture yet.")
    return path


def read_spec(folder: Path) -> dict | None:
    path = folder / "steps.json"
    if not path.is_file():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def read_log(path: Path) -> list[dict]:
    if not path.is_file():
        return []
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(item, dict):
            rows.append(item)
    return rows


def generations_today(events: list[dict]) -> int:
    day = datetime.now(timezone.utc).date().isoformat()
    return sum(1 for event in events if event.get("action") == "generate" and str(event.get("at") or "").startswith(day))


def write_spec(folder: Path, spec: dict, settings) -> None:
    text = redact(json.dumps(spec, ensure_ascii=False, indent=2), settings)
    _atomic_text(folder / "steps.json", text)


def append_log(folder: Path, event: dict, settings) -> None:
    safe = {}
    for key, value in event.items():
        if isinstance(value, str):
            safe[key] = redact(value, settings)[:500]
        elif isinstance(value, list):
            safe[key] = [redact(str(item), settings)[:300] for item in value]
        else:
            safe[key] = value
    path = folder / "log.jsonl"
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(safe, ensure_ascii=False) + "\n")


def read_job(folder: Path) -> dict:
    path = folder / "job.json"
    if not path.is_file():
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return payload if isinstance(payload, dict) else {}


def write_job(folder: Path, job: dict) -> None:
    _atomic_text(folder / "job.json", json.dumps(job, ensure_ascii=False))


def _backup(folder: Path, current: dict) -> Path:
    stamp = _now().replace("-", "").replace(":", "")
    path = folder / "backups" / f"{stamp}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    _atomic_text(path, json.dumps(current, ensure_ascii=False, indent=2, default=str))
    _atomic_text(folder / "backups" / "latest.json", path.read_text(encoding="utf-8"))
    return path


def _atomic_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(text, encoding="utf-8")
    temporary.replace(path)


def _assert_price_stock_status(before: dict, after: dict) -> None:
    before_pricing = before.get("product_pricing") if isinstance(before.get("product_pricing"), dict) else {}
    after_pricing = after.get("product_pricing") if isinstance(after.get("product_pricing"), dict) else {}
    if sell_of(before) != sell_of(after):
        raise HowToError("The selling price would have changed, so the product was not updated.")
    if before_pricing.get("price_buy") is not None and _money(before_pricing.get("price_buy")) != _money(after_pricing.get("price_buy")):
        raise HowToError("The cost price would have changed, so the product was not updated.")
    if "price_sell_compare" in before_pricing and before_pricing.get("price_sell_compare") != after_pricing.get("price_sell_compare"):
        raise HowToError("The compare price would have changed, so the product was not updated.")
    before_stock = parse_stock_count(before)
    if "product_inventory" in after and not isinstance(after.get("product_inventory"), (dict, list)):
        after_stock = after.get("product_inventory")
        if isinstance(after_stock, bool):
            after_stock = None
        elif after_stock is not None:
            try:
                after_stock = int(after_stock)
            except (TypeError, ValueError):
                after_stock = parse_stock_count(after)
    else:
        after_stock = parse_stock_count(after)
    if before_stock is not None and after_stock != before_stock:
        raise HowToError("The stock count would have changed, so the product was not updated.")
    if status_of(before) != status_of(after):
        raise HowToError("The listing status would have changed, so the product was not updated.")


def _default_footer(source: dict) -> str:
    if source.get("type") == "web_search" and source.get("urls"):
        host = urlparse(source["urls"][0]).netloc.removeprefix("www.")
        if host:
            return f"Source: {host}"[:80]
    return EXPLANATION_FOOTER


def _fingerprint(spec: dict) -> str:
    payload = {
        "title": (spec.get("product") or {}).get("short_title") or "",
        "footer": spec.get("footer_source") or "",
        "steps": [
            {"n": step.get("n"), "en": step.get("en"), "hi": step.get("hi"), "art_prompt": step.get("art_prompt")}
            for step in spec.get("steps") or []
        ],
    }
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()


def _load_image(raw: bytes) -> Image.Image:
    try:
        image = Image.open(__import__("io").BytesIO(raw))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise HowToError("The picture service did not return an image.") from exc
    return image.convert("RGB")


def _money(value):
    if value is None or value is False or value == "":
        return None
    try:
        return round(float(value), 2)
    except (TypeError, ValueError):
        return None


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _actor(actor: str) -> str:
    return (actor or "admin")[:80]


def _audit(session_factory, actor: str, product_id: str, detail: str) -> None:
    session = session_factory()
    try:
        audit(session, actor or "admin", "howto.generate", "product", product_id, None, {"steps": True}, (detail or "")[:500])
        session.commit()
    except Exception:
        session.rollback()
        log.info("howto audit failed for %s", product_id)
    finally:
        session.close()

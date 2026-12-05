#!/usr/bin/env python3
"""Fetch copyright-free images for Conmart catalog via Openverse + Wikimedia."""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import time
import urllib.parse
from pathlib import Path
from typing import Any, Optional

import pandas as pd
import requests
from PIL import Image
from openpyxl import load_workbook
from io import BytesIO

ROOT = Path("/workspace/catalog")
XLSX_IN = ROOT / "conmart_catalog_differentiated_v3.xlsx"
XLSX_OUT = ROOT / "conmart_catalog_differentiated_v4.xlsx"
IMG_DIR = ROOT / "images"
CACHE_DIR = ROOT / "image_cache"
SEARCH_CACHE = CACHE_DIR / "search_cache.json"
ATTRIB_MD = ROOT / "LICENSE_ATTRIBUTIONS.md"
CHECKLIST_CSV = ROOT / "conmart_image_checklist_v4.csv"

UA = "ConmartCatalogBot/1.0 (contact: arpit@local; construction materials catalog)"
HEADERS = {"User-Agent": UA, "Accept": "application/json"}
SLEEP = 0.35  # polite delay between API calls
IMG_SLEEP = 0.2

IMG_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Reject these domains/patterns (retailer scrapes)
REJECT_URL_SUBSTR = [
    "home-run.co", "homerun", "cdn.shopify", "myshopify",
    "amazon.com", "amazon.in", "flipkart", "indiamart",
]
REJECT_TITLE_RE = re.compile(r"\b(packshot|product\s*shot|sku|barcode)\b", re.I)

# Parent-category fallback search queries (construction-relevant)
PARENT_QUERIES = {
    "Cement & Binders": "cement bags construction",
    "Waterproofing & Sealants": "waterproofing membrane construction",
    "Hand Tools & Hardware": "hand tools workshop",
    "Power Tools": "power drill tool",
    "Electrical & Lighting": "electrical wiring switch",
    "Plumbing & Sanitary": "plumbing pipes faucet",
    "Paints & Finishes": "paint cans brushes",
    "Plywood & Boards": "plywood sheets wood",
    "Adhesives & Tapes": "construction adhesive tape",
    "Tiling & Adhesives": "ceramic tiles adhesive",
    "Door & Glass Hardware": "door lock hardware",
    "Furniture & Cabinet Hardware": "cabinet hinge hardware",
    "CCTV & Networking": "security camera cctv",
    "Safety & PPE": "safety helmet construction",
    "Cleaning & Chemicals": "cleaning chemicals bottles",
    "General Construction Materials": "construction materials building site",
    "Services & Charges": "construction site building",
}

# Keyword overrides for specific category name fragments → better Openverse queries
CATEGORY_QUERY_OVERRIDES = {
    "ppc cement": "portland cement bags",
    "opc 53": "cement bags construction",
    "opc 43": "cement bags construction",
    "white cement": "white cement powder",
    "tile adhesive": "tile adhesive bag",
    "vitrified": "tile adhesive flooring",
    "angle grinder": "angle grinder tool",
    "drill": "cordless drill power tool",
    "hammer": "rotary hammer drill",
    "saw": "circular saw power tool",
    "plywood": "plywood sheet stack",
    "marine plywood": "marine plywood wood",
    "laminate": "laminate wood sheet",
    "mdf": "mdf board wood",
    "particle": "particle board wood",
    "paint": "paint cans emulsion",
    "emulsion": "wall paint emulsion cans",
    "primer": "paint primer can",
    "wood polish": "wood polish varnish",
    "distemper": "wall paint brush",
    "waterproof": "waterproofing coating",
    "damp proof": "damp proofing wall",
    "crack fill": "wall crack repair putty",
    "putty": "wall putty construction",
    "cpvc": "cpvc pipe fittings",
    "pvc": "pvc pipe plumbing",
    "brass": "brass pipe fitting",
    "faucet": "chrome faucet tap",
    "mixer": "bathroom faucet mixer",
    "bib cock": "bib cock tap outdoor",
    "stop cock": "stop cock valve plumbing",
    "angle and stop": "angular stop cock faucet",
    "basin": "bathroom wash basin sink",
    "wash basin": "ceramic wash basin",
    "wall hung wc": "wall hung toilet ceramic",
    "cistern": "toilet cistern flush",
    "shower": "hand shower bathroom",
    "sink cock": "kitchen sink faucet",
    "ss sink": "stainless steel kitchen sink",
    "kitchen basket": "kitchen cabinet basket",
    "chimney": "kitchen chimney hood",
    "wire": "electrical copper wire cable",
    "cable": "ethernet lan cable",
    "cat6": "cat6 ethernet cable",
    "switch": "electrical wall switch",
    "modular": "modular electrical switch",
    "distribution board": "electrical distribution board",
    "conduit": "electrical conduit pipe",
    "junction": "electrical junction box",
    "spotlight": "led spotlight ceiling",
    "cob": "led cob spotlight",
    "ceiling fan": "ceiling fan electrical",
    "poe": "network switch ethernet",
    "cctv": "cctv security camera",
    "dome camera": "ip dome security camera",
    "dvr": "digital video recorder security",
    "lock": "door lock deadbolt",
    "deadbolt": "deadbolt door lock",
    "hinge": "door hinge metal",
    "glass patch": "glass door fitting hardware",
    "pliers": "pliers hand tool",
    "screwdriver": "screwdriver hand tool",
    "spanner": "spanner wrench tool",
    "cutting blade": "cutting disc angle grinder",
    "tape": "adhesive packing tape",
    "barricade": "caution barricade tape",
    "clamp": "metal clamp tool",
    "safety": "construction safety helmet",
    "helmet": "safety hard hat",
    "glove": "work safety gloves",
    "drawer": "drawer slide channel",
    "telescopic": "drawer slide telescopic",
    "waste bin": "kitchen waste bin",
    "bottle trap": "bottle trap plumbing",
    "connection pipe": "flexible hose plumbing",
    "valve": "ball valve plumbing",
    "elbow": "pipe elbow fitting",
    "tee": "pipe tee fitting",
    "adaptor": "pipe adaptor fitting",
    "solvent": "pvc solvent cement",
    "anchor": "chemical anchor bolt",
    "nailer": "nail gun power tool",
    "router": "wood router power tool",
    "blank plate": "electrical blank plate",
    "bell push": "doorbell push button",
    "holder": "lamp holder electrical",
    "lug": "cable lug electrical",
    "gland": "cable gland electrical",
    "coaxial": "coaxial cable cctv",
    "storage rack": "metal storage shelving",
    "anti-skid": "anti slip mat rubber",
    "aluminium profile": "aluminium extrusion profile",
    "shutter": "aluminium shutter profile",
    "pullout": "kitchen cabinet pullout",
    "cutlery": "cutlery tray kitchen",
    "dish": "dish drying rack",
    "detergent": "detergent holder kitchen",
    "gas pump": "gas spring bed lift",
    "lift-up": "cabinet lift up hinge",
    "light driver": "led driver power supply",
    "cargo": "cargo clamp connector",
    "boilo": "wood board panel",
    "calibrated": "plywood sheet calibrated",
    "fr-lsh": "low smoke electrical wire",
    "single core": "single core electrical wire",
    "wall mixer": "wall mixer faucet bathroom",
    "diverter": "shower diverter faucet",
    "bath tub": "bathtub spout faucet",
    "bathroom cleaner": "bathroom cleaning product",
    "wood adhesive": "wood glue adhesive",
    "construction adhesive": "construction adhesive tube",
    "tile": "ceramic floor tiles",
    "uncategorized": "construction building materials",
}


def normalize_query_key(text: str) -> str:
    t = text.lower().strip()
    t = re.sub(r"[^a-z0-9\s/+&-]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def build_search_query(category_name: str, parent: str) -> str:
    cn = category_name.lower()
    # longest matching override first
    matches = [(k, v) for k, v in CATEGORY_QUERY_OVERRIDES.items() if k in cn]
    if matches:
        matches.sort(key=lambda x: len(x[0]), reverse=True)
        return matches[0][1]
    # simplify category name into a search phrase
    cleaned = re.sub(r"\(.*?\)", "", category_name)
    cleaned = re.sub(r"\band\b", " ", cleaned, flags=re.I)
    cleaned = re.sub(r"[^A-Za-z0-9\s]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    words = cleaned.split()
    if len(words) > 5:
        cleaned = " ".join(words[:5])
    if cleaned:
        return cleaned.lower()
    return PARENT_QUERIES.get(parent, "construction materials")


def load_cache() -> dict:
    if SEARCH_CACHE.exists():
        return json.loads(SEARCH_CACHE.read_text())
    return {}


def save_cache(cache: dict) -> None:
    SEARCH_CACHE.write_text(json.dumps(cache, indent=2))


def is_rejected(result: dict) -> bool:
    url = (result.get("url") or "").lower()
    land = (result.get("foreign_landing_url") or "").lower()
    title = result.get("title") or ""
    for s in REJECT_URL_SUBSTR:
        if s in url or s in land:
            return True
    # require license
    lic = (result.get("license") or "").lower()
    if lic not in ("cc0", "pdm", "by", "by-sa", "cc0", "publicdomain"):
        # Openverse may use short codes
        if not any(x in lic for x in ("cc0", "pdm", "by", "sa", "public")):
            return True
    # skip NC/ND if present
    if "nc" in lic.split("-") or "nd" in lic.split("-"):
        return True
    if REJECT_TITLE_RE.search(title) and "cement" not in title.lower():
        # allow generic titles; only reject obvious packshots when combined with retailer cues
        pass
    return False


def openverse_search(query: str, session: requests.Session, cache: dict) -> Optional[dict]:
    key = f"ov::{normalize_query_key(query)}"
    if key in cache and cache[key].get("status") in ("ok", "empty"):
        return cache[key].get("result")

    params = {
        "q": query,
        "license": "cc0,pdm,by,by-sa",
        "page_size": 12,
        "mature": "false",
    }
    url = "https://api.openverse.org/v1/images/"
    try:
        time.sleep(SLEEP)
        r = session.get(url, params=params, headers=HEADERS, timeout=30)
        if r.status_code == 429:
            print(f"  RATE LIMIT Openverse for '{query}', sleeping 20s")
            time.sleep(20)
            r = session.get(url, params=params, headers=HEADERS, timeout=30)
        r.raise_for_status()
        data = r.json()
        results = data.get("results") or []
        chosen = None
        for res in results:
            if is_rejected(res):
                continue
            # prefer construction-ish: has decent size
            w = res.get("width") or 0
            h = res.get("height") or 0
            if w and h and (w < 200 or h < 200):
                continue
            chosen = res
            break
        if chosen:
            cache[key] = {"status": "ok", "result": chosen, "query": query}
        else:
            cache[key] = {"status": "empty", "result": None, "query": query}
        save_cache(cache)
        return chosen
    except Exception as e:
        print(f"  Openverse error for '{query}': {e}")
        cache[key] = {"status": "error", "result": None, "query": query, "error": str(e)}
        save_cache(cache)
        return None


def wikimedia_search(query: str, session: requests.Session, cache: dict) -> Optional[dict]:
    key = f"wm::{normalize_query_key(query)}"
    if key in cache and cache[key].get("status") in ("ok", "empty"):
        return cache[key].get("result")

    api = "https://commons.wikimedia.org/w/api.php"
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": f"filetype:bitmap {query}",
        "gsrlimit": 10,
        "gsrnamespace": 6,
        "prop": "imageinfo|info",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": 1200,
    }
    try:
        time.sleep(SLEEP)
        r = session.get(api, params=params, headers=HEADERS, timeout=30)
        r.raise_for_status()
        pages = (r.json().get("query") or {}).get("pages") or {}
        chosen = None
        for page in pages.values():
            infos = page.get("imageinfo") or []
            if not infos:
                continue
            info = infos[0]
            ext = info.get("extmetadata") or {}
            lic_short = (ext.get("LicenseShortName") or {}).get("value") or ""
            lic_lower = lic_short.lower().replace(" ", "")
            # Accept PD, CC0, CC-BY, CC-BY-SA
            ok = False
            mapped = None
            if "publicdomain" in lic_lower or lic_lower in ("pd", "pdm"):
                ok, mapped = True, "pdm"
            elif "cc0" in lic_lower:
                ok, mapped = True, "cc0"
            elif "cc-by-sa" in lic_lower or "ccbysa" in lic_lower:
                if "nc" not in lic_lower and "nd" not in lic_lower:
                    ok, mapped = True, "by-sa"
            elif "cc-by" in lic_lower or lic_lower.startswith("ccby"):
                if "nc" not in lic_lower and "nd" not in lic_lower and "sa" not in lic_lower:
                    ok, mapped = True, "by"
            if not ok:
                continue
            url = info.get("url") or info.get("thumburl")
            if not url:
                continue
            if any(s in url.lower() for s in REJECT_URL_SUBSTR):
                continue
            artist = (ext.get("Artist") or {}).get("value") or "Unknown"
            # strip HTML from artist
            artist = re.sub(r"<[^>]+>", "", artist).strip()[:120]
            title = page.get("title") or query
            chosen = {
                "title": title,
                "url": url,
                "foreign_landing_url": f"https://commons.wikimedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
                "creator": artist,
                "license": mapped,
                "license_version": "",
                "license_url": (ext.get("LicenseUrl") or {}).get("value") or "",
                "attribution": f'"{title}" by {artist} — {lic_short}',
                "provider": "wikimedia",
                "source": "wikimedia",
                "width": info.get("width"),
                "height": info.get("height"),
            }
            break
        if chosen:
            cache[key] = {"status": "ok", "result": chosen, "query": query}
        else:
            cache[key] = {"status": "empty", "result": None, "query": query}
        save_cache(cache)
        return chosen
    except Exception as e:
        print(f"  Wikimedia error for '{query}': {e}")
        cache[key] = {"status": "error", "result": None, "query": query, "error": str(e)}
        save_cache(cache)
        return None


def download_to_webp(url: str, dest: Path, session: requests.Session) -> bool:
    if dest.exists() and dest.stat().st_size > 1000:
        return True
    try:
        time.sleep(IMG_SLEEP)
        # Wikimedia prefers a descriptive UA
        hdrs = {"User-Agent": UA}
        r = session.get(url, headers=hdrs, timeout=60, stream=True)
        if r.status_code != 200:
            print(f"  download fail {r.status_code}: {url[:80]}")
            return False
        data = r.content
        if len(data) < 500:
            return False
        # Convert to webp
        try:
            im = Image.open(BytesIO(data))
            im = im.convert("RGB") if im.mode not in ("RGB", "L") else im.convert("RGB")
            # resize if huge
            max_side = 1600
            w, h = im.size
            if max(w, h) > max_side:
                ratio = max_side / max(w, h)
                im = im.resize((int(w * ratio), int(h * ratio)), Image.Resampling.LANCZOS)
            dest.parent.mkdir(parents=True, exist_ok=True)
            im.save(dest, "WEBP", quality=85, method=4)
            return True
        except Exception as e:
            # save raw as fallback then try again
            tmp = dest.with_suffix(".bin")
            tmp.write_bytes(data)
            try:
                im = Image.open(tmp)
                im = im.convert("RGB")
                im.save(dest, "WEBP", quality=85)
                tmp.unlink(missing_ok=True)
                return True
            except Exception as e2:
                print(f"  convert fail: {e} / {e2}")
                tmp.unlink(missing_ok=True)
                return False
    except Exception as e:
        print(f"  download error: {e}")
        return False


def license_label(res: dict) -> str:
    lic = res.get("license") or ""
    ver = res.get("license_version") or ""
    if lic in ("cc0", "pdm"):
        return lic.upper() if lic == "cc0" else "Public Domain (PDM)"
    if lic == "by":
        return f"CC-BY-{ver}" if ver else "CC-BY"
    if lic == "by-sa":
        return f"CC-BY-SA-{ver}" if ver else "CC-BY-SA"
    return lic


def main():
    print("Loading catalog...")
    products = pd.read_excel(XLSX_IN, sheet_name="Products")
    checklist = pd.read_excel(XLSX_IN, sheet_name="Image_Checklist")
    cats_df = (
        products.groupby(["category_sku", "category_name", "parent_category"])
        .size()
        .reset_index(name="n")
    )

    # Build unique search keys: prefer category-level; collapse identical queries
    cat_to_query: dict[str, str] = {}
    query_to_cats: dict[str, list[str]] = {}
    for _, row in cats_df.iterrows():
        q = build_search_query(row["category_name"], row["parent_category"])
        qn = normalize_query_key(q)
        cat_to_query[row["category_sku"]] = qn
        query_to_cats.setdefault(qn, []).append(row["category_sku"])
        # store display query
        query_to_cats.setdefault("_display", {})
        if isinstance(query_to_cats["_display"], dict):
            query_to_cats["_display"][qn] = q

    display = query_to_cats.pop("_display", {})
    unique_queries = sorted(set(cat_to_query.values()))
    print(f"Products: {len(products)}, Categories: {len(cats_df)}, Unique search keys: {len(unique_queries)}")

    cache = load_cache()
    session = requests.Session()

    # Map query_key -> result metadata + local file
    query_results: dict[str, dict] = {}

    for i, qn in enumerate(unique_queries, 1):
        q = display.get(qn, qn)
        print(f"[{i}/{len(unique_queries)}] Search: {q}")
        res = openverse_search(q, session, cache)
        if not res:
            # try parent fallback if we can infer parent from first cat
            first_cat = query_to_cats[qn][0]
            parent = cats_df.loc[cats_df["category_sku"] == first_cat, "parent_category"].iloc[0]
            fb = PARENT_QUERIES.get(parent, "construction materials building")
            if normalize_query_key(fb) != qn:
                print(f"  fallback parent query: {fb}")
                res = openverse_search(fb, session, cache)
        if not res:
            print(f"  trying Wikimedia: {q}")
            res = wikimedia_search(q, session, cache)
        if not res:
            # last resort parent via wiki
            first_cat = query_to_cats[qn][0]
            parent = cats_df.loc[cats_df["category_sku"] == first_cat, "parent_category"].iloc[0]
            fb = PARENT_QUERIES.get(parent, "construction site")
            res = wikimedia_search(fb, session, cache)

        if not res:
            print(f"  NO IMAGE for {q}")
            query_results[qn] = {"ok": False}
            continue

        # filename by first category sku of this query group (shared)
        primary_cat = sorted(query_to_cats[qn])[0]
        fname = f"{primary_cat}.webp"
        dest = IMG_DIR / fname
        ok = download_to_webp(res["url"], dest, session)
        if not ok:
            # try thumbnail if present
            thumb = res.get("thumbnail")
            if thumb:
                ok = download_to_webp(thumb, dest, session)
        if not ok:
            print(f"  DOWNLOAD FAILED for {q}")
            query_results[qn] = {"ok": False}
            continue

        meta = {
            "ok": True,
            "file": fname,
            "rel_path": f"images/{fname}",
            "abs_path": str(dest),
            "license": license_label(res),
            "license_raw": res.get("license"),
            "creator": res.get("creator") or "Unknown",
            "title": res.get("title") or "",
            "source_url": res.get("foreign_landing_url") or res.get("url"),
            "image_url": res.get("url"),
            "attribution": res.get("attribution")
            or f'"{res.get("title")}" by {res.get("creator")} — {license_label(res)}',
            "provider": res.get("provider") or res.get("source") or "",
            "query": q,
            "match_quality": "category_related_open_license",
            "categories": query_to_cats[qn],
        }
        query_results[qn] = meta
        print(f"  OK → {fname} [{meta['license']}] {meta['creator'][:40]}")

    # Assign to products
    print("\nAssigning to products...")
    filled = 0
    attributions: list[dict] = []
    seen_files: set[str] = set()

    # ensure columns
    for col in ("image_url", "image_status", "image_source_note"):
        if col not in products.columns:
            products[col] = None

    for idx, prow in products.iterrows():
        csku = prow["category_sku"]
        qn = cat_to_query.get(csku)
        meta = query_results.get(qn) if qn else None
        if not meta or not meta.get("ok"):
            # ultimate fallback: parent image if any query for sibling worked — try parent query file
            parent = prow["parent_category"]
            # find any successful result for same parent
            sibs = cats_df[cats_df["parent_category"] == parent]["category_sku"].tolist()
            fallback_meta = None
            for s in sibs:
                sq = cat_to_query.get(s)
                if sq and query_results.get(sq, {}).get("ok"):
                    fallback_meta = query_results[sq]
                    break
            if not fallback_meta:
                products.at[idx, "image_status"] = "missing"
                continue
            meta = fallback_meta
            match_q = "parent_related_open_license"
        else:
            match_q = meta["match_quality"]

        rel = meta["rel_path"]
        note = (
            f"{meta['license']} | creator: {meta['creator']} | "
            f"source: {meta['source_url']} | {meta['attribution']} | "
            f"match_quality: {match_q} | shared_file: {meta['file']} | "
            f"search: {meta['query']}"
        )
        products.at[idx, "image_url"] = rel
        products.at[idx, "image_status"] = "filled_cc"
        products.at[idx, "image_source_note"] = note
        filled += 1

        if meta["file"] not in seen_files:
            seen_files.add(meta["file"])
            attributions.append(meta)

        # checklist update
        cidx = checklist.index[checklist["product_sku"] == prow["product_sku"]]
        if len(cidx):
            ci = cidx[0]
            checklist.at[ci, "image_url"] = rel
            checklist.at[ci, "image_file_name"] = meta["file"]
            checklist.at[ci, "image_status"] = "done"
            checklist.at[ci, "rights_ok"] = "yes"
            checklist.at[ci, "notes"] = (
                f"{meta['license']}; {meta['creator']}; {meta['source_url']}; "
                f"attr: {meta['attribution']}"
            )

    # Also update Variants image fields to inherit
    variants = pd.read_excel(XLSX_IN, sheet_name="Variants")
    sku_to_img = dict(zip(products["product_sku"], products["image_url"]))
    sku_to_status = dict(zip(products["product_sku"], products["image_status"]))
    for idx, vrow in variants.iterrows():
        psku = vrow["product_sku"]
        if sku_to_img.get(psku) and pd.notna(sku_to_img[psku]):
            variants.at[idx, "image_url"] = sku_to_img[psku]
            variants.at[idx, "image_status"] = "inherit_filled_cc"

    # Write attributions markdown
    lines = [
        "# Conmart Catalog Image License Attributions",
        "",
        "All images sourced from Openverse and/or Wikimedia Commons under open licenses",
        "(CC0, Public Domain, CC-BY, CC-BY-SA). No HomeRun/Shopify CDN images used.",
        "",
        f"Generated: 2026-09-20 Asia/Calcutta",
        f"Unique image files: {len(seen_files)}",
        f"Products with images: {filled}/{len(products)}",
        "",
        "| File | License | Creator | Title | Source | Used by categories | Search query |",
        "|------|---------|---------|-------|--------|-------------------|--------------|",
    ]
    for m in sorted(attributions, key=lambda x: x["file"]):
        cats = ", ".join(m.get("categories") or [])
        title = (m.get("title") or "").replace("|", "/")[:60]
        creator = (m.get("creator") or "").replace("|", "/")[:40]
        src = (m.get("source_url") or "").replace("|", "/")
        lines.append(
            f"| `{m['file']}` | {m['license']} | {creator} | {title} | {src} | {cats} | {m.get('query','')} |"
        )
    lines.append("")
    lines.append("## Per-product notes")
    lines.append("")
    lines.append("See `image_source_note` column in Products sheet of v4 workbook, and Image_Checklist notes.")
    ATTRIB_MD.write_text("\n".join(lines))

    checklist.to_csv(CHECKLIST_CSV, index=False)

    # Write full workbook preserving other sheets
    print("Writing v4 workbook...")
    xl = pd.ExcelFile(XLSX_IN)
    with pd.ExcelWriter(XLSX_OUT, engine="openpyxl") as writer:
        for sheet in xl.sheet_names:
            if sheet == "Products":
                products.to_excel(writer, sheet_name=sheet, index=False)
            elif sheet == "Variants":
                variants.to_excel(writer, sheet_name=sheet, index=False)
            elif sheet == "Image_Checklist":
                checklist.to_excel(writer, sheet_name=sheet, index=False)
            elif sheet == "Changelog":
                # append changelog row
                ch = pd.read_excel(XLSX_IN, sheet_name=sheet)
                col = ch.columns[0]
                extra = pd.DataFrame({
                    col: [
                        "v4 — 2026-09-20 20:23 Asia/Calcutta",
                        "Images: filled from Openverse/Wikimedia CC0/PD/CC-BY/CC-BY-SA (category-shared).",
                        f"Coverage: {filled}/{len(products)} products; {len(seen_files)} unique image files.",
                        "ZERO HomeRun/Shopify URLs. See LICENSE_ATTRIBUTIONS.md.",
                    ]
                })
                pd.concat([ch, extra], ignore_index=True).to_excel(writer, sheet_name=sheet, index=False)
            else:
                pd.read_excel(XLSX_IN, sheet_name=sheet).to_excel(writer, sheet_name=sheet, index=False)

    # Save query results summary
    (CACHE_DIR / "query_results_summary.json").write_text(
        json.dumps({k: {kk: vv for kk, vv in v.items() if kk != "categories" or True}
                    for k, v in query_results.items()}, indent=2, default=str)
    )

    coverage = 100.0 * filled / len(products)
    print("\n=== DONE ===")
    print(f"Coverage: {filled}/{len(products)} ({coverage:.1f}%)")
    print(f"Unique image files: {len(seen_files)}")
    print(f"Workbook: {XLSX_OUT}")
    print(f"Checklist CSV: {CHECKLIST_CSV}")
    print(f"Attributions: {ATTRIB_MD}")

    # Sample 10 mappings
    sample = products[products["image_status"] == "filled_cc"].head(10)
    print("\nSample mappings:")
    for _, r in sample.iterrows():
        print(f"  {r['product_sku']} → {r['image_url']} | {str(r['image_source_note'])[:100]}")


if __name__ == "__main__":
    main()

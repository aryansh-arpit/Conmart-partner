# Adds product-page details to catalog.snapshot.ts: full details text, description,
# manufacturer, parsed specs, FAQs and "Frequently used with this" add-ons.
# Pages are read from ../pages/<slug>.html when present, otherwise fetched politely
# (4 at a time) from www.conmart.in/p/<slug>.
import json, os, re, html, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from specparse import extract_details, norm  # noqa: E402

BASE = "https://www.conmart.in"
SNAP = os.path.join(HERE, "../packages/shared/src/catalog.snapshot.ts")
PAGES = os.path.join(HERE, "../pages")


def fetch(slug):
    path = os.path.join(PAGES, slug + ".html")
    if os.path.exists(path):
        return open(path, encoding="utf-8").read()
    for i in range(4):
        try:
            req = urllib.request.Request(BASE + "/p/" + slug, headers={"user-agent": "ConmartMobileSnapshot/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read().decode("utf-8")
            os.makedirs(PAGES, exist_ok=True)
            open(path, "w", encoding="utf-8").write(text)
            return text
        except Exception:
            time.sleep(0.6 * (i + 1))
    return None


def text_of(fragment):
    return norm(html.unescape(re.sub(r"<[^>]+>", " ", fragment.replace("<!-- -->", ""))))


def catalog_image_path(url):
    if not url:
        return url
    parsed = urllib.parse.urlparse(url)
    if parsed.path.startswith("/public/"):
        return parsed.path
    return url


def rupees_to_paise(s):
    m = re.search(r"[\d,.]+" , s or "")
    return int(round(float(m.group(0).replace(",", "")) * 100)) if m else 0


def parse_faqs(h):
    m = re.search(r"<summary[^>]*>\s*FAQs\s*</summary>(.*?)</details>", h, re.S)
    if not m:
        return []
    inner = m.group(1)
    if "No FAQs" in inner:
        return []
    faqs = []
    # Accordion items: <details><summary>Q</summary>A</details>
    for q, a in re.findall(r"<summary[^>]*>(.*?)</summary>(.*?)</details>", inner, re.S):
        if text_of(q) and text_of(a):
            faqs.append({"question": text_of(q), "answer": text_of(a)})
    if faqs:
        return faqs
    # Definition lists
    dts = re.findall(r"<dt[^>]*>(.*?)</dt>\s*<dd[^>]*>(.*?)</dd>", inner, re.S)
    for q, a in dts:
        faqs.append({"question": text_of(q), "answer": text_of(a)})
    if faqs:
        return faqs
    # Question/answer pairs in headings + paragraphs or bold + text
    blocks = re.findall(r"<(h[2-5]|p|div|li|span)[^>]*>(.*?)</\1>", inner, re.S)
    texts = [text_of(b[1]) for b in blocks if text_of(b[1])]
    for i in range(0, len(texts) - 1, 2):
        faqs.append({"question": texts[i], "answer": texts[i + 1]})
    return faqs


def parse_addons(h):
    i = h.find("Frequently used with this")
    if i < 0:
        return []
    end = h.find("</section>", i)
    sec = h[i:end if end > 0 else len(h)]
    out = []
    for chunk in sec.split('<div class="w-[148px]')[1:]:
        href = re.search(r'href="/p/([^"?#]+)"', chunk)
        title = re.search(r'<a[^>]*line-clamp-2[^>]*>(.*?)</a>', chunk, re.S)
        prices = re.findall(r"<p class=\"([^\"]*)\">(₹[^<]*)</p>", chunk)
        price = None
        compare = None
        for cls, val in prices:
            if "line-through" in cls:
                compare = rupees_to_paise(val)
            elif price is None:
                price = rupees_to_paise(val)
        reason = re.search(r'<p class="px-1 pt-1[^"]*">(.*?)</p>', chunk, re.S)
        img = re.search(r'<img[^>]*\ssrc="([^"]+)"', chunk)
        image = None
        if img:
            src = html.unescape(img.group(1))
            um = re.search(r"[?&]url=([^&]+)", src)
            image = catalog_image_path(urllib.parse.unquote(um.group(1)) if um else (BASE + src if src.startswith("/") else src))
        out.append({
            "slug": html.unescape(href.group(1)) if href else None,
            "title": text_of(title.group(1)) if title else "",
            "pricePaise": price or 0,
            "comparePaise": compare if compare and price and compare > price else None,
            "reason": text_of(reason.group(1)) if reason else "",
            "image": image,
        })
    return out


src = open(SNAP, encoding="utf-8").read()
data = json.loads(src[src.index("export const CATALOG_SNAPSHOT"):].split("=", 1)[1].rstrip().rstrip(";"))
products = data["products"]
with ThreadPoolExecutor(4) as ex:
    pages = list(ex.map(lambda p: fetch(p["slug"]), products))

missing = 0
for p, h in zip(products, pages):
    for k in ("detailsText", "descriptionText", "manufacturer", "specs", "faqs", "addons"):
        p.pop(k, None)
    p["images"] = [catalog_image_path(url) for url in p.get("images") or []]
    if not h:
        missing += 1
        p.update({"detailsText": "", "descriptionText": "", "manufacturer": "", "specs": [], "faqs": [], "addons": []})
        continue
    d = extract_details(h)
    p["detailsText"] = d["detailsText"]
    p["descriptionText"] = d["description"]
    p["manufacturer"] = d["manufacturer"]
    p["specs"] = d["specs"]
    p["faqs"] = parse_faqs(h)
    p["addons"] = parse_addons(h)

header = """// GENERATED by scripts/crawl-catalog.mjs (+ scripts/enrich_snapshot.py) from www.conmart.in. Do not edit by hand.
export type SnapshotSpec = { label: string; value: string };
export type SnapshotFaq = { question: string; answer: string };
export type SnapshotAddon = {
  slug: string | null;
  title: string;
  pricePaise: number;
  comparePaise: number | null;
  reason: string;
  image: string | null;
};
export type SnapshotProduct = {
  slug: string;
  sku: string | null;
  title: string;
  brand: string;
  description: string;
  pricePaise: number;
  comparePaise: number | null;
  inStock: boolean;
  images: string[];
  categorySlug: string | null;
  subCategorySlug: string | null;
  subCategoryName: string | null;
  detailsText: string;
  descriptionText: string;
  manufacturer: string;
  specs: SnapshotSpec[];
  faqs: SnapshotFaq[];
  addons: SnapshotAddon[];
};
export type SnapshotCategory = { slug: string; name: string };
export type CatalogSnapshot = { generatedAt: string; source: string; categories: SnapshotCategory[]; products: SnapshotProduct[] };
"""
data["generatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
open(SNAP, "w", encoding="utf-8").write(header + "export const CATALOG_SNAPSHOT: CatalogSnapshot = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n")

n = len(products)
print("products", n, "missingPages", missing)
print("withSpecs>=5", sum(1 for p in products if len(p["specs"]) >= 5), "withSpecs>=1", sum(1 for p in products if p["specs"]),
      "withDescription", sum(1 for p in products if p["descriptionText"]), "withManufacturer", sum(1 for p in products if p["manufacturer"]),
      "withFaqs", sum(1 for p in products if p["faqs"]), "withAddons", sum(1 for p in products if p["addons"]),
      "addonItems", sum(len(p["addons"]) for p in products))

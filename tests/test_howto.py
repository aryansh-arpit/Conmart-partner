"""How-to pictorial: review before drawing, full product update, no secrets in logs."""

import copy
import io
import json
import re
import time

import httpx
import pytest
from PIL import Image, ImageDraw

from app.config import CITIES
from app.howto.compose import DEVA, LATIN, compose_bytes, draw_mixed, font, text_runs
from app.howto.errors import HowToError
from app.howto.prompts import IMAGE_RULE, SYSTEM_PROMPT, search_query
from app.howto.providers import HttpProviders
from app.howto.service import attach_body, attach_picture, rank_sources
from app.inventory.billing import upload_root
from app.inventory.hyperzod import HyperzodStock
from app.models import CatalogProduct, CategoryCache
from tests.conftest import login

SECRET = "sk-SECRETVALUE123456"
STORE_SECRET = "hz-SUPERSECRET99"


def _csrf(page: str) -> str:
    return re.search(r'name="csrf" value="([^"]+)"', page).group(1)


def _png() -> bytes:
    image = Image.new("RGB", (64, 64), "white")
    draw = ImageDraw.Draw(image)
    draw.line([(8, 8), (56, 56)], fill="black", width=3)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


STEPS = [
    {"n": 1, "en": "Clean the surface of dust and loose paint.", "hi": "सतह से धूल और ढीला पेंट हटाएँ।", "art_prompt": "a hand brushing dust off a bare wall"},
    {"n": 2, "en": "Mix the powder into clean water until smooth.", "hi": "पाउडर को साफ पानी में मिलाकर चिकना करें।", "art_prompt": "a bucket of paste and a hand mixer"},
    {"n": 3, "en": "Let the mix rest, then stir it again.", "hi": "मिश्रण को थोड़ी देर रखें, फिर चलाएँ।", "art_prompt": "a bucket of paste beside a clock"},
    {"n": 4, "en": "Spread it and press the material into place.", "hi": "इसे फैलाएँ और सामग्री को दबाकर लगाएँ।", "art_prompt": "a hand pressing a tile onto a wall"},
]


class FakeProviders:
    def __init__(self, boom: str = ""):
        self.boom = boom
        self.draws = []
        self.queries = []
        self.briefs = []

    def problem(self, kind: str) -> str:
        return ""

    def search(self, query: str) -> list[dict]:
        self.queries.append(query)
        if self.boom == "search":
            raise RuntimeError(f"search failed {SECRET} {STORE_SECRET}")
        return [
            {
                "url": "https://brand.example/laticrete-305-tds.pdf",
                "title": "LATAFIX 305 technical data sheet",
                "content": "Clean the surface. Mix the powder into water. Rest the mix. Spread and press. Grout the joints later.",
            }
        ]

    def write_steps(self, brief: dict) -> dict:
        self.briefs.append(brief)
        if self.boom == "write":
            raise RuntimeError(f"writer failed {SECRET} {STORE_SECRET}")
        footer = (
            "Source: brand.example"
            if brief.get("source_type") == "web_search"
            else "Method: shared by Conmart team - check the bag for details"
        )
        return {
            "short_title": brief.get("name") or "How to use",
            "footer_source": footer,
            "confidence": "medium",
            "needs_review": True,
            "steps": copy.deepcopy(STEPS),
        }

    def draw(self, prompt: str) -> bytes:
        self.draws.append(prompt)
        if self.boom == "draw":
            raise RuntimeError(f"draw failed {SECRET} {STORE_SECRET}")
        return _png()


def _enable(client, tmp_path, *, inline=True):
    settings = client.app.state.settings
    settings.howto_enabled = True
    settings.howto_inline = inline
    settings.bill_upload_dir = str(tmp_path / "uploads")
    settings.howto_daily_cap = 4
    return settings


def _product(client, product_id="p-putty", name="Asian Paints TruCare Wall Putty") -> str:
    session = client.app.state.session_factory()
    session.add(
        CatalogProduct(
            product_id=product_id,
            sku="PRD-0020",
            name=name,
            unit="Bag",
            price_sell_paise=78000,
            price_buy_paise=60000,
            stock_count=12,
            store_visible=1,
            image_url="https://assets.example/cover.jpg",
            active=1,
            pending=0,
        )
    )
    session.commit()
    session.close()
    return product_id


def _store_product(product_id="p-putty"):
    return {
        "_id": product_id,
        "id": product_id,
        "sku": "PRD-0020",
        "name": "Asian Paints TruCare Wall Putty",
        "language_translation": [
            {"key": "name", "locale": "en", "value": "Asian Paints TruCare Wall Putty"},
            {"key": "description", "locale": "en", "value": "<p>Wall putty</p>"},
        ],
        "product_category": ["cat-putty"],
        "product_pricing": {
            "type": "flat",
            "price_sell": 780,
            "price_buy": 600,
            "price_sell_compare": 850,
            "profit": 180,
            "margin": 23.08,
            "unit": "Bag",
            "tax": 18,
        },
        "sort_order": 2,
        "is_featured": False,
        "status": True,
        "is_quantity_enabled": False,
        "is_inventory_enabled": True,
        "product_inventory": 12,
        "has_product_options": False,
        "product_images": [
            {"file_url": "https://assets.example/cover.jpg", "thumb_url": "https://assets.example/cover.jpg", "is_cover": True}
        ],
        "meta": [{"key": "hsn", "value": "3214"}],
        "created_at": "2026-01-01T00:00:00Z",
        "price_formatted": "₹780",
    }


class RecordingStock:
    def __init__(self, product):
        self.product = copy.deepcopy(product)
        self.updates = []
        self.uploads = []

    def configured(self):
        return True

    def view_product(self, product_id):
        return copy.deepcopy(self.product)

    def upload_image(self, content, filename, content_type):
        self.uploads.append({"filename": filename, "type": content_type, "size": len(content)})
        return {"file_url": "https://cdn.example/howto.png", "thumb_url": "https://cdn.example/howto-thumb.png"}

    def update_product(self, body):
        self.updates.append(copy.deepcopy(body))
        self.product["product_images"] = copy.deepcopy(body["product_images"])
        return {"success": True}


def _ready(client, tmp_path, source="explanation"):
    _enable(client, tmp_path)
    fake = FakeProviders()
    client.app.state.howto_providers = fake
    login(client)
    product_id = _product(client)
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    token = _csrf(page.text)
    data = {"csrf": token, "source": source}
    if source == "explanation":
        data["explanation"] = (
            "Scrape loose paint, wipe the dust, mix the powder into clean water until smooth, "
            "spread a thin coat, let it dry, then sand it."
        )
    drafted = client.post(f"/purchase/catalog/{product_id}/howto/draft", data=data)
    assert drafted.status_code == 200
    assert "Confirm steps" in drafted.text
    token = _csrf(drafted.text)
    review = {
        "csrf": token,
        "short_title": "Asian Paints TruCare Wall Putty",
        "footer_source": "Method: shared by Conmart team - check the bag for details",
    }
    for step in STEPS:
        review[f"en_{step['n']}"] = step["en"]
        review[f"hi_{step['n']}"] = step["hi"]
        review[f"art_{step['n']}"] = step["art_prompt"]
    if source == "web_search":
        review["footer_source"] = "Source: brand.example"
    confirmed = client.post(f"/purchase/catalog/{product_id}/howto/review", data=review)
    assert "Generate picture" in confirmed.text
    return product_id, fake, _csrf(confirmed.text)


def test_flag_off_hides_the_tab_and_refuses_the_route(client, tmp_path):
    login(client)
    product_id = _product(client)
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    assert page.status_code == 200
    assert "tab=howto" not in page.text
    assert "Draft steps" not in page.text
    new = client.get("/purchase/products/new")
    assert "After you save, this product opens on How to use." not in new.text
    missing = client.post(f"/purchase/catalog/{product_id}/howto/draft", data={"source": "explanation"})
    assert missing.status_code == 404


def test_warehouse_cannot_open_or_post_howto(client, tmp_path):
    _enable(client, tmp_path)
    client.app.state.settings.warehouse_password = "wh-pass"
    product_id = _product(client)
    signed = client.post("/login", data={"password": "wh-pass", "desk": "warehouse"}, follow_redirects=False)
    assert signed.status_code == 303
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    assert "Draft steps" not in page.text
    posted = client.post(
        f"/purchase/catalog/{product_id}/howto/draft",
        data={"source": "explanation", "explanation": "x" * 50},
        follow_redirects=False,
    )
    assert posted.status_code == 303
    assert posted.headers["location"].endswith("/purchase")


def test_missing_keys_are_named_and_nothing_is_called(client, tmp_path):
    _enable(client, tmp_path)
    login(client)
    product_id = _product(client)
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    assert "HOWTO_LLM_API_KEY" in page.text
    assert "HOWTO_SEARCH_API_KEY" in page.text
    assert "HOWTO_IMAGE_API_KEY" in page.text
    token = _csrf(page.text)
    drafted = client.post(
        f"/purchase/catalog/{product_id}/howto/draft",
        data={"csrf": token, "source": "web_search"},
    )
    assert "HOWTO_LLM_API_KEY" in drafted.text or "HOWTO_SEARCH_API_KEY" in drafted.text


def test_errors_do_not_record_secrets(client, tmp_path, caplog):
    settings = _enable(client, tmp_path)
    settings.howto_llm_api_key = SECRET
    settings.hyperzod_api_key = STORE_SECRET
    client.app.state.howto_providers = FakeProviders(boom="write")
    login(client)
    product_id = _product(client)
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    with caplog.at_level("INFO"):
        response = client.post(
            f"/purchase/catalog/{product_id}/howto/draft",
            data={
                "csrf": _csrf(page.text),
                "source": "explanation",
                "explanation": "Scrape the wall, mix the powder with water, and spread a thin coat before sanding.",
            },
            follow_redirects=False,
        )
    location = response.headers.get("location", "")
    followed = client.get(location)
    blob = location + followed.text + caplog.text
    folder = upload_root(settings) / "howto" / product_id
    if folder.exists():
        for path in folder.rglob("*"):
            if path.is_file():
                blob += path.read_text(encoding="utf-8", errors="replace")
    assert SECRET not in blob
    assert STORE_SECRET not in blob
    assert "[redacted]" in followed.text


def test_review_is_required_before_generate(client, tmp_path):
    _enable(client, tmp_path)
    fake = FakeProviders()
    client.app.state.howto_providers = fake
    login(client)
    product_id = _product(client)
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    drafted = client.post(
        f"/purchase/catalog/{product_id}/howto/draft",
        data={
            "csrf": _csrf(page.text),
            "source": "explanation",
            "explanation": "Scrape loose paint, wipe dust, mix the powder into water, then spread a thin coat and let it dry.",
        },
    )
    assert "Generate picture" not in drafted.text
    early = client.post(
        f"/purchase/catalog/{product_id}/howto/generate",
        data={"csrf": _csrf(drafted.text)},
    )
    assert "Review the steps" in early.text
    assert fake.draws == []


def test_explanation_generates_a_preview(client, tmp_path):
    product_id, fake, token = _ready(client, tmp_path)
    done = client.post(f"/purchase/catalog/{product_id}/howto/generate", data={"csrf": token})
    assert "Attach" in done.text
    assert "Preview" in done.text
    assert len(fake.draws) == 4
    for prompt in fake.draws:
        assert "Do not draw any text" in prompt
        assert prompt.startswith(IMAGE_RULE)
        assert "Clean the surface" not in prompt
    image = client.get(f"/purchase/catalog/{product_id}/howto/image")
    assert image.status_code == 200
    assert image.headers["content-type"].startswith("image/png")
    picture = Image.open(io.BytesIO(image.content))
    assert picture.size == (1080, 1080)
    assert picture.mode == "RGB"
    assert picture.getpixel((16, 90)) == (0, 0, 0)
    assert picture.getpixel((2, 2)) == (255, 255, 255)


def test_web_search_keeps_the_source_and_skips_cities(client, tmp_path):
    product_id, fake, _token = _ready(client, tmp_path, source="web_search")
    assert fake.queries
    brief = fake.briefs[0]
    packed = json.dumps(brief, ensure_ascii=False) + " " + " ".join(fake.queries)
    for city in CITIES:
        assert city not in packed
        assert city not in SYSTEM_PROMPT
    assert "price" not in brief
    assert brief["sources"][0]["url"] == "https://brand.example/laticrete-305-tds.pdf"
    folder = upload_root(client.app.state.settings) / "howto" / product_id
    spec = json.loads((folder / "steps.json").read_text(encoding="utf-8"))
    assert spec["source"]["type"] == "web_search"
    assert spec["source"]["urls"] == ["https://brand.example/laticrete-305-tds.pdf"]
    assert spec["reviewed"] is True


def test_preview_attach_does_not_write_to_the_store(client, tmp_path):
    product_id, _fake, token = _ready(client, tmp_path)
    client.post(f"/purchase/catalog/{product_id}/howto/generate", data={"csrf": token})
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    stock = RecordingStock(_store_product(product_id))
    client.app.state.stock = stock
    assert client.app.state.settings.catalog_write_dry_run is True
    attached = client.post(f"/purchase/catalog/{product_id}/howto/attach", data={"csrf": _csrf(page.text)})
    assert "live product was not changed" in attached.text
    assert stock.updates == []
    assert stock.uploads == []


def test_attach_sends_the_full_product_and_keeps_cover_price_and_stock(client, tmp_path):
    product_id, _fake, token = _ready(client, tmp_path)
    client.post(f"/purchase/catalog/{product_id}/howto/generate", data={"csrf": token})
    settings = client.app.state.settings
    settings.catalog_write_dry_run = False
    settings.hyperzod_api_key = STORE_SECRET
    settings.hyperzod_tenant_id = "9055"
    settings.hyperzod_merchant_id = "merchant-1"
    current = _store_product(product_id)
    seen = {"views": 0}

    def handler(request: httpx.Request):
        assert STORE_SECRET not in str(request.url)
        if request.url.path == "/upload":
            assert request.headers.get("x-api-key") == STORE_SECRET
            return httpx.Response(200, json={"data": {"file_url": "https://cdn.example/howto.png", "thumb_url": "https://cdn.example/howto-thumb.png"}})
        if request.url.path.endswith("/view"):
            seen["views"] += 1
            return httpx.Response(200, json={"success": True, "data": current})
        if request.url.path.endswith("/update"):
            body = json.loads(request.content)
            seen["body"] = body
            updated = copy.deepcopy(current)
            updated["product_images"] = body["product_images"]
            seen["updated"] = updated
            current.clear()
            current.update(updated)
            return httpx.Response(200, json={"success": True})
        return httpx.Response(404, json={"message": "missing"})

    client.app.state.stock = HyperzodStock(settings, transport=httpx.MockTransport(handler))
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    attached = client.post(f"/purchase/catalog/{product_id}/howto/attach", data={"csrf": _csrf(page.text)})
    assert "cover photo was left" in attached.text
    body = seen["body"]
    assert body["merchant_id"] == "merchant-1"
    assert body["id"] == product_id
    assert body["sku"] == "PRD-0020"
    assert body["product_pricing"]["price_sell"] == 780
    assert body["product_pricing"]["price_buy"] == 600
    assert body["product_pricing"]["price_sell_compare"] == 850
    assert body["product_inventory"] == 12
    assert body["status"] is True
    assert body["language_translation"][0]["value"] == "Asian Paints TruCare Wall Putty"
    assert "created_at" not in body
    assert "price_formatted" not in body
    images = body["product_images"]
    assert images[0]["file_url"] == "https://assets.example/cover.jpg"
    assert images[0]["is_cover"] is True
    assert images[1]["file_url"] == "https://cdn.example/howto.png"
    assert images[1]["is_cover"] is False
    session = client.app.state.session_factory()
    saved = session.scalar(__import__("sqlalchemy").select(CatalogProduct).where(CatalogProduct.product_id == product_id))
    assert saved.price_sell_paise == 78000
    assert saved.price_buy_paise == 60000
    assert saved.stock_count == 12
    assert saved.store_visible == 1
    assert saved.image_url == "https://assets.example/cover.jpg"
    saved_images = json.loads(saved.images_json)
    assert saved_images[1]["is_cover"] is False
    session.close()
    folder = upload_root(settings) / "howto" / product_id
    backups = list((folder / "backups").glob("*.json"))
    assert backups
    log_text = (folder / "log.jsonl").read_text(encoding="utf-8")
    assert STORE_SECRET not in log_text
    assert "attach" in log_text
    assert seen["views"] >= 2


def test_price_drift_sends_the_previous_product_back(client, tmp_path):
    product_id, _fake, token = _ready(client, tmp_path)
    client.post(f"/purchase/catalog/{product_id}/howto/generate", data={"csrf": token})
    settings = client.app.state.settings
    settings.catalog_write_dry_run = False
    settings.hyperzod_api_key = STORE_SECRET
    settings.hyperzod_tenant_id = "9055"
    original = _store_product(product_id)
    state = {"product": copy.deepcopy(original), "bodies": []}

    class Drift:
        def configured(self):
            return True

        def view_product(self, _product_id):
            return copy.deepcopy(state["product"])

        def upload_image(self, content, filename, content_type):
            return {"file_url": "https://cdn.example/howto.png", "thumb_url": "https://cdn.example/howto.png"}

        def update_product(self, body):
            state["bodies"].append(copy.deepcopy(body))
            if len(state["bodies"]) == 1:
                state["product"]["product_pricing"] = dict(state["product"]["product_pricing"])
                state["product"]["product_pricing"]["price_sell"] = 1
                state["product"]["product_images"] = body["product_images"]
            else:
                state["product"] = copy.deepcopy(original)
            return {"success": True}

    client.app.state.stock = Drift()
    page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    attached = client.post(f"/purchase/catalog/{product_id}/howto/attach", data={"csrf": _csrf(page.text)})
    assert "previous product was sent back" in attached.text
    assert state["bodies"][0]["product_pricing"]["price_sell"] == 780
    assert state["bodies"][1]["product_pricing"]["price_sell"] == 780
    assert state["bodies"][1]["product_images"][0]["file_url"] == "https://assets.example/cover.jpg"
    assert all(item["file_url"] != "https://cdn.example/howto.png" for item in state["bodies"][1]["product_images"])
    assert state["product"]["product_pricing"]["price_sell"] == 780


def test_daily_cap_blocks_another_picture(client, tmp_path):
    product_id, fake, token = _ready(client, tmp_path)
    client.app.state.settings.howto_daily_cap = 1
    first = client.post(f"/purchase/catalog/{product_id}/howto/generate", data={"csrf": token})
    assert "Attach" in first.text
    again = client.post(f"/purchase/catalog/{product_id}/howto/generate", data={"csrf": _csrf(first.text)})
    assert "limit of 1 picture" in again.text
    assert len(fake.draws) == 4


def test_background_generate_finishes_on_the_page(client, tmp_path):
    product_id, _fake, token = _ready(client, tmp_path)
    client.app.state.settings.howto_inline = False
    started = client.post(
        f"/purchase/catalog/{product_id}/howto/generate",
        data={"csrf": token},
        follow_redirects=False,
    )
    assert started.status_code == 303
    page = client.get(started.headers["location"])
    for _ in range(50):
        if "howto-preview" in page.text:
            break
        time.sleep(0.05)
        page = client.get(f"/purchase/catalog/{product_id}?tab=howto")
    assert "howto-preview" in page.text
    assert client.get(f"/purchase/catalog/{product_id}/howto/image").status_code == 200


def test_new_product_opens_howto_for_an_admin(client, tmp_path):
    _enable(client, tmp_path)
    login(client)
    session = client.app.state.session_factory()
    session.add(CategoryCache(category_id="cat-adhesive", name="Adhesives", parent_id=""))
    session.commit()
    session.close()
    page = client.get("/purchase/products/new")
    assert "After you save, this product opens on How to use." in page.text
    created = client.post(
        "/purchase/products/create",
        data={
            "csrf": _csrf(page.text),
            "name": "Desk Test Putty",
            "category_id": "cat-adhesive",
            "price_sell": "100",
            "price_buy": "80",
            "unit": "Bag",
            "gst": "18",
            "initial_qty": "0",
            "sku": "PRD-0099",
        },
        follow_redirects=False,
    )
    assert created.status_code == 303
    assert "tab=howto" in created.headers["location"]
    landed = client.get(created.headers["location"])
    assert "Draft steps" in landed.text
    assert "Web search" in landed.text
    assert "I'll explain" in landed.text


def test_compose_matches_the_poster_shape():
    images = []
    for index in range(6):
        image = Image.new("RGB", (180, 180), "white")
        draw = ImageDraw.Draw(image)
        draw.rectangle([20, 20, 150, 150], outline="black", width=4)
        draw.line([(30, 40 + index), (140, 140)], fill="black", width=3)
        images.append(image)
    spec = {
        "product": {"short_title": "MYK Laticrete 305 Tile Adhesive"},
        "footer_source": "Source: MYK LATICRETE TDS (myklaticrete.com)",
        "steps": [
            {"n": 1, "en": "Clean the surface of dust, oil and loose paint.", "hi": "सतह से धूल, तेल और ढीला पेंट हटाएँ।"},
            {"n": 2, "en": "Add the powder to clean water and mix to a paste.", "hi": "साफ पानी में पाउडर डालकर पेस्ट बनाएँ।"},
            {"n": 3, "en": "Let the mix rest, then remix it.", "hi": "मिश्रण को रखें, फिर दोबारा मिलाएँ।"},
            {"n": 4, "en": "Spread with the flat side, then comb lines.", "hi": "सपाट साइड से फैलाएँ, फिर लाइनें बनाएँ।"},
            {"n": 5, "en": "Press each tile and tap it into place.", "hi": "टाइल दबाकर अपनी जगह बैठाएँ।"},
            {"n": 6, "en": "Fill the joints with grout after it has set.", "hi": "सेट होने के बाद जोड़ों में ग्राउट भरें।"},
        ],
    }
    raw = compose_bytes(spec, images)
    picture = Image.open(io.BytesIO(raw))
    assert picture.size == (1080, 1080)
    assert picture.mode == "RGB"
    colors = picture.getcolors(maxcolors=1080 * 1080)
    assert colors
    assert all(red == green == blue for _count, (red, green, blue) in colors)
    assert any(red == 40 for _count, (red, green, blue) in colors)
    odd = dict(spec)
    odd["steps"] = spec["steps"][:5]
    five = Image.open(io.BytesIO(compose_bytes(odd, images[:5])))
    assert five.size == (1080, 1080)
    with pytest.raises(HowToError):
        compose_bytes({"product": {"short_title": "Short"}, "steps": spec["steps"][:3]}, images[:3])


def test_digits_inside_hindi_use_noto_sans():
    assert text_runs("5 मिनट") == [("5 ", False), ("मिनट", True)]
    image = Image.new("RGB", (80, 48), "white")
    draw = ImageDraw.Draw(image)
    latin = font(LATIN, 28, "Medium")
    deva = font(DEVA, 28, "Medium")
    draw_mixed(draw, 4, 4, "5", latin, deva, (0, 0, 0))
    reference = Image.new("RGB", (80, 48), "white")
    ref = ImageDraw.Draw(reference)
    baseline = 4 + max(latin.getmetrics()[0], deva.getmetrics()[0])
    ref.text((4, baseline), "5", font=latin, fill=(0, 0, 0), anchor="ls")
    pixels = getattr(image, "get_flattened_data", image.getdata)
    expected = getattr(reference, "get_flattened_data", reference.getdata)
    assert list(pixels()) == list(expected())


def test_rank_prefers_a_technical_data_sheet():
    ranked = rank_sources(
        [
            {"url": "https://www.indiamart.com/putty", "title": "Buy putty", "content": "price"},
            {"url": "https://brand.example/putty-tds.pdf", "title": "Technical data sheet", "content": "apply"},
        ]
    )
    assert ranked[0]["url"].endswith(".pdf")


def test_prompts_and_search_do_not_name_a_city():
    query = search_query("Asian Paints TruCare Wall Putty")
    for city in CITIES:
        assert city not in query
        assert city not in SYSTEM_PROMPT
        assert city not in IMAGE_RULE


def test_provider_calls_keep_keys_out_of_urls(settings):
    settings.howto_llm_api_key = SECRET
    settings.howto_llm_model = "demo-writer"
    settings.howto_llm_base_url = "https://llm.test/v1"
    settings.howto_image_api_key = "image-key-value"
    settings.howto_image_model = "demo-image"
    settings.howto_image_base_url = "https://images.test/v1"
    settings.howto_image_quality = "low"
    settings.howto_search_api_key = "search-key-value"
    settings.howto_search_base_url = "https://search.test"
    seen = []
    chats = {"n": 0}

    def handler(request: httpx.Request):
        seen.append(request)
        if request.url.path.endswith("/search"):
            return httpx.Response(200, json={"results": [{"url": "https://brand.example/a.pdf", "title": "TDS", "content": "mix"}]})
        if request.url.path.endswith("/chat/completions"):
            chats["n"] += 1
            if chats["n"] > 1:
                return httpx.Response(401, json={"error": {"message": f"bad {SECRET}"}})
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": json.dumps({"short_title": "Putty", "steps": STEPS})}}]},
            )
        if request.url.path.endswith("/images/generations"):
            import base64

            return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(_png()).decode()}]})
        return httpx.Response(404, json={"message": "missing"})

    providers = HttpProviders(settings, transport=httpx.MockTransport(handler))
    assert providers.search("putty official how to apply")[0]["url"].endswith(".pdf")
    providers.write_steps({"name": "Putty", "sku": "PRD-1", "source_type": "uploader_explanation", "sources": [], "explanation": "mix it"})
    providers.draw("a trowel")
    search, writer, image = seen
    assert "search-key-value" not in str(search.url)
    assert json.loads(search.content)["api_key"] == "search-key-value"
    assert SECRET not in str(writer.url)
    assert SECRET not in writer.content.decode()
    assert writer.headers["authorization"] == f"Bearer {SECRET}"
    assert "image-key-value" not in str(image.url)
    assert "image-key-value" not in image.content.decode()
    body = json.loads(image.content)
    assert body["quality"] == "low"
    assert body["prompt"] == "a trowel"
    with pytest.raises(HowToError) as caught:
        providers.write_steps({"name": "Putty", "sku": "PRD-1", "source_type": "uploader_explanation", "sources": [], "explanation": "mix"})
    assert SECRET not in str(caught.value)
    assert "401" in str(caught.value)


def test_attach_body_refuses_to_change_the_cover():
    current = _store_product()
    body = attach_body(current, "https://cdn.example/howto.png", "https://cdn.example/howto.png")
    assert body["product_images"][0]["is_cover"] is True
    assert body["product_images"][1]["is_cover"] is False
    assert body["product_pricing"]["price_sell"] == 780
    assert body["product_inventory"] == 12
    assert body["status"] is True

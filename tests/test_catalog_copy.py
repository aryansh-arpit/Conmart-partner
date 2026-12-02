"""Specifications and Q&A are the store description, and dry-run does not write."""

import json
import re

from app.inventory.hyperzod import HyperzodError, pricing_for_update, product_update_body
from app.inventory.specs import build_description_html, parse_copy
from app.models import CatalogProduct
from tests.conftest import login


class RecordingStock:
    def __init__(self):
        self.updates = []

    def configured(self):
        return True

    def view_product(self, product_id):
        return realistic_store_product(product_id)

    def update_product(self, body):
        self.updates.append(body)
        return {"success": True, "status_code": 200}


def realistic_store_product(product_id="p-tape"):
    """Shape of a fetched store product, including the fields a photo save was dropping."""
    return {
        "_id": product_id,
        "id": product_id,
        "sku": "PRD-0277",
        "name": "3M Mirror Mount Tape",
        "language_translation": [
            {"key": "name", "locale": "en", "value": "3M Mirror Mount Tape"},
            {"key": "description", "locale": "en", "value": "<p>Old description</p>"},
        ],
        "product_category": ["cat-tape"],
        "category_sort": [{"cid": "cat-tape", "pos": 4}],
        "product_pricing": {
            "type": "flat",
            "price_sell": 340,
            "price_sell_compare": 399,
            "price_display": 340,
            "unit": None,
            "is_tax_chargaeble": True,
            "tax": 18,
        },
        "sort_order": 3,
        "is_featured": False,
        "status": True,
        "is_quantity_enabled": True,
        "product_quantity": {"min_quantity": 1, "max_quantity": 10},
        "is_inventory_enabled": True,
        "product_inventory": 12,
        "has_product_options": False,
        "product_tags": ["3M", "tape"],
        "product_images": [
            {"file_url": "https://assets.example/old.jpg", "thumb_url": "https://assets.example/old.jpg", "is_cover": True}
        ],
        "meta": [{"key": "hsn", "value": "3919"}],
        "created_at": "2026-01-01T00:00:00Z",
        "price_formatted": "₹340",
    }


def _csrf(page: str) -> str:
    return re.search(r'name="csrf" value="([^"]+)"', page).group(1)


def test_update_pricing_keeps_the_selling_price_and_fills_cost():
    kept = pricing_for_update(
        {
            "product_pricing": {
                "type": "flat",
                "price_sell": 340,
                "price_buy": 300,
                "profit": 40,
                "margin": 11.76,
                "unit": "Bag",
                "tax": 18,
            }
        }
    )
    assert kept["price_sell"] == 340
    assert kept["price_buy"] == 300
    assert kept["profit"] == 40
    assert kept["margin"] == 11.76
    assert kept["tax"] == 18
    missing = pricing_for_update({"product_pricing": {"type": "flat", "price_sell": 340, "unit": "Bag"}})
    assert missing["price_sell"] == 340
    assert missing["price_buy"] == 340
    assert missing["profit"] == 0
    from_price = pricing_for_update({"product_pricing": {"type": "flat", "price": 255}})
    assert from_price["price"] == 255
    assert from_price["price_sell"] == 255
    assert from_price["price_buy"] == 255
    assert from_price["profit"] == 0
    computed = pricing_for_update({"product_pricing": {"type": "flat", "price_sell": 340, "price_buy": 300}})
    assert computed["price_sell"] == 340
    assert computed["profit"] == 40
    assert computed["margin"] == round((40 / 340) * 100, 2)
    fetched = realistic_store_product()
    images = product_update_body(
        fetched,
        images=[{"file_url": "https://assets.example/new.jpg", "thumb_url": "https://assets.example/new.jpg", "is_cover": True}],
    )
    assert images["product_images"][0]["file_url"] == "https://assets.example/new.jpg"
    assert images["product_pricing"]["price_sell"] == 340
    assert images["product_pricing"]["price_sell_compare"] == 399
    assert images["product_pricing"]["margin"] == 0
    assert images["product_inventory"] == 12
    assert images["product_quantity"] == {"min_quantity": 1, "max_quantity": 10}
    assert images["category_sort"] == [{"cid": "cat-tape", "pos": 4}]
    assert images["language_translation"][0]["value"] == "3M Mirror Mount Tape"
    assert images["language_translation"][1]["value"] == "<p>Old description</p>"
    assert "created_at" not in images and "price_formatted" not in images
    copy = product_update_body(fetched, description_html="<p>New description</p>")
    assert copy["product_images"][0]["file_url"] == "https://assets.example/old.jpg"
    assert copy["product_inventory"] == 12
    assert copy["product_pricing"]["price_sell"] == 340
    description = next(item["value"] for item in copy["language_translation"] if item["key"] == "description")
    assert description == "<p>New description</p>"


def test_existing_store_questions_round_trip():
    html = (
        '<div class="conmart-pdp-summary"><p>Brand: TASKI Product: R6 cleaner</p></div>'
        '<details style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">Full product details ▾</summary>'
        '<div style="margin-top:10px"><p>Brand: TASKI Product: R6 cleaner Use On: Toilet bowls only</p></div></details>'
        '<details style="margin-top:12px;background:#f5f7fb"><summary style="cursor:pointer;font-weight:600">Questions &amp; answers ▾</summary>'
        '<div><details style="margin:6px 0"><summary style="cursor:pointer;font-weight:600">Do I need to dilute it?</summary>'
        '<div style="margin-top:8px">No. It is ready to use.</div></details></div></details>'
    )
    parsed = parse_copy(html)
    assert {"key": "Brand", "value": "TASKI"} in parsed["specs"]
    assert {"key": "Use On", "value": "Toilet bowls only"} in parsed["specs"]
    assert parsed["faqs"] == [{"question": "Do I need to dilute it?", "answer": "No. It is ready to use."}]
    rebuilt = build_description_html(parsed["description"], parsed["specs"], parsed["faqs"])
    again = parse_copy(rebuilt)
    assert again["faqs"] == parsed["faqs"]
    assert {"key": "Brand", "value": "TASKI"} in again["specs"]
    assert rebuilt.count("Do I need to dilute it?") == 1


def test_description_html_round_trip():
    html = build_description_html(
        "OPC 53 for slabs.",
        [{"key": "Brand", "value": "UltraTech"}, {"key": "ISI mark", "value": "IS 269"}],
        [{"question": "क्या यह ISI है?", "answer": "हाँ, IS 269."}],
    )
    parsed = parse_copy(html)
    assert parsed["description"] == "OPC 53 for slabs."
    assert {"key": "Brand", "value": "UltraTech"} in parsed["specs"]
    assert {"key": "ISI mark", "value": "IS 269"} in parsed["specs"]
    assert parsed["faqs"] == [{"question": "क्या यह ISI है?", "answer": "हाँ, IS 269."}]
    assert 'class="conmart-pdp-summary"' in html
    assert "Questions &amp; answers" in html
    assert "Full product details" in html


def test_dry_run_saves_locally_and_live_update_sends_description(client):
    login(client)
    session = client.app.state.session_factory()
    session.add(CatalogProduct(product_id="p-cem", sku="CEM-1", name="OPC Cement", unit="Bag", active=1, pending=0))
    session.commit()
    session.close()

    page = client.get("/purchase/catalog/p-cem?tab=specs")
    assert page.status_code == 200
    assert "Specifications" in page.text and "Q&amp;A" in page.text
    assert "hyperzod" not in page.text.lower() and "webhook" not in page.text.lower()
    token = _csrf(page.text)
    stock = RecordingStock()
    client.app.state.stock = stock
    assert client.app.state.settings.catalog_write_dry_run is True
    saved = client.post(
        "/purchase/catalog/p-cem",
        data={
            "csrf": token,
            "tab": "specs",
            "description": "OPC 53 for slabs.",
            "spec_key": ["Brand", "Grade"],
            "spec_value": ["UltraTech", "53"],
        },
        follow_redirects=True,
    )
    assert saved.status_code == 200
    assert "not changed" in saved.text.lower()
    assert stock.updates == []
    qa = client.get("/purchase/catalog/p-cem?tab=qa")
    token = _csrf(qa.text)
    client.post(
        "/purchase/catalog/p-cem",
        data={
            "csrf": token,
            "tab": "qa",
            "faq_question": ["Is it ISI marked?"],
            "faq_answer": ["Yes, IS 269."],
        },
        follow_redirects=True,
    )
    assert stock.updates == []

    client.app.state.settings.catalog_write_dry_run = False
    page = client.get("/purchase/catalog/p-cem?tab=specs")
    token = _csrf(page.text)
    sent = client.post(
        "/purchase/catalog/p-cem",
        data={"csrf": token, "tab": "specs", "description": "OPC 53 for slabs.", "spec_key": "Brand", "spec_value": "UltraTech"},
        follow_redirects=False,
    )
    assert sent.status_code == 303
    assert len(stock.updates) == 1
    body = stock.updates[0]
    description = next(item["value"] for item in body["language_translation"] if item["key"] == "description")
    assert "Brand: UltraTech" in description
    assert "Is it ISI marked?" in description
    assert "Questions" in description
    assert body["id"] == "p-cem"
    assert body["product_pricing"]["type"] == "flat"
    assert body["product_pricing"]["price_sell"] == 340
    assert body["product_pricing"]["price_buy"] == 340
    assert body["product_pricing"]["profit"] == 0
    assert body["product_pricing"]["margin"] == 0
    assert body["product_pricing"]["tax"] == 18
    assert body["product_inventory"] == 12
    assert body["product_quantity"]["min_quantity"] == 1
    session = client.app.state.session_factory()
    product = session.get(CatalogProduct, session.scalar(__import__("sqlalchemy").select(CatalogProduct.id)))
    stored = json.loads(product.content_json)
    assert stored["faqs"][0]["question"] == "Is it ISI marked?"
    session.close()
    qa_live = client.post(
        "/purchase/catalog/p-cem",
        data={"csrf": token, "tab": "qa", "faq_question": "Lead time?", "faq_answer": "Two days."},
        follow_redirects=False,
    )
    assert qa_live.status_code == 303
    qa_body = stock.updates[-1]
    qa_description = next(item["value"] for item in qa_body["language_translation"] if item["key"] == "description")
    assert "Lead time?" in qa_description
    assert qa_body["product_pricing"]["price_sell"] == 340
    assert qa_body["product_pricing"]["price_buy"] == 340
    assert qa_body["product_pricing"]["profit"] == 0


def _product(client, sku="CEM-1"):
    session = client.app.state.session_factory()
    session.add(CatalogProduct(product_id="p-cem", sku=sku, name="OPC Cement", unit="Bag", active=1, pending=0, store_visible=1))
    session.commit()
    session.close()


def test_photos_and_delete_stay_local_until_catalog_writes_are_on(client):
    login(client)
    _product(client)
    page = client.get("/purchase/catalog/p-cem?tab=photos")
    assert "Photos" in page.text and "Delete product" in page.text
    token = _csrf(page.text)
    stock = RecordingStock()
    stock.uploads = []
    stock.deleted = []
    stock.hidden = []
    stock.upload_image = lambda content, filename, content_type: stock.uploads.append(content) or {"file_url": "https://assets.example/a.jpg", "thumb_url": "https://assets.example/a.jpg"}
    stock.delete_product = lambda product_id: stock.deleted.append(product_id)
    stock.set_product_status = lambda product_id, visible: stock.hidden.append((product_id, visible))
    client.app.state.stock = stock
    saved = client.post(
        "/purchase/catalog/p-cem/photos",
        data={"csrf": token, "manifest": json.dumps([{"new": 0}])},
        files={"photo": ("shot.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")},
        follow_redirects=True,
    )
    assert saved.status_code == 200
    assert stock.uploads == [] and stock.updates == []
    session = client.app.state.session_factory()
    product = session.scalar(__import__("sqlalchemy").select(CatalogProduct).where(CatalogProduct.product_id == "p-cem"))
    assert "/media/c/" in product.images_json
    session.close()

    denied = client.post("/purchase/catalog/p-cem/delete", data={"csrf": token, "confirm": "NOPE"}, follow_redirects=True)
    assert "Type CEM-1" in denied.text
    client.post("/purchase/catalog/p-cem/delete", data={"csrf": _csrf(denied.text), "confirm": "CEM-1"}, follow_redirects=True)
    client.post("/purchase/catalog/p-cem/hide", data={"csrf": token}, follow_redirects=True)
    assert stock.deleted == [] and stock.hidden == []
    session = client.app.state.session_factory()
    product = session.scalar(__import__("sqlalchemy").select(CatalogProduct).where(CatalogProduct.product_id == "p-cem"))
    assert product.active == 1 and product.store_visible == 1
    from app.models import AuditEvent

    assert session.scalar(__import__("sqlalchemy").select(AuditEvent).where(AuditEvent.action == "catalog.delete"))
    session.close()

    client.app.state.settings.catalog_write_dry_run = False
    page = client.get("/purchase/catalog/p-cem?tab=photos")
    token = _csrf(page.text)
    client.post(
        "/purchase/catalog/p-cem/photos",
        data={"csrf": token, "manifest": json.dumps([{"new": 0}]), "primary": ""},
        files={"photo": ("shot.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")},
        follow_redirects=False,
    )
    assert stock.uploads
    assert stock.updates[-1]["sku"] == "PRD-0277"
    assert stock.updates[-1]["product_inventory"] == 12
    assert stock.updates[-1]["product_quantity"]["max_quantity"] == 10
    assert stock.updates[-1]["product_pricing"]["price_sell"] == 340
    assert stock.updates[-1]["product_images"][0]["file_url"] == "https://assets.example/a.jpg"
    pricing = stock.updates[-1]["product_pricing"]
    assert pricing["price_sell"] == 340
    assert pricing["price_buy"] == 340
    assert pricing["profit"] == 0
    assert pricing["type"] == "flat"
    assert pricing["unit"] is None
    assert pricing["margin"] == 0
    assert pricing["price_sell_compare"] == 399
    client.post("/purchase/catalog/p-cem/hide", data={"csrf": token}, follow_redirects=False)
    assert stock.hidden == [("p-cem", False)]
    assert len(stock.updates) == 1
    client.post("/purchase/catalog/p-cem/delete", data={"csrf": token, "confirm": "CEM-1"}, follow_redirects=False)
    assert stock.deleted == ["p-cem"]
    session = client.app.state.session_factory()
    product = session.scalar(__import__("sqlalchemy").select(CatalogProduct).where(CatalogProduct.product_id == "p-cem"))
    assert product.active == 0
    assert product.store_visible == 0
    session.close()


def test_store_error_toast_keeps_the_full_message(client):
    from urllib.parse import unquote

    login(client)
    _product(client)
    page = client.get("/purchase/catalog/p-cem?tab=photos")
    token = _csrf(page.text)
    stock = RecordingStock()
    detail = (
        "product_pricing.margin: The product pricing.margin field is required. "
        "product_quantity: The product quantity field is required when is quantity enabled is true. "
        "product_inventory: The product inventory field is required when is inventory enabled is true. "
        "product_pricing.price_buy: The product pricing.price buy field is required when product pricing.type is flat."
    )
    stock.upload_image = lambda content, filename, content_type: {
        "file_url": "https://assets.example/a.jpg",
        "thumb_url": "https://assets.example/a.jpg",
    }

    def fail(_body):
        raise HyperzodError(f"The store update product failed (422). Validation Failed {detail}")

    stock.update_product = fail
    client.app.state.stock = stock
    client.app.state.settings.catalog_write_dry_run = False
    sent = client.post(
        "/purchase/catalog/p-cem/photos",
        data={"csrf": token, "manifest": json.dumps([{"new": 0}])},
        files={"photo": ("shot.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")},
        follow_redirects=False,
    )
    assert sent.status_code == 303
    message = unquote(sent.headers["location"])
    assert detail in message
    assert len(detail) > 240


def test_price_change_confirms_then_updates_only_that_field(client):
    login(client)
    _product(client)
    session = client.app.state.session_factory()
    product = session.scalar(__import__("sqlalchemy").select(CatalogProduct).where(CatalogProduct.product_id == "p-cem"))
    product.price_sell_paise = 34000
    product.price_buy_paise = 30000
    product.stock_count = 12
    product.description_html = (
        '<div class="conmart-pdp-summary"><p>Brand: TASKI</p></div>'
        '<details><summary>Questions &amp; answers ▾</summary><div>'
        '<details><summary>Do I need to dilute it?</summary><div>No. It is ready to use.</div></details>'
        '</div></details>'
    )
    session.commit()
    session.close()
    page = client.get("/purchase/catalog/p-cem?tab=qa")
    assert "Do I need to dilute it?" in page.text
    token = _csrf(page.text)
    stock = RecordingStock()
    client.app.state.stock = stock
    client.app.state.settings.catalog_write_dry_run = False
    client.app.state.settings.stock_sync_dry_run = True
    held = client.post(
        "/purchase/catalog/p-cem/details",
        data={"csrf": token, "name": "OPC Cement", "sku": "CEM-1", "unit": "Bag", "gst": "18", "price_sell": "360", "price_buy": "300", "stock": "12", "status": "listed"},
        follow_redirects=False,
    )
    assert held.status_code == 200
    assert "Selling price" in held.text and "340" in held.text and "360" in held.text
    assert stock.updates == []
    sent = client.post(
        "/purchase/catalog/p-cem/details",
        data={
            "csrf": token,
            "confirm": "1",
            "name": "OPC Cement",
            "sku": "CEM-1",
            "unit": "Bag",
            "gst": "18",
            "price_sell": "360",
            "price_buy": "300",
            "stock": "20",
            "status": "listed",
        },
        follow_redirects=False,
    )
    assert sent.status_code == 303
    body = stock.updates[-1]
    assert body["product_pricing"]["price_sell"] == 360
    assert body["product_inventory"] == 12
    assert body["product_quantity"]["max_quantity"] == 10
    description = next(item["value"] for item in body["language_translation"] if item["key"] == "description")
    assert description == "<p>Old description</p>"

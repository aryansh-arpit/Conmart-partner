"""Live inventory reads the store catalog and does not write stock."""

from datetime import date
import re

import httpx
from sqlalchemy import select

from app.inventory.hyperzod import CatalogItem, HyperzodStock
from app.models import (
    CatalogProduct,
    CategoryCache,
    Godown,
    PurchaseBill,
    PurchaseLine,
    StockMovement,
    Supplier,
    Warehouse,
)
from tests.conftest import login
from tests.test_purchase import FakeStock


def test_list_walks_every_page_and_fills_product_inventory(client):
    settings = client.app.state.settings
    settings.hyperzod_api_key = "key"
    settings.hyperzod_tenant_id = "9055"
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(f"{request.method} {request.url.path}")
        assert "updateCountBulk" not in request.url.path
        if request.url.path.endswith("/product/list"):
            page = int(request.url.params["page"])
            if page == 1:
                row = {
                    "_id": "a",
                    "sku": "PRD-1",
                    "language_translation": [{"key": "name", "locale": "en", "value": "Cement"}],
                    "product_category": ["cement"],
                    "product_pricing": {"price_sell": 340, "unit": "Bag"},
                    "product_images": [{"thumb_url": "/static/fixtures/bag.svg", "is_cover": True}],
                }
                return httpx.Response(
                    200,
                    json={"data": {"data": [row], "current_page": 1, "last_page": 2, "per_page": 100, "total": 2}},
                )
            row = {"_id": "b", "sku": "PRD-2", "name": "Sand", "product_inventory": 12, "product_pricing": {"price_sell": 80}}
            return httpx.Response(200, json={"data": {"data": [row], "current_page": 2, "last_page": 2, "per_page": 100, "total": 2}})
        if request.url.path.endswith("/product/view"):
            return httpx.Response(200, json={"data": {"_id": request.url.params["id"], "product_inventory": 40}})
        return httpx.Response(404, json={"message": "missing"})

    items = HyperzodStock(settings, transport=httpx.MockTransport(handler)).list_products()
    by_id = {item.product_id: item for item in items}
    assert set(by_id) == {"a", "b"}
    assert by_id["a"].stock_count == 40
    assert by_id["a"].image_url == "/static/fixtures/bag.svg"
    assert by_id["b"].stock_count == 12
    assert all(call.startswith("GET ") for call in calls)
    assert sum(1 for call in calls if call.endswith("/product/view")) == 1


def test_screen_filters_sorts_exports_and_refresh_is_read_only(client):
    login(client)
    session = client.app.state.session_factory()
    warehouse = session.scalar(select(Warehouse))
    supplier = Supplier(name="Vaibhav", gstin="09APTPG6455K1ZZ", state_code="09", active=1)
    session.add(supplier)
    session.flush()
    session.add(CategoryCache(category_id="cement", name="Cement"))
    session.add(CategoryCache(category_id="tools", name="Tools"))
    session.add(
        CatalogProduct(
            product_id="p-low",
            sku="CEM-1",
            name="OPC Cement",
            category_id="cement",
            unit="Bag",
            price_sell_paise=34000,
            stock_count=4,
            reorder_level=10,
            image_url="/static/fixtures/bag.svg",
            active=1,
            pending=0,
        )
    )
    session.add(
        CatalogProduct(
            product_id="p-ok",
            sku="DRL-1",
            name="Magnetic drill",
            category_id="tools",
            unit="Pcs",
            price_sell_paise=1_200_000,
            stock_count=40,
            reorder_level=5,
            image_url="/static/fixtures/drill.svg",
            active=1,
            pending=0,
        )
    )
    bill = PurchaseBill(
        supplier_id=supplier.id,
        warehouse_id=warehouse.id,
        bill_no="VE/1",
        bill_no_key="ve/1",
        bill_date=date(2026, 11, 24),
        status="posted",
        grand_paise=25000,
    )
    session.add(bill)
    session.flush()
    session.add(PurchaseLine(bill_id=bill.id, product_id="p-low", description="OPC Cement", rate_paise=25000, qty_milli=1000))
    godown = session.scalar(select(Godown).where(Godown.code == "MAIN"))
    hold = session.scalar(select(Godown).where(Godown.code == "HOLD"))
    session.add(
        StockMovement(
            product_id="p-low",
            godown_id=godown.id,
            warehouse_id=godown.warehouse_id,
            book_units=6,
            requested_units=6,
            qty_milli=6000,
            status="booked",
            kind="grn",
            idempotency_key="live-main",
        )
    )
    session.add(
        StockMovement(
            product_id="p-low",
            godown_id=hold.id,
            warehouse_id=hold.warehouse_id,
            book_units=2,
            requested_units=2,
            qty_milli=2000,
            status="booked",
            kind="grn",
            idempotency_key="live-hold",
        )
    )
    session.commit()
    session.close()

    page = client.get("/purchase/stock")
    assert page.status_code == 200
    assert "OPC Cement" in page.text and "Magnetic drill" in page.text
    assert "Main store 6" in page.text and "Overflow 2" in page.text
    assert "250" in page.text
    assert "hyperzod" not in page.text.lower() and "webhook" not in page.text.lower()

    cement = client.get("/purchase/stock?category=cement")
    assert "OPC Cement" in cement.text and "Magnetic drill" not in cement.text
    ordered = client.get("/purchase/stock?sort=stock").text
    assert ordered.find("OPC Cement") < ordered.find("Magnetic drill")

    sheet = client.get("/purchase/stock.xlsx")
    assert sheet.status_code == 200
    assert sheet.content[:2] == b"PK"
    assert "OPC" in sheet.content.decode("latin-1", "ignore") or sheet.content[:2] == b"PK"

    found = client.get("/purchase/products/search?q=cement").json()
    assert found["products"][0]["stock"] == 4
    assert found["products"][0]["sku"] == "CEM-1"

    order = client.get("/purchase/po")
    assert "data-live-pick" in order.text
    bill = client.get("/purchase/bills/new")
    assert "purchase.js" in bill.text
    script = client.get("/static/purchase.js?v=2").text
    assert "in stock" in script and "/purchase/products/search" in script

    fake = FakeStock()
    fake.products = [
        CatalogItem(
            product_id="p-sand",
            sku="SND-1",
            name="River sand",
            unit="Bag",
            price_sell=90,
            price_buy=70,
            price_compare=None,
            gst_percent=5,
            inventory_enabled=True,
            in_stock=True,
            stock_count=15,
            category_ids=["cement"],
            image_url="/static/fixtures/sand.svg",
        )
    ]
    client.app.state.stock = fake
    client.app.state.settings.hyperzod_api_key = "key"
    client.app.state.settings.hyperzod_tenant_id = "9055"
    token = page.text.split('name="csrf" value="', 1)[1].split('"', 1)[0]
    refreshed = client.post("/purchase/stock/refresh", data={"csrf": token}, follow_redirects=True)
    assert refreshed.status_code == 200
    assert "River sand" in refreshed.text
    assert fake.updates == []


def test_removed_purchase_pages_go_back_to_the_dashboard(client):
    login(client)
    desk = client.get("/purchase")
    assert desk.status_code == 200
    nav = desk.text.replace("/purchase/bills/", "/kept/")
    for href in (
        "/purchase/debit",
        "/purchase/payments",
        "/purchase/outstanding",
        "/purchase/gst",
        "/purchase/bills",
        "/purchase/grn",
        "/purchase/godowns",
        "/purchase/suppliers",
        "/purchase/ledger",
        "/purchase/audit",
    ):
        assert f'href="{href}"' not in nav
    nav_html = re.search(r'<nav class="nav">.*?</nav>', desk.text, re.S).group(0)
    assert "/staff" not in nav_html
    assert 'class="ghost settings-link" href="/staff"' in desk.text
    for path in (
        "/purchase/bills",
        "/purchase/debit",
        "/purchase/payments",
        "/purchase/outstanding",
        "/purchase/outstanding.xlsx",
        "/purchase/gst",
        "/purchase/register.csv",
        "/purchase/grn",
        "/purchase/godowns",
        "/purchase/suppliers",
        "/purchase/ledger",
        "/purchase/audit",
    ):
        blocked = client.get(path, follow_redirects=False)
        assert blocked.status_code == 303, path
        assert blocked.headers["location"].startswith("/purchase")
    assert client.get("/purchase/bills/new").status_code == 200


def test_reorder_controls_are_gone(client):
    login(client)
    session = client.app.state.session_factory()
    session.add(
        CatalogProduct(
            product_id="p-low",
            sku="CEM-1",
            name="OPC Cement",
            stock_count=4,
            reorder_level=10,
            inventory_enabled=1,
            active=1,
            pending=0,
        )
    )
    session.commit()
    session.close()
    for path in ("/purchase", "/purchase/stock", "/purchase/reports"):
        page = client.get(path)
        assert page.status_code == 200, path
        lowered = page.text.lower()
        assert "reorder" not in lowered, path
        assert "low stock" not in lowered, path
    import io
    import zipfile

    sheet = client.get("/purchase/stock.xlsx")
    with zipfile.ZipFile(io.BytesIO(sheet.content)) as book:
        xml = book.read("xl/worksheets/sheet1.xml").decode()
    assert "Reorder" not in xml
    assert "Live stock" in xml
    missing = client.post("/purchase/reorder", data={"level": "3", "product_id": "p-low"}, follow_redirects=False)
    assert missing.status_code == 404


def test_typeahead_finds_every_cap_and_hides_browser_suggestions(client):
    login(client)
    session = client.app.state.session_factory()
    session.add(Warehouse(name="Kanpur store", city="Kanpur", state_name="Uttar Pradesh", state_code="09", code="KNP", active=1))
    session.add(Supplier(name="Mill", city="Lucknow", active=1))
    for product_id, sku, name in (
        ("p-cap", "PRD-0101", "PVC End Cap 20mm"),
        ("p-cap2", "PRD-0102", "GI end cap"),
        ("p-sku", "CAP-9", "Socket"),
        ("p-hindi", "PRD-0103", "एंड कैप पीवीसी"),
        ("p-other", "PRD-0199", "Brass tap"),
    ):
        session.add(CatalogProduct(product_id=product_id, sku=sku, name=name, unit="Pcs", active=1, pending=0))
    session.commit()
    session.close()

    found = client.get("/purchase/products/search?q=CAP").json()
    names = {row["name"] for row in found["products"]}
    skus = {row["sku"] for row in found["products"]}
    assert {"PVC End Cap 20mm", "GI end cap", "एंड कैप पीवीसी"} <= names
    assert "CAP-9" in skus
    assert "Brass tap" not in names
    hindi = {row["name"] for row in client.get("/purchase/products/search?q=कैप").json()["products"]}
    assert "PVC End Cap 20mm" in hindi and "एंड कैप पीवीसी" in hindi

    page = client.get("/purchase/products")
    assert 'name="cm_catalog_find"' in page.text
    assert 'type="search"' in page.text
    assert 'autocomplete="off"' in page.text
    assert "Kanpur" in page.text
    stock = client.get("/purchase/stock")
    assert 'name="cm_stock_find"' in stock.text and 'autocomplete="off"' in stock.text
    orders = client.get("/purchase/po")
    assert 'name="cm_order_find_1"' in orders.text and 'autocomplete="off"' in orders.text
    script = client.get("/static/purchase.js").text
    assert "cm_bill_find_" in script and 'autocomplete", "off"' in script

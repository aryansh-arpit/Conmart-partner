import json
import re

import httpx

from app.hyperzod_coupons import LIST_PATH, CREATE_PATH, STATUS_PATH, UPDATE_PATH, build_coupon_body, coupon_title
from app.models import Partner
from tests.conftest import login

KEY = "test-hyperzod-key"


def _csrf(client, path):
    page = client.get(path)
    return re.search(r'name="csrf" value="([^"]+)"', page.text).group(1), page


def _partner_form(code="ANIL50", name="Anil", status="active"):
    return {
        "name": name,
        "phone": "",
        "trade": "Electrician",
        "area": "Aliganj",
        "pincode": "226024",
        "city": "Lucknow",
        "upi_id": "",
        "code": code,
        "status": status,
    }


class FakeHyperzod:
    def __init__(self, fail=None):
        self.fail = fail
        self.coupons = []
        self.calls = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["X-API-KEY"] == KEY
        assert request.headers["X-Tenant"] == "9055"
        self.calls.append((request.method, request.url.path, json.loads(request.content) if request.content else None))
        if self.fail == request.url.path:
            return httpx.Response(500, json={"success": False, "message": "Hyperzod is down"})
        if request.url.path == LIST_PATH:
            return httpx.Response(200, json={"success": True, "data": self.coupons})
        body = json.loads(request.content)
        if request.url.path == CREATE_PATH:
            coupon = {"id": "coupon-1", **body}
            self.coupons.append(coupon)
            return httpx.Response(200, json={"success": True, "data": coupon})
        if request.url.path == UPDATE_PATH:
            coupon = next(row for row in self.coupons if row["id"] == body["id"])
            coupon.update(body)
            return httpx.Response(200, json={"success": True, "data": coupon})
        if request.url.path == STATUS_PATH:
            return httpx.Response(200, json={"success": True, "data": body})
        return httpx.Response(404, json={"success": False, "message": "missing"})


def _arm(client, fake: FakeHyperzod):
    client.app.state.settings.hyperzod_api_key = KEY
    client.app.state.settings.hyperzod_tenant_id = "9055"
    client.app.state.hyperzod.transport = httpx.MockTransport(fake.handler)


def _section(body, name):
    return next(section for section in body["sections"] if section["section"] == name)


def test_create_sends_order_discount_and_marks_synced(client):
    login(client)
    fake = FakeHyperzod()
    _arm(client, fake)
    token, _ = _csrf(client, "/partners/new")
    response = client.post("/partners/new", data={**_partner_form(), "csrf": token}, follow_redirects=False)
    assert response.status_code == 303
    create = next(call for call in fake.calls if call[0] == "POST" and call[1] == CREATE_PATH)
    body = create[2]
    assert body["discount_category_type"] == "order"
    assert body["created_by"] == "tenant"
    assert _section(body, "DiscountApplicationTypeSection")["coupon_code"] == "ANIL50"
    assert _section(body, "DiscountApplicationTypeSection")["title"] == "Kaarigar Partner – Anil"
    value = _section(body, "DiscountValueSection")
    assert value["type"] == "percentage"
    assert value["value"] == 1.5
    assert "max_discount_amount" not in value
    settings = _section(body, "DiscountSettingsSection")
    assert settings["is_public"] is True
    assert settings["is_active"] is True
    assert _section(body, "AppliesToSection")["type"] == "allMerchants"
    assert _section(body, "MinimumRequirementsSection")["type"] == "none"
    assert _section(body, "EligibleCustomersSection")["type"] == "all"
    assert _section(body, "EligibleOrderTypesSection") == {
        "section": "EligibleOrderTypesSection",
        "order_types": [],
        "payment_methods": [],
    }
    limits = _section(body, "UsageLimitsSection")
    assert limits["total_limit"] is None
    assert limits["per_customer_limit"] is None
    dates = _section(body, "ActiveDatesSection")
    assert dates["has_end_date"] is False
    assert dates["end_timestamp"] is None
    combine = _section(body, "CombinableWithSection")
    assert combine == {
        "section": "CombinableWithSection",
        "product_discount": False,
        "order_discount": False,
        "delivery_fee_discount": False,
    }
    status_call = next(call for call in fake.calls if call[1] == STATUS_PATH)
    assert status_call[2] == {"id": "coupon-1", "is_active": True}
    page = client.get(response.headers["location"])
    assert "synced" in page.text
    assert "Create this coupon in Hyperzod manually" not in page.text
    assert KEY not in page.text


def test_code_change_updates_and_pause_turns_coupon_off(client):
    login(client)
    fake = FakeHyperzod()
    _arm(client, fake)
    token, _ = _csrf(client, "/partners/new")
    created = client.post("/partners/new", data={**_partner_form(), "csrf": token}, follow_redirects=False)
    partner_path = created.headers["location"]
    token, _ = _csrf(client, partner_path)
    renamed = client.post(
        partner_path,
        data={**_partner_form(code="ANIL51", name="Anil Kumar"), "csrf": token},
        follow_redirects=False,
    )
    assert renamed.status_code == 303
    updates = [call for call in fake.calls if call[1] == UPDATE_PATH]
    assert len(updates) == 1
    assert updates[0][2]["id"] == "coupon-1"
    assert _section(updates[0][2], "DiscountApplicationTypeSection")["coupon_code"] == "ANIL51"
    assert _section(updates[0][2], "DiscountApplicationTypeSection")["title"] == coupon_title("Anil Kumar")
    assert not any(call[1] == CREATE_PATH and call[2]["sections"][0]["coupon_code"] == "ANIL51" for call in fake.calls)

    token, _ = _csrf(client, partner_path)
    paused = client.post(
        partner_path,
        data={**_partner_form(code="ANIL51", name="Anil Kumar", status="paused"), "csrf": token},
        follow_redirects=True,
    )
    assert paused.status_code == 200
    last_update = [call for call in fake.calls if call[1] == UPDATE_PATH][-1]
    assert _section(last_update[2], "DiscountSettingsSection")["is_active"] is False
    assert fake.calls[-1][2] == {"id": "coupon-1", "is_active": False}
    assert "turned off" in paused.text


def test_missing_key_shows_manual_checklist_and_does_not_call_api(client):
    login(client)
    called = {"n": 0}

    def handler(request):
        called["n"] += 1
        return httpx.Response(500, json={"success": False, "message": "should not be called"})

    client.app.state.hyperzod.transport = httpx.MockTransport(handler)
    token, _ = _csrf(client, "/partners/new")
    response = client.post("/partners/new", data={**_partner_form(), "csrf": token}, follow_redirects=True)
    assert response.status_code == 200
    assert called["n"] == 0
    assert "Create this coupon in Hyperzod manually" in response.text
    assert "Kaarigar Partner – Anil" in response.text
    assert "Order discount" in response.text
    assert "1.5%" in response.text
    assert "manual" in response.text


def test_api_failure_keeps_the_partner_and_retry_succeeds(client):
    login(client)
    fake = FakeHyperzod(fail=LIST_PATH)
    _arm(client, fake)
    token, _ = _csrf(client, "/partners/new")
    response = client.post("/partners/new", data={**_partner_form(), "csrf": token}, follow_redirects=True)
    assert response.status_code == 200
    assert "failed" in response.text
    assert "Create this coupon in Hyperzod manually" in response.text
    assert "Anil" in response.text
    fake.fail = None
    token = re.search(r'action="/partners/(\d+)/hyperzod"', response.text)
    partner_id = token.group(1)
    csrf = re.search(r'name="csrf" value="([^"]+)"', response.text).group(1)
    retried = client.post(f"/partners/{partner_id}/hyperzod", data={"csrf": csrf}, follow_redirects=True)
    assert retried.status_code == 200
    assert "synced" in retried.text
    assert any(call[1] == CREATE_PATH for call in fake.calls)


def test_payload_builder_uses_the_partner_name():
    partner = Partner(name="Yusuf", code="YUSUF50", status="blocked", city="Lucknow")
    body = build_coupon_body(partner)
    assert coupon_title("Yusuf") == "Kaarigar Partner – Yusuf"
    assert _section(body, "DiscountSettingsSection")["is_active"] is False
    assert "id" not in body

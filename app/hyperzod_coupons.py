"""Create and update Kaarigar coupons in Hyperzod.

The public JS SDK only lists storefront coupons
(`GET /store/v1/promotional/coupons`). Writes live on the admin API used by
the tenant admin app (cdn-tenant-admin.hyperzod.app), confirmed against
api.hyperzod.app:

- GET  /admin/v1/promotional/coupons/list
- POST /admin/v1/promotional/coupons/create
- POST /admin/v1/promotional/coupons/update
- POST /admin/v1/promotional/coupons/status
- POST /admin/v1/promotional/coupons/delete   (not used; we disable instead)

Auth is header X-API-KEY plus X-Tenant. A missing key does not call the API.
The coupon body matches the admin form builder: order discount, percentage,
no cap, public, all merchants, all customers, no order-type or payment
filter, no minimum, unlimited uses, no end date, not combinable.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from decimal import Decimal

import httpx

from app.config import Settings
from app.dates import utcnow
from app.models import Partner

log = logging.getLogger("conmart.hyperzod")

CUSTOMER_DISCOUNT_PERCENT = Decimal("1.5")
LIST_PATH = "/admin/v1/promotional/coupons/list"
CREATE_PATH = "/admin/v1/promotional/coupons/create"
UPDATE_PATH = "/admin/v1/promotional/coupons/update"
STATUS_PATH = "/admin/v1/promotional/coupons/status"


def coupon_title(name: str) -> str:
    return f"Kaarigar Partner – {name.strip()}"


def coupon_description(name: str) -> str:
    return f"Partner referral code ({name.strip()}). Customer gets 1.5% off."


def coupon_active(status: str) -> bool:
    return status == "active"


def coupon_checklist(partner: Partner) -> list[tuple[str, str]]:
    active = "Yes" if coupon_active(partner.status) else "No — partner is not active, so the coupon should be off"
    return [
        ("Where", "Store admin → Promotions → Coupons → Create"),
        ("Coupon type", "Order discount"),
        ("Code", partner.code),
        ("Title", coupon_title(partner.name)),
        ("Description", coupon_description(partner.name)),
        ("Discount", "Percentage, 1.5%, no maximum cap"),
        ("Public", "Yes"),
        ("Active", active),
        ("Merchants", "All merchants"),
        ("Customers", "All customers"),
        ("Order types", "All"),
        ("Payment methods", "All"),
        ("Minimum order", "None"),
        ("Usage", "Unlimited total, unlimited per customer"),
        ("Expiry", "No end date"),
        ("Combinable", "No — not with product, order, or delivery discounts"),
    ]


def _stamp(moment: datetime | None = None) -> str:
    moment = moment or datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%d %H:%M")


def _section(coupon: dict, name: str) -> dict:
    for section in coupon.get("sections") or []:
        if isinstance(section, dict) and section.get("section") == name:
            return section
    return {}


def coupon_code_of(coupon: dict) -> str:
    code = _section(coupon, "DiscountApplicationTypeSection").get("coupon_code") or coupon.get("coupon_code") or ""
    return str(code).strip().upper()


def coupon_id_of(coupon: dict) -> str:
    return str(coupon.get("id") or coupon.get("_id") or "")


def build_coupon_body(partner: Partner, existing: dict | None = None) -> dict:
    title = coupon_title(partner.name)
    description = coupon_description(partner.name)
    active = coupon_active(partner.status)
    start = _stamp()
    if existing:
        dates = _section(existing, "ActiveDatesSection")
        if dates.get("start_timestamp"):
            start = dates["start_timestamp"]
    body = {
        "discount_category_type": "order",
        "created_by": "tenant",
        "language_translation": [
            {"locale": "en", "key": "title", "value": title},
            {"locale": "en", "key": "description", "value": description},
        ],
        "sections": [
            {
                "section": "DiscountApplicationTypeSection",
                "type": "coupon_code",
                "coupon_code": partner.code,
                "title": title,
                "description": description,
            },
            {"section": "DiscountSettingsSection", "is_public": True, "is_active": active},
            {
                "section": "DiscountValueSection",
                "type": "percentage",
                "value": float(CUSTOMER_DISCOUNT_PERCENT),
            },
            {"section": "AppliesToSection", "type": "allMerchants", "merchant_ids": []},
            {"section": "MinimumRequirementsSection", "type": "none", "value": None},
            {"section": "EligibleCustomersSection", "type": "all", "segment_ids": [], "customer_ids": []},
            {"section": "EligibleOrderTypesSection", "order_types": [], "payment_methods": []},
            {"section": "UsageLimitsSection", "total_limit": None, "per_customer_limit": None},
            {
                "section": "CombinableWithSection",
                "product_discount": False,
                "order_discount": False,
                "delivery_fee_discount": False,
            },
            {
                "section": "ActiveDatesSection",
                "start_timestamp": start,
                "has_end_date": False,
                "end_timestamp": None,
            },
        ],
    }
    if existing:
        found = coupon_id_of(existing)
        if found:
            body["id"] = found
    return body


def _same_shape(partner: Partner, existing: dict) -> bool:
    if coupon_code_of(existing) != partner.code:
        return False
    application = _section(existing, "DiscountApplicationTypeSection")
    if (application.get("title") or "") != coupon_title(partner.name):
        return False
    settings = _section(existing, "DiscountSettingsSection")
    if bool(settings.get("is_active")) != coupon_active(partner.status):
        return False
    if settings.get("is_public") is False:
        return False
    value = _section(existing, "DiscountValueSection")
    if value.get("type") != "percentage":
        return False
    try:
        amount = Decimal(str(value.get("value")))
    except Exception:
        return False
    if amount != CUSTOMER_DISCOUNT_PERCENT:
        return False
    if value.get("max_discount_amount") not in (None, "", 0):
        return False
    return True


def _rows(payload) -> list[dict]:
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if not isinstance(payload, dict):
        return []
    data = payload.get("data", payload)
    if isinstance(data, list):
        return [row for row in data if isinstance(row, dict)]
    if isinstance(data, dict):
        for key in ("data", "coupons", "items"):
            nested = data.get(key)
            if isinstance(nested, list):
                return [row for row in nested if isinstance(row, dict)]
        if data.get("id") or data.get("_id") or data.get("sections"):
            return [data]
    return []


def _panel_wording(text: str) -> str:
    """User-facing copy. Internal names stay in logs and code."""
    cleaned = re.sub(r"HYPERZOD_[A-Z0-9_]+", "the store setting", text)
    cleaned = re.sub(r"(?i)hyperzod", "store", cleaned)
    cleaned = re.sub(r"(?i)webhook", "event", cleaned)
    return cleaned


def _clip(text: str, limit: int = 280) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    return text[: limit - 1] + "…"


class HyperzodCoupons:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.transport = transport

    def sync(self, partner: Partner, force: bool = False) -> str:
        if not self.settings.hyperzod_configured:
            partner.hyperzod_sync_status = "manual"
            partner.hyperzod_sync_detail = (
                "The store API key is not set, so this coupon was not sent. "
                "Create it from the checklist below."
            )
            return "manual"
        try:
            with self._client() as client:
                existing = self._find(client, partner)
                if existing and not force and _same_shape(partner, existing):
                    self._remember(partner, existing, "synced", "Coupon already matches this partner.")
                    return "synced"
                body = build_coupon_body(partner, existing)
                path = UPDATE_PATH if existing else CREATE_PATH
                written = self._post(client, path, body)
                coupon_id = coupon_id_of(written) or str(body.get("id") or "")
                partner.hyperzod_coupon_id = coupon_id or partner.hyperzod_coupon_id
                if partner.hyperzod_coupon_id:
                    self._post(
                        client,
                        STATUS_PATH,
                        {"id": partner.hyperzod_coupon_id, "is_active": coupon_active(partner.status)},
                    )
                partner.hyperzod_synced_code = partner.code
                partner.hyperzod_sync_status = "synced"
                partner.hyperzod_synced_at = utcnow()
                verb = "updated" if existing else "created"
                state = "on" if coupon_active(partner.status) else "off"
                partner.hyperzod_sync_detail = f"Coupon {partner.code} {verb} and turned {state}."
                return "synced"
        except HyperzodError as exc:
            partner.hyperzod_sync_status = "failed"
            partner.hyperzod_sync_detail = _clip(_panel_wording(str(exc)))
            log.warning("Hyperzod coupon sync failed for %s: %s", partner.code, exc)
            return "failed"

    def _client(self) -> httpx.Client:
        return httpx.Client(
            base_url=self.settings.hyperzod_api_base,
            headers={
                "X-API-KEY": self.settings.hyperzod_api_key,
                "X-Tenant": str(self.settings.hyperzod_tenant_id),
                "Accept": "application/json",
            },
            transport=self.transport,
            timeout=20,
        )

    def _find(self, client: httpx.Client, partner: Partner) -> dict | None:
        wanted = {partner.code}
        if partner.hyperzod_synced_code:
            wanted.add(partner.hyperzod_synced_code)
        found: dict | None = None
        for page in range(1, 6):
            response = client.get(
                LIST_PATH,
                params={"created_by": "tenant", "page": page, "per_page": 100},
            )
            payload = self._read(response, "list coupons")
            rows = _rows(payload)
            for row in rows:
                row_id = coupon_id_of(row)
                if partner.hyperzod_coupon_id and row_id == partner.hyperzod_coupon_id:
                    return row
                if coupon_code_of(row) in wanted:
                    found = row
            if found or len(rows) < 100:
                break
        return found

    def _post(self, client: httpx.Client, path: str, body: dict) -> dict:
        response = client.post(path, json=body)
        payload = self._read(response, path.rsplit("/", 1)[-1])
        rows = _rows(payload)
        return rows[0] if rows else {}

    def _read(self, response: httpx.Response, action: str) -> dict:
        if response.status_code >= 300:
            raise HyperzodError(f"Hyperzod {action} failed ({response.status_code}). {self._message(response)}")
        try:
            payload = response.json()
        except ValueError as exc:
            raise HyperzodError(f"Hyperzod {action} did not return JSON.") from exc
        if isinstance(payload, dict) and payload.get("success") is False:
            raise HyperzodError(f"Hyperzod {action} failed. {payload.get('message') or 'Request was rejected.'}")
        return payload if isinstance(payload, dict) else {"data": payload}

    def _message(self, response: httpx.Response) -> str:
        try:
            payload = response.json()
        except ValueError:
            return _clip(response.text)
        if isinstance(payload, dict):
            message = payload.get("message") or ""
            data = payload.get("data")
            if isinstance(data, dict):
                bits = []
                for key, value in data.items():
                    if isinstance(value, list):
                        bits.append(f"{key}: {', '.join(str(item) for item in value)}")
                    elif value:
                        bits.append(f"{key}: {value}")
                if bits:
                    message = f"{message} {' '.join(bits)}".strip()
            return _clip(str(message or "Request was rejected."))
        return "Request was rejected."

    def _remember(self, partner: Partner, coupon: dict, status: str, detail: str) -> None:
        partner.hyperzod_coupon_id = coupon_id_of(coupon) or partner.hyperzod_coupon_id
        partner.hyperzod_synced_code = partner.code
        partner.hyperzod_sync_status = status
        partner.hyperzod_sync_detail = detail
        partner.hyperzod_synced_at = utcnow()


class HyperzodError(Exception):
    pass

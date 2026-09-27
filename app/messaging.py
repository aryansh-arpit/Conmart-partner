"""WhatsApp and SMS sending. Dry-run until MSG91 keys and a template name are set."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

import httpx

from app.config import Settings
from app.money import format_plain

log = logging.getLogger("conmart")

WHATSAPP_URL = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/"
SMS_URL = "https://control.msg91.com/api/v5/flow"


@dataclass
class Outbound:
    phone: str | None
    body: str
    kind: str
    variables: dict[str, str] = field(default_factory=dict)


@dataclass
class SendResult:
    status: str
    detail: str
    provider_payload: dict | None = None


class DryRunNotifier:
    def __init__(self, reason: str = "MESSAGING_MODE=dry_run"):
        self.reason = reason

    def send(self, message: Outbound) -> SendResult:
        detail = self.reason
        if not message.phone:
            detail += "; no phone number on the partner"
        log.info(
            "DRY-RUN %s to %s: %s",
            message.kind,
            message.phone or "(no phone)",
            message.body.replace("\n", " | "),
        )
        return SendResult(status="dry_run", detail=detail)


def messaging_badge(settings: Settings) -> tuple[str, str]:
    """(label, tone) for the header pill. tone is dry, live, or warn."""
    mode = settings.messaging_mode
    if mode in {"whatsapp", "sms", "both"} and _channel_ready(settings, mode):
        return (f"Messages: {mode} live", "live")
    if mode in {"whatsapp", "sms", "both"}:
        return ("Messages: keys missing, dry-run", "warn")
    return ("Messages: dry-run", "dry")


def _channel_ready(settings: Settings, mode: str) -> bool:
    if not settings.msg91_authkey:
        return False
    if mode in {"whatsapp", "both"}:
        if not settings.msg91_whatsapp_number or not settings.msg91_whatsapp_template:
            return False
    if mode == "sms" and not settings.msg91_sms_template_id:
        return False
    return True


def build_notifier(settings: Settings):
    mode = settings.messaging_mode
    if mode not in {"whatsapp", "sms", "both"}:
        return DryRunNotifier()
    if not _channel_ready(settings, mode):
        missing = []
        if not settings.msg91_authkey:
            missing.append("MSG91_AUTHKEY")
        if mode in {"whatsapp", "both"} and not settings.msg91_whatsapp_number:
            missing.append("MSG91_WHATSAPP_NUMBER")
        if mode in {"whatsapp", "both"} and not settings.msg91_whatsapp_template:
            missing.append("MSG91_WHATSAPP_TEMPLATE_NAME")
        if mode == "sms" and not settings.msg91_sms_template_id:
            missing.append("MSG91_SMS_TEMPLATE_ID")
        return DryRunNotifier(reason="dry-run because missing " + ", ".join(missing))
    return Msg91Notifier(settings)


def phone_91(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) == 10:
        return "91" + digits
    if len(digits) == 12 and digits.startswith("91"):
        return digits
    return None


def commission_components(variables: dict[str, str]) -> dict:
    # Edit this if the approved Meta template uses a different variable order.
    # Suggested template:
    # Kaarigar Partner: Aapke code {{1}} se ₹{{2}} ka order deliver hua. Commission: ₹{{3}}.
    # Aapka kul balance: ₹{{4}}. Payment {{5}} ko UPI par.
    return {
        "body_1": {"type": "text", "value": variables.get("code", "")},
        "body_2": {"type": "text", "value": variables.get("order_value", "")},
        "body_3": {"type": "text", "value": variables.get("commission", "")},
        "body_4": {"type": "text", "value": variables.get("balance", "")},
        "body_5": {"type": "text", "value": variables.get("payout_when", "")},
    }


def payout_components(variables: dict[str, str]) -> dict:
    # Suggested payout template variables:
    # {{1}} name, {{2}} code, {{3}} week, {{4}} orders summary,
    # {{5}} commission, {{6}} UPI, {{7}} UTR, {{8}} payment date.
    return {
        "body_1": {"type": "text", "value": variables.get("name", "")},
        "body_2": {"type": "text", "value": variables.get("code", "")},
        "body_3": {"type": "text", "value": variables.get("week", "")},
        "body_4": {"type": "text", "value": variables.get("orders", "")[:900]},
        "body_5": {"type": "text", "value": variables.get("commission", "")},
        "body_6": {"type": "text", "value": variables.get("upi", "")},
        "body_7": {"type": "text", "value": variables.get("utr", "")},
        "body_8": {"type": "text", "value": variables.get("paid_on", "")},
    }


def components_for(kind: str, variables: dict[str, str]) -> dict:
    if kind in {"payout", "weekly_empty"}:
        return payout_components(variables)
    return commission_components(variables)


def sms_variables(message: Outbound) -> dict[str, str]:
    # Match these names to the approved MSG91 / DLT flow variables.
    v = message.variables
    return {
        "var1": v.get("code", ""),
        "var2": v.get("order_value", ""),
        "var3": v.get("commission", ""),
        "var4": v.get("balance", ""),
        "var5": v.get("payout_when", message.body[:300]),
    }


def whatsapp_request_body(settings: Settings, to: str, template: str, components: dict) -> dict:
    template_block = {
        "name": template,
        "language": {"code": settings.msg91_whatsapp_language or "en", "policy": "deterministic"},
        "to_and_components": [{"to": [to], "components": components}],
    }
    if settings.msg91_whatsapp_namespace:
        template_block["namespace"] = settings.msg91_whatsapp_namespace
    return {
        "integrated_number": "".join(ch for ch in settings.msg91_whatsapp_number if ch.isdigit()),
        "content_type": "template",
        "payload": {
            "messaging_product": "whatsapp",
            "type": "template",
            "template": template_block,
        },
    }


def template_for(settings: Settings, kind: str) -> str:
    if kind in {"payout", "weekly_empty"}:
        return settings.msg91_payout_template
    if kind in {"reversal", "adjustment"}:
        return settings.msg91_reversal_template
    return settings.msg91_whatsapp_template


class Msg91Notifier:
    def __init__(self, settings: Settings):
        self.settings = settings

    def send(self, message: Outbound) -> SendResult:
        mode = self.settings.messaging_mode
        to = phone_91(message.phone)
        if not to:
            log.info(
                "DRY-RUN %s (no usable phone) : %s",
                message.kind,
                message.body.replace("\n", " | "),
            )
            return SendResult(status="dry_run", detail="no phone number on the partner; message logged only")

        details = []
        payload = None
        status = "sent"
        if mode in {"whatsapp", "both"}:
            template = template_for(self.settings, message.kind)
            if not template:
                status = "dry_run"
                details.append(f"no WhatsApp template configured for {message.kind}")
                log.info("DRY-RUN %s to %s: %s", message.kind, to, message.body.replace("\n", " | "))
            else:
                payload = whatsapp_request_body(
                    self.settings, to, template, components_for(message.kind, message.variables)
                )
                result = _post(WHATSAPP_URL, self.settings.msg91_authkey, payload)
                details.append("whatsapp " + result)
                if not result.startswith("ok"):
                    status = "failed"
        if mode in {"sms", "both"}:
            if not self.settings.msg91_sms_template_id:
                details.append("no SMS template id")
                if mode == "sms":
                    status = "dry_run"
                    log.info("DRY-RUN sms %s to %s: %s", message.kind, to, message.body.replace("\n", " | "))
            else:
                sms_payload = {
                    "template_id": self.settings.msg91_sms_template_id,
                    "recipients": [{"mobiles": to, **sms_variables(message)}],
                }
                if self.settings.msg91_sender_id:
                    sms_payload["sender"] = self.settings.msg91_sender_id
                result = _post(SMS_URL, self.settings.msg91_authkey, sms_payload)
                details.append("sms " + result)
                payload = sms_payload
                if not result.startswith("ok"):
                    status = "failed"
        return SendResult(status=status, detail="; ".join(details), provider_payload=payload)


def _post(url: str, authkey: str, payload: dict) -> str:
    try:
        response = httpx.post(
            url,
            json=payload,
            headers={"authkey": authkey, "Content-Type": "application/json"},
            timeout=15,
        )
    except httpx.HTTPError as exc:
        log.warning("MSG91 request failed: %s", exc)
        return f"error {exc}"
    snippet = response.text[:400].replace("\n", " ")
    if response.status_code >= 300:
        log.warning("MSG91 HTTP %s: %s", response.status_code, snippet)
        return f"HTTP {response.status_code} {snippet}"
    return f"ok {snippet}"


def template_variables(
    *,
    code: str,
    order_value,
    commission,
    balance,
    payout_when: str,
    order_id: str = "",
    name: str = "",
    week: str = "",
    orders: str = "",
    upi: str = "",
    utr: str = "",
    paid_on: str = "",
) -> dict[str, str]:
    return {
        "code": code,
        "order_value": format_plain(order_value) if order_value is not None else "",
        "commission": format_plain(commission) if commission is not None else "",
        "balance": format_plain(balance) if balance is not None else "",
        "payout_when": payout_when,
        "order_id": order_id,
        "name": name,
        "week": week,
        "orders": orders,
        "upi": upi or "UPI ID missing",
        "utr": utr or "—",
        "paid_on": paid_on,
    }

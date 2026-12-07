"""Errors safe to show on the desk. Known secrets are stripped before display or logs."""

from __future__ import annotations

import re

_SECRET_ATTRS = (
    "secret_key",
    "admin_password",
    "webhook_secret",
    "warehouse_password",
    "accountant_password",
    "hyperzod_api_key",
    "msg91_authkey",
    "test_shop_password",
    "howto_llm_api_key",
    "howto_image_api_key",
    "howto_search_api_key",
)


class HowToError(Exception):
    pass


def secret_values(settings) -> list[str]:
    found = []
    for name in _SECRET_ATTRS:
        value = str(getattr(settings, name, "") or "")
        if len(value) >= 8:
            found.append(value)
    found.sort(key=len, reverse=True)
    return found


def redact(text: str, settings) -> str:
    cleaned = text or ""
    for value in secret_values(settings):
        cleaned = cleaned.replace(value, "[redacted]")
    cleaned = re.sub(r"(?i)bearer\s+[A-Za-z0-9._\-]{8,}", "Bearer [redacted]", cleaned)
    cleaned = re.sub(r"(?i)(api[_-]?key[\"']?\s*[:=]\s*[\"']?)[^\"'\s,&]{8,}", r"\1[redacted]", cleaned)
    cleaned = re.sub(r"sk-[A-Za-z0-9_\-]{8,}", "[redacted]", cleaned)
    return cleaned

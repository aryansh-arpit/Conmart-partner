"""Environment settings. Secrets stay in the environment, not in code."""

from __future__ import annotations

import os
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
DEV_ADMIN_PASSWORD = "conmart-local"
DEV_SECRET_KEY = "dev-secret-change-me"


@dataclass
class Settings:
    env: str
    database_url: str
    admin_password: str
    admin_password_is_default: bool
    secret_key: str
    webhook_secret: str
    messaging_mode: str
    msg91_authkey: str
    msg91_whatsapp_number: str
    msg91_whatsapp_template: str
    msg91_whatsapp_namespace: str
    msg91_whatsapp_language: str
    msg91_payout_template: str
    msg91_reversal_template: str
    msg91_sms_template_id: str
    msg91_sender_id: str
    app_base_url: str
    commission_rate: Decimal
    hyperzod_api_key: str = ""
    hyperzod_tenant_id: str = ""
    hyperzod_api_base: str = "https://api.hyperzod.app"

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(ROOT / ".env")
        env = os.getenv("ENV", "development").strip().lower() or "development"
        password = os.getenv("ADMIN_PASSWORD", "").strip()
        secret = os.getenv("SECRET_KEY", "").strip()
        is_default_password = False
        if not password:
            if env == "production":
                raise RuntimeError("ADMIN_PASSWORD is required when ENV=production")
            password = DEV_ADMIN_PASSWORD
            is_default_password = True
        if not secret:
            if env == "production":
                raise RuntimeError("SECRET_KEY is required when ENV=production")
            secret = DEV_SECRET_KEY
        rate_raw = os.getenv("COMMISSION_RATE", "0.01").strip() or "0.01"
        return cls(
            env=env,
            database_url=os.getenv("DATABASE_URL", "sqlite:///./data/conmart.db").strip(),
            admin_password=password,
            admin_password_is_default=is_default_password,
            secret_key=secret,
            webhook_secret=os.getenv("WEBHOOK_SECRET", "").strip(),
            messaging_mode=os.getenv("MESSAGING_MODE", "dry_run").strip().lower() or "dry_run",
            msg91_authkey=os.getenv("MSG91_AUTHKEY", "").strip(),
            msg91_whatsapp_number=os.getenv("MSG91_WHATSAPP_NUMBER", "").strip(),
            msg91_whatsapp_template=os.getenv("MSG91_WHATSAPP_TEMPLATE_NAME", "").strip(),
            msg91_whatsapp_namespace=os.getenv("MSG91_WHATSAPP_TEMPLATE_NAMESPACE", "").strip(),
            msg91_whatsapp_language=os.getenv("MSG91_WHATSAPP_LANGUAGE", "en").strip() or "en",
            msg91_payout_template=os.getenv("MSG91_WHATSAPP_PAYOUT_TEMPLATE_NAME", "").strip(),
            msg91_reversal_template=os.getenv("MSG91_WHATSAPP_REVERSAL_TEMPLATE_NAME", "").strip(),
            msg91_sms_template_id=os.getenv("MSG91_SMS_TEMPLATE_ID", "").strip(),
            msg91_sender_id=os.getenv("MSG91_SENDER_ID", "").strip(),
            app_base_url=os.getenv("APP_BASE_URL", "").strip().rstrip("/"),
            commission_rate=Decimal(rate_raw),
            hyperzod_api_key=os.getenv("HYPERZOD_API_KEY", "").strip(),
            hyperzod_tenant_id=os.getenv("HYPERZOD_TENANT_ID", "").strip(),
            hyperzod_api_base=(os.getenv("HYPERZOD_API_BASE", "https://api.hyperzod.app").strip() or "https://api.hyperzod.app").rstrip("/"),
        )

    @property
    def webhook_open(self) -> bool:
        return not self.webhook_secret

    @property
    def hyperzod_configured(self) -> bool:
        return bool(self.hyperzod_api_key and self.hyperzod_tenant_id)


CITIES = ["Lucknow", "Kanpur", "Gurgaon", "Ayodhya", "Gorakhpur"]
TRADES = ["Electrician", "Plumber", "Painter", "Carpenter", "Contractor", "Other"]
PARTNER_STATUSES = ["active", "paused", "blocked"]

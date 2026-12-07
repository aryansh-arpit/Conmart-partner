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
    hyperzod_merchant_id: str = "6aafe99acb3e573746044b52"
    hyperzod_auth_mode: str = "api_key"
    stock_sync_dry_run: bool = True
    warehouse_password: str = ""
    warehouse_password_is_default: bool = False
    low_stock_default: int = 10
    bill_upload_dir: str = ""
    stock_post_on: str = "bill"
    stock_valuation: str = "average"
    accountant_password: str = ""
    accountant_password_is_default: bool = False
    catalog_refresh_seconds: int = 900
    catalog_write_dry_run: bool = True
    warehouse_can_add_photos: bool = False
    hyperzod_upload_base: str = "https://upload.hyperzod.app"
    test_shop_password: str = ""
    howto_enabled: bool = False
    howto_llm_api_key: str = ""
    howto_llm_base_url: str = "https://api.openai.com/v1"
    howto_llm_model: str = ""
    howto_image_api_key: str = ""
    howto_image_base_url: str = "https://api.openai.com/v1"
    howto_image_model: str = ""
    howto_image_quality: str = "low"
    howto_search_api_key: str = ""
    howto_search_base_url: str = "https://api.tavily.com"
    howto_daily_cap: int = 4
    howto_inline: bool = False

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
        warehouse = os.getenv("WAREHOUSE_PASSWORD", "").strip()
        warehouse_default = False
        if not warehouse and env != "production":
            warehouse = "warehouse-local"
            warehouse_default = True
        auth_mode = os.getenv("HYPERZOD_AUTH_MODE", "api_key").strip().lower() or "api_key"
        if auth_mode not in {"api_key", "bearer"}:
            auth_mode = "api_key"
        try:
            low_stock = int(os.getenv("LOW_STOCK_DEFAULT", "10").strip() or "10")
        except ValueError:
            low_stock = 10
        post_on = os.getenv("STOCK_POST_ON", "bill").strip().lower() or "bill"
        if post_on not in {"bill", "grn"}:
            post_on = "bill"
        valuation = os.getenv("STOCK_VALUATION", "average").strip().lower() or "average"
        if valuation not in {"average", "fifo"}:
            valuation = "average"
        accountant = os.getenv("ACCOUNTANT_PASSWORD", "").strip()
        accountant_default = False
        if not accountant and env != "production":
            accountant = "accountant-local"
            accountant_default = True
        try:
            refresh_seconds = int(os.getenv("CATALOG_REFRESH_SECONDS", "900").strip() or "900")
        except ValueError:
            refresh_seconds = 900
        if refresh_seconds < 0:
            refresh_seconds = 0
        catalog_write_dry_run = _flag(os.getenv("CATALOG_WRITE_DRY_RUN", "1"))
        upload_base = (os.getenv("HYPERZOD_UPLOAD_BASE", "https://upload.hyperzod.app").strip() or "https://upload.hyperzod.app").rstrip("/")
        try:
            howto_cap = int((os.getenv("HOWTO_DAILY_CAP", "4") or "4").strip() or "4")
        except ValueError:
            howto_cap = 4
        if howto_cap < 0:
            howto_cap = 4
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
            hyperzod_merchant_id=os.getenv("HYPERZOD_MERCHANT_ID", "6aafe99acb3e573746044b52").strip()
            or "6aafe99acb3e573746044b52",
            hyperzod_auth_mode=auth_mode,
            stock_sync_dry_run=_flag(os.getenv("STOCK_SYNC_DRY_RUN", "1")),
            warehouse_password=warehouse,
            warehouse_password_is_default=warehouse_default,
            low_stock_default=low_stock,
            bill_upload_dir=os.getenv("BILL_UPLOAD_DIR", "").strip(),
            stock_post_on=post_on,
            stock_valuation=valuation,
            accountant_password=accountant,
            accountant_password_is_default=accountant_default,
            catalog_refresh_seconds=refresh_seconds,
            catalog_write_dry_run=catalog_write_dry_run,
            warehouse_can_add_photos=_flag(os.getenv("WAREHOUSE_CAN_ADD_PHOTOS", "0"), default=False),
            hyperzod_upload_base=upload_base,
            test_shop_password=os.getenv("TEST_SHOP_PASSWORD", "").strip(),
            howto_enabled=_flag(os.getenv("HOWTO_ENABLED"), default=False),
            howto_llm_api_key=os.getenv("HOWTO_LLM_API_KEY", "").strip(),
            howto_llm_base_url=_base_url("HOWTO_LLM_BASE_URL", "https://api.openai.com/v1"),
            howto_llm_model=os.getenv("HOWTO_LLM_MODEL", "").strip(),
            howto_image_api_key=os.getenv("HOWTO_IMAGE_API_KEY", "").strip(),
            howto_image_base_url=_base_url("HOWTO_IMAGE_BASE_URL", "https://api.openai.com/v1"),
            howto_image_model=os.getenv("HOWTO_IMAGE_MODEL", "").strip(),
            howto_image_quality=os.getenv("HOWTO_IMAGE_QUALITY", "low").strip(),
            howto_search_api_key=os.getenv("HOWTO_SEARCH_API_KEY", "").strip(),
            howto_search_base_url=_base_url("HOWTO_SEARCH_BASE_URL", "https://api.tavily.com"),
            howto_daily_cap=howto_cap,
        )

    @property
    def webhook_open(self) -> bool:
        return not self.webhook_secret

    @property
    def hyperzod_configured(self) -> bool:
        return bool(self.hyperzod_api_key and self.hyperzod_tenant_id)


def _base_url(name: str, default: str) -> str:
    return (os.getenv(name, default).strip() or default).rstrip("/")


def _flag(value: str | None, default: bool = True) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


CITIES = ["Lucknow", "Kanpur", "Gurgaon", "Ayodhya", "Gorakhpur"]
TRADES = ["Electrician", "Plumber", "Painter", "Carpenter", "Contractor", "Other"]
PARTNER_STATUSES = ["active", "paused", "blocked"]

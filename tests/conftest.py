from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def settings(tmp_path):
    return Settings(
        env="test",
        database_url=f"sqlite:///{tmp_path}/conmart.db",
        admin_password="test-pass",
        admin_password_is_default=False,
        secret_key="test-secret",
        webhook_secret="hook-secret",
        messaging_mode="dry_run",
        msg91_authkey="",
        msg91_whatsapp_number="",
        msg91_whatsapp_template="",
        msg91_whatsapp_namespace="",
        msg91_whatsapp_language="en",
        msg91_payout_template="",
        msg91_reversal_template="",
        msg91_sms_template_id="",
        msg91_sender_id="",
        app_base_url="http://test.local",
        commission_rate=Decimal("0.01"),
    )


@pytest.fixture
def client(settings):
    application = create_app(settings)
    with TestClient(application) as test_client:
        yield test_client


def login(client: TestClient) -> TestClient:
    response = client.post("/login", data={"password": "test-pass", "nxt": "/"}, follow_redirects=False)
    assert response.status_code == 303
    return client

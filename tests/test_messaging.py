from app.config import Settings
from app.messaging import commission_components, whatsapp_request_body


def test_whatsapp_payload_matches_msg91_template_shape():
    settings = Settings(
        env="test",
        database_url="sqlite://",
        admin_password="x",
        admin_password_is_default=False,
        secret_key="y",
        webhook_secret="",
        messaging_mode="whatsapp",
        msg91_authkey="secret-auth",
        msg91_whatsapp_number="+91 99999 00000",
        msg91_whatsapp_template="conmart_commission",
        msg91_whatsapp_namespace="ns",
        msg91_whatsapp_language="en",
        msg91_payout_template="",
        msg91_reversal_template="",
        msg91_sms_template_id="",
        msg91_sender_id="",
        app_base_url="",
        commission_rate=__import__("decimal").Decimal("0.01"),
    )
    body = whatsapp_request_body(
        settings,
        "919999900000",
        "conmart_commission",
        commission_components(
            {
                "code": "YUSUF50",
                "order_value": "9,850",
                "commission": "98.50",
                "balance": "450",
                "payout_when": "Monday, 28 Sep",
            }
        ),
    )
    assert body["integrated_number"] == "919999900000"
    assert body["content_type"] == "template"
    template = body["payload"]["template"]
    assert template["name"] == "conmart_commission"
    assert template["namespace"] == "ns"
    assert template["to_and_components"][0]["to"] == ["919999900000"]
    assert template["to_and_components"][0]["components"]["body_1"]["value"] == "YUSUF50"
    assert "secret-auth" not in str(body)

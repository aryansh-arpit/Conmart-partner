"""Auth, sessions, city scope, and a few unsafe inputs."""

from app.inventory.specs import build_description_html, parse_copy
from app.models import Godown, PurchaseBill, StaffGodown, StaffUser, Supplier, Warehouse
from app.staffing import hash_password, new_totp_secret, verify_totp
from tests.conftest import login


def _csrf(client, path="/purchase"):
    import re

    page = client.get(path)
    return re.search(r'name="csrf" value="([^"]+)"', page.text).group(1)


def test_security_headers_and_logout_kills_the_cookie(client):
    login(client)
    page = client.get("/purchase")
    assert page.headers["x-content-type-options"] == "nosniff"
    assert page.headers["x-frame-options"] == "DENY"
    assert "frame-ancestors" in page.headers["content-security-policy"]
    cookie = client.cookies.get("conmart_session")
    client.post("/logout", data={"csrf": _csrf(client)})
    client.cookies.set("conmart_session", cookie)
    again = client.get("/purchase", follow_redirects=False)
    assert again.status_code == 303
    assert again.headers["location"].startswith("/login")


def test_logout_without_csrf_does_not_sign_out(client):
    login(client)
    denied = client.post("/logout", data={"csrf": "nope"}, follow_redirects=False)
    assert denied.status_code == 303
    assert client.get("/purchase").status_code == 200


def test_warehouse_cannot_create_products_or_use_shared_password_after_an_admin_exists(client):
    client.app.state.settings.warehouse_password = "wh-pass"
    session = client.app.state.session_factory()
    session.add(
        StaffUser(
            name="Owner",
            login_key="9990001111",
            role="admin",
            password_hash=hash_password("correct-horse"),
            active=1,
            must_change_password=0,
        )
    )
    session.commit()
    session.close()
    blocked = client.post(
        "/login",
        data={"username": "warehouse", "password": "wh-pass", "desk": "warehouse"},
        follow_redirects=False,
    )
    assert blocked.status_code == 403
    assert "mobile" in blocked.text.lower()


def test_weak_password_is_refused(client):
    login(client)
    token = _csrf(client, "/staff")
    saved = client.post(
        "/staff",
        data={"csrf": token, "name": "Raju", "mobile": "9811111111", "role": "warehouse", "password": "12345678", "city": "Lucknow"},
        follow_redirects=False,
    )
    assert saved.status_code == 303
    assert "number" in saved.headers["location"].lower() or "password" in saved.headers["location"].lower()


def test_scoped_accountant_cannot_open_another_city_bill(client):
    session = client.app.state.session_factory()
    other = Warehouse(name="Kanpur", city="Kanpur", state_name="Uttar Pradesh", state_code="09", code="KNP", active=1)
    session.add(other)
    session.flush()
    away = Godown(warehouse_id=other.id, name="Kanpur store", code="KNP1", city="Kanpur", sellable=1, active=1)
    session.add(away)
    session.add(Supplier(name="Kanpur mill", city="Kanpur", active=1))
    session.flush()
    home = session.scalar(__import__("sqlalchemy").select(Godown).where(Godown.code == "MAIN"))
    staff = StaffUser(
        name="Books",
        login_key="9810000002",
        role="accountant",
        city="Lucknow",
        password_hash=hash_password("books-pass"),
        active=1,
        must_change_password=0,
    )
    session.add(staff)
    session.flush()
    session.add(StaffGodown(staff_id=staff.id, godown_id=home.id))
    bill = PurchaseBill(
        supplier_id=session.scalar(__import__("sqlalchemy").select(Supplier.id).where(Supplier.name == "Kanpur mill")),
        warehouse_id=other.id,
        godown_id=away.id,
        bill_no="KNP-1",
        bill_no_key="knp-1",
        bill_date=__import__("datetime").date(2026, 12, 2),
        status="posted",
    )
    session.add(bill)
    session.commit()
    bill_id = bill.id
    session.close()
    signed = client.post("/login", data={"username": "9810000002", "password": "books-pass"}, follow_redirects=False)
    assert signed.status_code == 303
    hidden = client.get(f"/purchase/bills/{bill_id}", follow_redirects=False)
    assert hidden.status_code == 303
    assert hidden.headers["location"].startswith("/purchase")


def test_script_in_a_question_is_escaped():
    html = build_description_html("", [], [{"question": "<script>alert(1)</script>", "answer": "No"}])
    assert "<script>" not in html
    assert "&lt;script&gt;" in html
    assert parse_copy(html)["faqs"][0]["question"] == "<script>alert(1)</script>"


def test_totp_blocks_login_until_the_code_matches(client):
    secret = new_totp_secret()
    session = client.app.state.session_factory()
    session.add(
        StaffUser(
            name="Owner",
            login_key="9810000003",
            role="admin",
            password_hash=hash_password("owner-pass"),
            active=1,
            must_change_password=0,
            totp_secret=secret,
        )
    )
    session.commit()
    session.close()
    denied = client.post("/login", data={"username": "9810000003", "password": "owner-pass"}, follow_redirects=False)
    assert denied.status_code == 401
    code = __import__("app.staffing", fromlist=["_totp_code"])._totp_code(secret, int(__import__("time").time()))
    assert verify_totp(secret, code)
    allowed = client.post(
        "/login",
        data={"username": "9810000003", "password": "owner-pass", "totp": code},
        follow_redirects=False,
    )
    assert allowed.status_code == 303


def test_production_webhook_without_a_secret_is_refused(client):
    client.app.state.settings.env = "production"
    client.app.state.settings.webhook_secret = ""
    denied = client.post("/webhooks/hyperzod", json={"event": "order.completed"})
    assert denied.status_code == 401

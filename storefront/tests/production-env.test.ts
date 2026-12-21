import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { otpDevMode, sessionCookiesSecure } from "../src/lib/auth";
import { otpDevEnabled } from "../src/lib/otp";
import { proxy } from "../src/proxy";
import { httpsRedirect } from "../src/lib/security";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-prod-env-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "prod-env-secret";
process.env.OTP_DEV_MODE = "true";

test("ENV=production enables Secure cookies and HSTS without disabling OTP_DEV_MODE", async () => {
  const previousEnv = process.env.ENV;
  const previousOtp = process.env.OTP_DEV_MODE;
  process.env.ENV = "production";
  process.env.OTP_DEV_MODE = "true";
  try {
    assert.equal(otpDevMode(), true);
    assert.equal(otpDevEnabled({ ENV: "production", OTP_DEV_MODE: "true" }), true);
    assert.equal(sessionCookiesSecure(), true);
    assert.equal(httpsRedirect("http", "conmart.in", "/cart"), "https://conmart.in/cart");

    const response = proxy(new NextRequest("https://conmart.in/cart"));
    assert.equal(response.headers.get("Strict-Transport-Security"), "max-age=31536000; includeSubDomains");

    const redirected = proxy(
      new NextRequest("http://conmart.in/cart", { headers: { "x-forwarded-proto": "http", host: "conmart.in" } }),
    );
    assert.equal(redirected.status, 308);
  } finally {
    process.env.ENV = previousEnv;
    process.env.OTP_DEV_MODE = previousOtp;
  }
});

test("ENV=production with OTP_DEV_MODE=true still issues a customer OTP and accepts bearer sessions", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { issueCustomerOtp } = await import("../src/lib/otp");
  bootstrap();

  const previousEnv = process.env.ENV;
  const previousOtp = process.env.OTP_DEV_MODE;
  process.env.ENV = "production";
  process.env.OTP_DEV_MODE = "true";
  delete process.env.MSG91_AUTH_KEY;
  delete process.env.MSG91_AUTHKEY;
  delete process.env.MSG91_OTP_TEMPLATE_ID;
  try {
    const issued = await issueCustomerOtp({ phoneRaw: "9811111111", ip: "prod-otp", code: "135790" });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;
    assert.equal(issued.devCode, "135790");

    const apiOtp = await handleV1(
      new Request("http://127.0.0.1/api/v1/auth/otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: "9822222222" }),
      }),
      ["auth", "otp"],
    );
    const apiOtpBody = (await apiOtp.json()) as { ok: boolean; data?: { devCode?: string } };
    assert.equal(apiOtp.status, 200);
    assert.equal(apiOtpBody.ok, true);
    assert.equal(typeof apiOtpBody.data?.devCode, "string");

    const verified = await handleV1(
      new Request("http://127.0.0.1/api/v1/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: "9822222222", code: apiOtpBody.data?.devCode }),
      }),
      ["auth", "verify"],
    );
    const verifiedBody = (await verified.json()) as { ok: boolean; data?: { token: string } };
    assert.equal(verifiedBody.ok, true);
    const token = verifiedBody.data?.token || "";
    assert.ok(token);

    const me = await handleV1(
      new Request("http://127.0.0.1/api/v1/auth/me", {
        headers: { authorization: `Bearer ${token}` },
      }),
      ["auth", "me"],
    );
    assert.equal(me.status, 200);

    const adminLogin = await handleV1(
      new Request("http://127.0.0.1/api/v1/admin/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "owner@conmart.in", password: "test-admin-password" }),
      }),
      ["admin", "auth", "login"],
    );
    const adminBody = (await adminLogin.json()) as { ok: boolean; data?: { token: string } };
    assert.equal(adminLogin.status, 200, JSON.stringify(adminBody));
    const adminMe = await handleV1(
      new Request("http://127.0.0.1/api/v1/admin/auth/me", {
        headers: { authorization: `Bearer ${adminBody.data?.token || ""}` },
      }),
      ["admin", "auth", "me"],
    );
    assert.equal(adminMe.status, 200);
  } finally {
    process.env.ENV = previousEnv;
    process.env.OTP_DEV_MODE = previousOtp;
  }
});

test("ops PIN login still works when ENV=production", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const previousEnv = process.env.ENV;
  process.env.ENV = "production";
  try {
    const { hashPassword } = await import("../src/lib/passwords");
    const { getSqlite, nowIso } = await import("../src/lib/db");
    const sqlite = getSqlite();
    const warehouseId = Number(
      sqlite
        .prepare(
          `INSERT INTO ops_warehouses (code, name, city_id, store_id, active)
           SELECT 'SEC-WH', 'Security WH', id, (SELECT id FROM stores WHERE city_id = cities.id LIMIT 1), 1
           FROM cities WHERE slug = 'lucknow'`,
        )
        .run().lastInsertRowid,
    );
    const staffId = Number(
      sqlite
        .prepare(
          `INSERT INTO ops_staff (code, name, role, pin_hash, active, failed_attempts, created_at)
           VALUES ('SEC-OWN', 'Security Owner', 'manager', ?, 1, 0, ?)`,
        )
        .run(hashPassword("2468"), nowIso()).lastInsertRowid,
    );
    sqlite.prepare("INSERT INTO ops_staff_warehouses (staff_id, warehouse_id) VALUES (?, ?)").run(staffId, warehouseId);
    const { attemptPinLogin } = await import("../src/lib/ops/pin");
    const login = attemptPinLogin({ code: "SEC-OWN", pin: "2468" });
    assert.equal(login.ok, true);
  } finally {
    process.env.ENV = previousEnv;
  }
});

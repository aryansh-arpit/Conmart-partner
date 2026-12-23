import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-rider-required-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "rider-required-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.ACCEPT_ORDERS;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  const status = await import("../src/lib/admin-order-status");
  const guard = await import("../src/lib/rider-required");
  return { db, handleV1, status, guard };
})();

function insertConfirmed(sqlite: ReturnType<typeof import("../src/lib/db/index").getSqlite>, number: string) {
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(lucknow.id) as { id: number };
  const stamp = new Date().toISOString();
  return Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
         VALUES (?, ?, 'Site', '919800011122', ?, ?, 'Site 1', '226001', 'confirmed', 'cod', 'pending', 40000, 40000, ?, ?)`,
      )
      .run(number, `tok-${number}`, lucknow.id, store.id, stamp, stamp).lastInsertRowid,
  );
}

async function adminToken(handleV1: typeof import("../src/lib/v1/router").handleV1) {
  const login = await handleV1(
    new Request("http://127.0.0.1/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier: "owner@conmart.in", password: "test-admin-password" }),
    }),
    ["admin", "auth", "login"],
  );
  const body = (await login.json()) as { data: { token: string } };
  return body.data.token;
}

test("delivery-stage statuses require an assigned rider", async () => {
  const { guard } = await ready;
  assert.equal(guard.statusRequiresRider("out_for_delivery"), true);
  assert.equal(guard.statusRequiresRider("delivered"), true);
  assert.equal(guard.statusRequiresRider("dispatched"), true);
  assert.equal(guard.statusRequiresRider("picked_up"), true);
  assert.equal(guard.statusRequiresRider("PICKED_UP"), true);
  assert.equal(guard.statusRequiresRider("packing"), false);
  assert.equal(guard.riderRequiredMessage("en"), "Assign a rider first.");
  assert.equal(guard.riderRequiredMessage("hi"), "पहले राइडर असाइन करें।");
  assert.equal(guard.riderRequiredMessage("hinglish"), "Pehle rider assign karein.");
});

test("PATCH admin status to out_for_delivery without a rider returns RIDER_REQUIRED", async () => {
  const { db, handleV1 } = await ready;
  const sqlite = db.getSqlite();
  const orderId = insertConfirmed(sqlite, "CM-NORIDER-API");
  const token = await adminToken(handleV1);
  const expected = {
    en: "Assign a rider first.",
    hi: "पहले राइडर असाइन करें।",
    hinglish: "Pehle rider assign karein.",
  } as const;
  for (const lang of ["en", "hi", "hinglish"] as const) {
    const response = await handleV1(
      new Request(`http://127.0.0.1/api/v1/admin/orders/${orderId}/status`, {
        method: "PATCH",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-conmart-lang": lang },
        body: JSON.stringify({ status: "out_for_delivery" }),
      }),
      ["admin", "orders", String(orderId), "status"],
    );
    assert.equal(response.status, 409);
    const json = (await response.json()) as {
      ok: boolean;
      error: { code: string; message: string; messages: { en: string; hi: string; hinglish: string }; details: Record<string, unknown> };
    };
    assert.equal(json.ok, false);
    assert.equal(json.error.code, "RIDER_REQUIRED");
    assert.equal(json.error.message, expected[lang]);
    assert.deepEqual(json.error.messages, expected);
    assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string }).status, "confirmed");
  }
});

test("staff status action blocks out_for_delivery until a rider is assigned", async () => {
  const { db, status } = await ready;
  const sqlite = db.getSqlite();
  const orderId = insertConfirmed(sqlite, "CM-NORIDER-ACTION");
  const owner = sqlite.prepare("SELECT id, email, role, store_id as storeId FROM staff WHERE email = 'owner@conmart.in'").get() as {
    id: number;
    email: string;
    role: "owner";
    storeId: number | null;
  };
  const blocked = await status.applyStaffOrderStatus({
    orderId,
    status: "out_for_delivery",
    note: "",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
    lang: "en",
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "RIDER_REQUIRED");
    assert.equal(blocked.error, "Assign a rider first.");
  }
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string }).status, "confirmed");

  const riderId = Number(
    sqlite
      .prepare(
        `INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, demo, created_at, is_test)
         VALUES ('Assigned bike', '919700022200', 'pin', (SELECT id FROM cities WHERE slug = 'lucknow'), 'bike', 100, 1, 1, 0, ?, 0)`,
      )
      .run(new Date().toISOString()).lastInsertRowid,
  );
  sqlite.prepare("UPDATE orders SET delivery_rider_id = ?, delivery_status = 'ASSIGNED' WHERE id = ?").run(riderId, orderId);
  const moved = await status.applyStaffOrderStatus({
    orderId,
    status: "out_for_delivery",
    note: "left store",
    actor: owner.email,
    staffId: owner.id,
    role: owner.role,
    storeId: owner.storeId,
    lang: "en",
  });
  assert.equal(moved.ok, true, moved.ok ? "" : moved.error);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string }).status, "out_for_delivery");
});

test("setOrderStatus server action calls the rider-required guard", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/lib/actions/admin.ts"), "utf8");
  assert.match(source, /applyStaffOrderStatus/);
  const helper = fs.readFileSync(path.join(process.cwd(), "src/lib/admin-order-status.ts"), "utf8");
  assert.match(helper, /riderRequiredBlock/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("seedPhase2 skips demo warehouses, riders, and godown stock unless ENV is development", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-seed-guard-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "staging";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "false";

  const { bootstrap, bootProblem } = await import("../src/lib/bootstrap");
  bootstrap();
  assert.equal(bootProblem(), null);

  const { getSqlite } = await import("../src/lib/db/index");
  const sqlite = getSqlite();
  const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) as n FROM ${table}`).get() as { n: number }).n;
  assert.ok(count("cities") > 0);
  assert.equal(count("warehouses"), 0);
  assert.equal(count("riders"), 0);
  assert.equal(count("warehouse_inventory"), 0);
  assert.equal(
    sqlite.prepare("SELECT code FROM warehouses WHERE code IN ('LKO-GOMTI', 'LKO-ALAM', 'KNP-CIVIL')").all().length,
    0,
  );
});

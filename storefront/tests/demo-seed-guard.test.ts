import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

test("demo warehouse seed does not add warehouses or inventory to an existing database", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-seed-guard-"));
  const file = path.join(dir, "store.db");
  process.env.DATABASE_URL = `file:${file}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "test-secret";
  process.env.OTP_DEV_MODE = "false";
  delete process.env.SEED_DEMO_WAREHOUSES;

  const { bootstrap, bootProblem } = await import("../src/lib/bootstrap");
  bootstrap();
  assert.equal(bootProblem(), null);

  const { getSqlite } = await import("../src/lib/db/index");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const existing = sqlite.prepare("SELECT id FROM warehouses WHERE code = 'LKO-WH1'").get() as { id: number } | undefined;
  if (!existing) {
    sqlite.prepare(
      `INSERT INTO warehouses (city_id, name, code, address, lat, lon, pincodes, zones, active, created_at)
       VALUES (?, 'Live warehouse', 'LKO-WH1', 'Lucknow', 26.85, 80.95, '226010', 'Lucknow', 1, ?)`,
    ).run(city.id, new Date().toISOString());
  }
  sqlite.prepare("DELETE FROM warehouse_inventory").run();
  const before = (sqlite.prepare("SELECT COUNT(*) as n FROM warehouses").get() as { n: number }).n;

  const { seedPhase2 } = await import("../src/lib/phase2-seed");
  seedPhase2();
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM warehouses").get() as { n: number }).n, before);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM warehouses WHERE code = 'LKO-WH1'").get() as { n: number }).n, 1);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM warehouse_inventory").get() as { n: number }).n, 0);
  void Database;
});

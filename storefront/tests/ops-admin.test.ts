import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-ops-admin-"));
process.env.DATABASE_URL = `file:${path.join(dir, "admin.db")}`;
process.env.SECRET_KEY = "ops-admin-test-secret";
process.env.ENV = "development";
delete process.env.OPS_BOOTSTRAP_PIN;
delete process.env.OPS_PHOTO_DIR;

const ready = (async () => {
  const dbMod = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const passwords = await import("../src/lib/passwords");
  const admin = await import("../src/lib/ops/admin");
  const roles = await import("../src/lib/ops/roles");
  const photos = await import("../src/lib/ops/photos");
  const bootstrap = await import("../scripts/ops-bootstrap");
  dbMod.getDb();
  return { dbMod, schema, passwords, admin, roles, photos, bootstrap };
})();

type Actor = { staffId: number; role: "receiver" | "picker" | "packer" | "dispatcher" | "supervisor" | "manager"; warehouseId: number };

async function fixture() {
  const ctx = await ready;
  const { dbMod, schema, passwords } = ctx;
  const db = dbMod.getDb();
  const stamp = new Date().toISOString();
  const cityId = Number(db.insert(schema.cities).values({ slug: `city-${Date.now()}-${Math.random()}`, name: "Lucknow", enabled: true }).run().lastInsertRowid);
  const warehouseId = Number(
    db.insert(schema.opsWarehouses).values({ cityId, code: `WH-${cityId}`, name: "Lucknow Warehouse", address: "Lucknow", active: true }).run().lastInsertRowid,
  );
  function staff(code: string, role: Actor["role"], pin = "1111") {
    const staffId = Number(
      db
        .insert(schema.opsStaff)
        .values({ code, name: code, role, pinHash: passwords.hashPassword(pin), active: true, failedAttempts: 0, createdAt: stamp })
        .run().lastInsertRowid,
    );
    db.insert(schema.opsStaffWarehouses).values({ staffId, warehouseId }).run();
    const actor: Actor = { staffId, role, warehouseId };
    return actor;
  }
  return { ...ctx, db, cityId, warehouseId, staff };
}

test("supervisor can view admin and only a manager can change staff or warehouses", async () => {
  const fx = await fixture();
  assert.equal(fx.roles.opsCan("supervisor", "admin.view"), true);
  assert.equal(fx.roles.opsCan("supervisor", "admin"), false);
  assert.equal(fx.roles.opsCan("manager", "admin"), true);
  assert.equal(fx.roles.opsCan("picker", "admin.view"), false);
  assert.equal(fx.roles.opsCan("receiver", "admin"), false);

  const supervisor = fx.staff("SUP-ADMIN", "supervisor", "5555");
  const manager = fx.staff("MGR-ADMIN", "manager", "6666");
  const before = fx.db.select().from(fx.schema.opsStaff).all().length;
  const blocked = fx.admin.createStaff(supervisor, {
    name: "New Receiver",
    code: "RCV-NEW",
    role: "receiver",
    warehouseIds: [fx.warehouseId],
    pin: "1212",
    confirm: "1212",
  });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.equal(blocked.error, "not_allowed");
  assert.equal(fx.db.select().from(fx.schema.opsStaff).all().length, before);

  const created = fx.admin.createStaff(manager, {
    name: "New Receiver",
    code: "",
    role: "receiver",
    warehouseIds: [fx.warehouseId],
    pin: "1212",
    confirm: "1212",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const row = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, created.id)).get();
  assert.ok(row);
  if (!row) return;
  assert.ok(row.pinHash.startsWith("$argon2"));
  assert.notEqual(row.pinHash, "1212");
  assert.equal(fx.passwords.verifyPassword("1212", row.pinHash), true);
  const audits = fx.db.select().from(fx.schema.opsAuditLog).all();
  assert.equal(audits.some((item) => `${item.action} ${item.detail}`.includes("1212")), false);

  const roleBlocked = fx.admin.updateStaffRole(supervisor, { staffId: created.id, role: "picker" });
  assert.equal(roleBlocked.ok, false);
  const warehouseBlocked = fx.admin.createWarehouse(supervisor, { cityId: fx.cityId, code: "WH-NO", name: "Nope" });
  assert.equal(warehouseBlocked.ok, false);
  const activeBlocked = fx.admin.setStaffActive(supervisor, { staffId: created.id, active: false });
  assert.equal(activeBlocked.ok, false);
});

test("manager PIN reset replaces the hash, clears the lock, and the audit omits the PIN", async () => {
  const fx = await fixture();
  const manager = fx.staff("MGR-PIN", "manager", "6666");
  const supervisor = fx.staff("SUP-PIN", "supervisor", "5555");
  const receiver = fx.staff("RCV-PIN", "receiver", "1111");
  const original = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, receiver.staffId)).get();
  assert.ok(original);
  if (!original) return;

  const denied = fx.admin.resetStaffPin(supervisor, { staffId: receiver.staffId, pin: "2222", confirm: "2222" });
  assert.equal(denied.ok, false);
  if (denied.ok) return;
  assert.equal(denied.error, "not_allowed");
  const still = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, receiver.staffId)).get();
  assert.equal(still?.pinHash, original.pinHash);

  const mismatch = fx.admin.resetStaffPin(manager, { staffId: receiver.staffId, pin: "3333", confirm: "4444" });
  assert.equal(mismatch.ok, false);
  if (mismatch.ok) return;
  assert.equal(mismatch.error, "pin_mismatch");
  const short = fx.admin.resetStaffPin(manager, { staffId: receiver.staffId, pin: "12", confirm: "12" });
  assert.equal(short.ok, false);

  fx.db.update(fx.schema.opsStaff).set({ failedAttempts: 4, lockedUntil: new Date(Date.now() + 60_000).toISOString() }).where(eq(fx.schema.opsStaff.id, receiver.staffId)).run();
  const reset = fx.admin.resetStaffPin(manager, { staffId: receiver.staffId, pin: "909090", confirm: "909090" });
  assert.equal(reset.ok, true);
  const next = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, receiver.staffId)).get();
  assert.ok(next);
  if (!next) return;
  assert.notEqual(next.pinHash, original.pinHash);
  assert.notEqual(next.pinHash, "909090");
  assert.equal(fx.passwords.verifyPassword("909090", next.pinHash), true);
  assert.equal(fx.passwords.verifyPassword("1111", next.pinHash), false);
  assert.equal(next.failedAttempts, 0);
  assert.equal(next.lockedUntil, null);
  const audits = fx.db.select().from(fx.schema.opsAuditLog).all();
  const pinAudits = audits.filter((item) => item.action === "staff.pin_reset");
  assert.equal(pinAudits.length, 1);
  assert.equal(pinAudits[0]?.detail, "reset");
  assert.equal(audits.some((item) => item.detail.includes("909090")), false);

  const unlocked = fx.admin.unlockStaff(supervisor, receiver.staffId);
  assert.equal(unlocked.ok, false);
  assert.equal(fx.admin.unlockStaff(manager, receiver.staffId).ok, true);
  const selfOff = fx.admin.setStaffActive(manager, { staffId: manager.staffId, active: false });
  assert.equal(selfOff.ok, false);
  if (selfOff.ok) return;
  assert.equal(selfOff.error, "self");
});

test("manager can add a rack and bin and set the pick sort", async () => {
  const fx = await fixture();
  const manager = fx.staff("MGR-LOC", "manager", "6666");
  const rack = fx.admin.createLocation(manager, {
    warehouseId: fx.warehouseId,
    kind: "rack",
    parentId: null,
    code: "R-C",
    name: "Rack C",
    sortKey: 30,
  });
  assert.equal(rack.ok, true);
  if (!rack.ok) return;
  const bin = fx.admin.createLocation(manager, {
    warehouseId: fx.warehouseId,
    kind: "bin",
    parentId: rack.id,
    code: "C-01",
    name: "Bin C-01",
    sortKey: 31,
  });
  assert.equal(bin.ok, true);
  if (!bin.ok) return;
  const moved = fx.admin.updateLocation(manager, { locationId: bin.id, code: "C-01", name: "Bin C-01", sortKey: 5, active: true });
  assert.equal(moved.ok, true);
  const row = fx.db.select().from(fx.schema.opsLocations).where(eq(fx.schema.opsLocations.id, bin.id)).get();
  assert.equal(row?.sortKey, 5);
  const order = fx.admin.listAdminLocations(fx.warehouseId).map((item) => item.code);
  assert.deepEqual(order, ["C-01", "R-C"]);
});

test("OPS_PHOTO_DIR selects the upload directory", async () => {
  const { photos } = await ready;
  const previous = process.env.OPS_PHOTO_DIR;
  process.env.OPS_PHOTO_DIR = "/opt/conmart/data/ops-photos";
  assert.equal(photos.photosDir(), "/opt/conmart/data/ops-photos");
  delete process.env.OPS_PHOTO_DIR;
  assert.equal(photos.photosDir(), path.join(process.cwd(), "data", "ops-photos"));
  if (previous) process.env.OPS_PHOTO_DIR = previous;
});

test("production bootstrap creates only LKO-WH1 and MGR-ARPIT and does not print the PIN", async () => {
  const pin = "246810";
  const bootDir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-ops-boot-"));
  const dbFile = path.join(bootDir, "boot.db");
  const run = (env: NodeJS.ProcessEnv) =>
    spawnSync(process.execPath, ["--import", "tsx", "scripts/ops-bootstrap.ts"], {
      cwd: process.cwd(),
      env,
      encoding: "utf8",
    });
  const base: NodeJS.ProcessEnv = { ...process.env, ENV: "production", DATABASE_URL: `file:${dbFile}` };
  delete base.OPS_BOOTSTRAP_PIN;
  delete base.ADMIN_PASSWORD;
  const missing = run(base);
  assert.notEqual(missing.status, 0);
  assert.equal(`${missing.stdout}\n${missing.stderr}`.includes(pin), false);
  const bad = run({ ...base, OPS_BOOTSTRAP_PIN: "12ab" });
  assert.notEqual(bad.status, 0);
  assert.equal(bad.stdout.includes("12ab"), false);
  assert.equal(bad.stderr.includes("12ab"), false);
  assert.match(bad.stderr, /4 to 6 digits/);

  const first = run({ ...base, OPS_BOOTSTRAP_PIN: pin });
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  assert.equal(first.stdout.includes(pin), false);
  assert.equal(first.stderr.includes(pin), false);
  assert.match(first.stdout, /Warehouse LKO-WH1 created/);
  assert.match(first.stdout, /Manager MGR-ARPIT created/);

  const Database = (await import("better-sqlite3")).default;
  const sqlite = new Database(dbFile, { readonly: true });
  const warehouse = sqlite.prepare("SELECT code, name FROM ops_warehouses").all() as { code: string; name: string }[];
  assert.deepEqual(warehouse, [{ code: "LKO-WH1", name: "Conmart Lucknow Warehouse" }]);
  const people = sqlite.prepare("SELECT code, name, role, pin_hash as pinHash, active FROM ops_staff").all() as {
    code: string;
    name: string;
    role: string;
    pinHash: string;
    active: number;
  }[];
  assert.equal(people.length, 1);
  assert.equal(people[0]?.code, "MGR-ARPIT");
  assert.equal(people[0]?.name, "Arpit Agarwal");
  assert.equal(people[0]?.role, "manager");
  assert.equal(people[0]?.active, 1);
  assert.ok(people[0]?.pinHash.startsWith("$argon2"));
  assert.notEqual(people[0]?.pinHash, pin);
  const locations = sqlite.prepare("SELECT COUNT(*) as n FROM ops_locations").get() as { n: number };
  assert.equal(locations.n, 0);
  const hash = people[0]?.pinHash;
  sqlite.close();

  const second = run({ ...base, OPS_BOOTSTRAP_PIN: "135790" });
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /Warehouse LKO-WH1 exists/);
  assert.match(second.stdout, /Manager MGR-ARPIT exists/);
  assert.equal(second.stdout.includes("135790"), false);
  const again = new Database(dbFile, { readonly: true });
  const kept = again.prepare("SELECT pin_hash as pinHash FROM ops_staff WHERE code = 'MGR-ARPIT'").get() as { pinHash: string };
  assert.equal(kept.pinHash, hash);
  const locCount = again.prepare("SELECT COUNT(*) as n FROM ops_locations").get() as { n: number };
  assert.equal(locCount.n, 0);
  again.close();
});

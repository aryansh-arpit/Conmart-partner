/**
 * Production-safe ops bootstrap. Idempotent.
 * Creates warehouse LKO-WH1 and manager MGR-ARPIT when they are missing.
 * The PIN is read from OPS_BOOTSTRAP_PIN and is never printed.
 *
 *   OPS_BOOTSTRAP_PIN=•••• npm run ops:bootstrap
 */
import { eq } from "drizzle-orm";
import { hashPassword } from "../src/lib/passwords";
import { bootstrap } from "../src/lib/bootstrap";
import { getDb, nowIso } from "../src/lib/db";
import { cities, opsStaff, opsStaffWarehouses, opsWarehouses } from "../src/lib/db/schema";
import { opsAudit } from "../src/lib/ops/audit";

export type BootstrapResult =
  | { ok: true; warehouse: "created" | "exists"; manager: "created" | "exists" }
  | { ok: false; error: "pin_missing" | "pin_format" | "city" };

export function readBootstrapPin(raw: string | undefined): { ok: true; pin: string } | { ok: false; error: "pin_missing" | "pin_format" } {
  const pin = (raw ?? "").trim();
  if (!pin) return { ok: false, error: "pin_missing" };
  if (!/^\d{4,6}$/.test(pin)) return { ok: false, error: "pin_format" };
  return { ok: true, pin };
}

function ensureLucknow(): number | null {
  const db = getDb();
  const existing = db.select().from(cities).where(eq(cities.slug, "lucknow")).get();
  if (existing) return existing.id;
  if (db.select().from(cities).all().length === 0) bootstrap();
  const after = getDb().select().from(cities).where(eq(cities.slug, "lucknow")).get();
  if (after) return after.id;
  const inserted = getDb().insert(cities).values({ slug: "lucknow", name: "Lucknow", enabled: true }).run();
  return Number(inserted.lastInsertRowid) || null;
}

export function bootstrapOps(pinRaw: string | undefined = process.env.OPS_BOOTSTRAP_PIN): BootstrapResult {
  const pin = readBootstrapPin(pinRaw);
  if (!pin.ok) return pin;
  const cityId = ensureLucknow();
  if (!cityId) return { ok: false, error: "city" };
  const db = getDb();
  let warehouse = db.select().from(opsWarehouses).where(eq(opsWarehouses.code, "LKO-WH1")).get();
  let warehouseState: "created" | "exists" = "exists";
  if (!warehouse) {
    const inserted = db
      .insert(opsWarehouses)
      .values({
        cityId,
        code: "LKO-WH1",
        name: "Conmart Lucknow Warehouse",
        address: "Lucknow",
        active: true,
      })
      .run();
    warehouse = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, Number(inserted.lastInsertRowid))).get();
    warehouseState = "created";
    if (warehouse) opsAudit(null, warehouse.id, "warehouse.bootstrap", "ops_warehouse", String(warehouse.id), "LKO-WH1");
  }
  if (!warehouse) return { ok: false, error: "city" };

  const existingManager = db.select().from(opsStaff).where(eq(opsStaff.code, "MGR-ARPIT")).get();
  if (existingManager) {
    const linked = db
      .select()
      .from(opsStaffWarehouses)
      .all()
      .some((row) => row.staffId === existingManager.id && row.warehouseId === warehouse.id);
    if (!linked) {
      db.insert(opsStaffWarehouses).values({ staffId: existingManager.id, warehouseId: warehouse.id }).run();
      opsAudit(existingManager.id, warehouse.id, "staff.warehouse", "ops_staff", String(existingManager.id), "LKO-WH1");
    }
    return { ok: true, warehouse: warehouseState, manager: "exists" };
  }

  const inserted = db
    .insert(opsStaff)
    .values({
      code: "MGR-ARPIT",
      name: "Arpit Agarwal",
      role: "manager",
      pinHash: hashPassword(pin.pin),
      active: true,
      failedAttempts: 0,
      createdAt: nowIso(),
    })
    .run();
  const staffId = Number(inserted.lastInsertRowid);
  db.insert(opsStaffWarehouses).values({ staffId, warehouseId: warehouse.id }).run();
  opsAudit(staffId, warehouse.id, "staff.bootstrap", "ops_staff", String(staffId), "MGR-ARPIT");
  return { ok: true, warehouse: warehouseState, manager: "created" };
}

function isDirectRun(): boolean {
  const entry = process.argv[1] || "";
  return entry.endsWith("ops-bootstrap.ts") || entry.endsWith("ops-bootstrap.js");
}

if (isDirectRun()) {
  const result = bootstrapOps();
  if (!result.ok) {
    if (result.error === "pin_missing") console.error("OPS_BOOTSTRAP_PIN is not set.");
    else if (result.error === "pin_format") console.error("OPS_BOOTSTRAP_PIN must be 4 to 6 digits.");
    else console.error("Lucknow city is missing, so the warehouse was not created.");
    process.exit(1);
  }
  console.info(`Warehouse LKO-WH1 ${result.warehouse}.`);
  console.info(`Manager MGR-ARPIT ${result.manager}.`);
}

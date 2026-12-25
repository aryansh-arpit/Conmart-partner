import { eq } from "drizzle-orm";
import { hashPassword, verifyPassword } from "../passwords";
import { getDb, nowIso } from "../db";
import { cities, opsLocations, opsStaff, opsStaffWarehouses, opsWarehouses, stores } from "../db/schema";
import { opsAudit } from "./audit";
import { isOpsRole, opsCan, type OpsRole } from "./roles";
import { getSqlite } from "../db";

function getSqliteHold(locationId: number): { stock: boolean; picks: boolean } {
  const sqlite = getSqlite();
  const stock = sqlite.prepare(`SELECT COALESCE(SUM(on_hand), 0) as qty FROM ops_stock WHERE location_id = ?`).get(locationId) as { qty: number };
  const picks = sqlite
    .prepare(
      `SELECT COUNT(*) as n FROM ops_pick_lines pl JOIN ops_fulfilments f ON f.id = pl.fulfilment_id
       WHERE pl.location_id = ? AND pl.status IN ('open', 'picked', 'short') AND f.status IN ('picking', 'picked', 'packed', 'on_hold')`,
    )
    .get(locationId) as { n: number };
  return { stock: stock.qty > 0, picks: picks.n > 0 };
}

export type AdminActor = { staffId: number; role: OpsRole; warehouseId: number };

type Fail = { ok: false; error: string };
type Ok<T extends object> = { ok: true } & T;

const CODE_RE = /^[A-Z0-9-]{2,16}$/;
const PIN_RE = /^\d{4,6}$/;

const ROLE_PREFIX: Record<OpsRole, string> = {
  receiver: "RCV",
  picker: "PCK",
  packer: "PKR",
  dispatcher: "DSP",
  supervisor: "SUP",
  manager: "MGR",
};

function managerOnly(actor: AdminActor): string | null {
  if (!opsCan(actor.role, "admin")) return "not_allowed";
  return null;
}

function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return null;
  return name;
}

function cleanCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  if (!CODE_RE.test(code)) return null;
  return code;
}

function pinsMatch(pin: string, confirm: string): string | null {
  const left = pin.trim();
  const right = confirm.trim();
  if (!PIN_RE.test(left) || !PIN_RE.test(right)) return "pin_format";
  if (left !== right) return "pin_mismatch";
  return null;
}

function activeManagers(exceptId = 0): number {
  return getDb()
    .select()
    .from(opsStaff)
    .all()
    .filter((row) => row.active && row.role === "manager" && row.id !== exceptId).length;
}

function nextCode(role: OpsRole): string {
  const db = getDb();
  for (let n = 1; n < 1000; n += 1) {
    const code = `${ROLE_PREFIX[role]}-${String(n).padStart(2, "0")}`;
    const taken = db.select().from(opsStaff).where(eq(opsStaff.code, code)).get();
    if (!taken) return code;
  }
  return `${ROLE_PREFIX[role]}-${Date.now().toString().slice(-6)}`;
}

function warehouseIdsExist(ids: number[]): boolean {
  if (!ids.length) return false;
  const db = getDb();
  return ids.every((id) => {
    const row = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, id)).get();
    return Boolean(row && row.active);
  });
}

function replaceWarehouses(staffId: number, warehouseIds: number[]): void {
  const db = getDb();
  db.delete(opsStaffWarehouses).where(eq(opsStaffWarehouses.staffId, staffId)).run();
  for (const warehouseId of warehouseIds) {
    db.insert(opsStaffWarehouses).values({ staffId, warehouseId }).run();
  }
}

export type AdminStaffRow = {
  id: number;
  code: string;
  name: string;
  role: OpsRole;
  active: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  locked: boolean;
  warehouseIds: number[];
  warehouseCodes: string[];
};

function mapStaff(now = Date.now()): AdminStaffRow[] {
  const db = getDb();
  const people = db.select().from(opsStaff).all();
  const links = db.select().from(opsStaffWarehouses).all();
  const warehouses = db.select().from(opsWarehouses).all();
  return people.flatMap((person) => {
    if (!isOpsRole(person.role)) return [];
    const warehouseIds = links.filter((link) => link.staffId === person.id).map((link) => link.warehouseId);
    const locked = Boolean(person.lockedUntil && Date.parse(person.lockedUntil) > now);
    return [
      {
        id: person.id,
        code: person.code,
        name: person.name,
        role: person.role,
        active: person.active,
        failedAttempts: person.failedAttempts,
        lockedUntil: person.lockedUntil,
        locked,
        warehouseIds,
        warehouseCodes: warehouses.filter((row) => warehouseIds.includes(row.id)).map((row) => row.code),
      },
    ];
  });
}

export function listAdminStaff(now = Date.now()): AdminStaffRow[] {
  return mapStaff(now).sort((a, b) => a.name.localeCompare(b.name));
}

export function getAdminStaff(id: number, now = Date.now()): AdminStaffRow | null {
  return mapStaff(now).find((row) => row.id === id) || null;
}

export function createStaff(
  actor: AdminActor,
  input: { name: string; code: string; role: string; warehouseIds: number[]; pin: string; confirm: string },
): Ok<{ id: number; code: string }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const name = cleanName(input.name);
  if (!name) return { ok: false, error: "name" };
  if (!isOpsRole(input.role)) return { ok: false, error: "not_allowed" };
  const pinError = pinsMatch(input.pin, input.confirm);
  if (pinError) return { ok: false, error: pinError };
  if (!warehouseIdsExist(input.warehouseIds)) return { ok: false, error: "warehouse" };
  const db = getDb();
  const code = input.code.trim() ? cleanCode(input.code) : nextCode(input.role);
  if (!code) return { ok: false, error: "code" };
  if (db.select().from(opsStaff).where(eq(opsStaff.code, code)).get()) return { ok: false, error: "code_taken" };
  const inserted = db
    .insert(opsStaff)
    .values({
      code,
      name,
      role: input.role,
      pinHash: hashPassword(input.pin.trim()),
      active: true,
      failedAttempts: 0,
      createdAt: nowIso(),
    })
    .run();
  const id = Number(inserted.lastInsertRowid);
  replaceWarehouses(id, input.warehouseIds);
  opsAudit(actor.staffId, actor.warehouseId, "staff.create", "ops_staff", String(id), `${code} ${input.role}`);
  return { ok: true, id, code };
}

export function updateStaffRole(actor: AdminActor, input: { staffId: number; role: string }): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  if (!isOpsRole(input.role)) return { ok: false, error: "not_allowed" };
  const db = getDb();
  const row = db.select().from(opsStaff).where(eq(opsStaff.id, input.staffId)).get();
  if (!row || !isOpsRole(row.role)) return { ok: false, error: "missing" };
  if (row.role === "manager" && row.active && input.role !== "manager" && activeManagers(row.id) === 0) {
    return { ok: false, error: "last_manager" };
  }
  db.update(opsStaff).set({ role: input.role }).where(eq(opsStaff.id, row.id)).run();
  opsAudit(actor.staffId, actor.warehouseId, "staff.role", "ops_staff", String(row.id), `${row.role} -> ${input.role}`);
  return { ok: true };
}

export function updateStaffWarehouses(actor: AdminActor, input: { staffId: number; warehouseIds: number[] }): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  if (!warehouseIdsExist(input.warehouseIds)) return { ok: false, error: "warehouse" };
  const db = getDb();
  const row = db.select().from(opsStaff).where(eq(opsStaff.id, input.staffId)).get();
  if (!row) return { ok: false, error: "missing" };
  replaceWarehouses(row.id, input.warehouseIds);
  const codes = input.warehouseIds
    .map((id) => db.select().from(opsWarehouses).where(eq(opsWarehouses.id, id)).get()?.code || String(id))
    .join(",");
  opsAudit(actor.staffId, actor.warehouseId, "staff.warehouse", "ops_staff", String(row.id), codes);
  return { ok: true };
}

export function setStaffActive(actor: AdminActor, input: { staffId: number; active: boolean }): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  if (!input.active && input.staffId === actor.staffId) return { ok: false, error: "self" };
  const db = getDb();
  const row = db.select().from(opsStaff).where(eq(opsStaff.id, input.staffId)).get();
  if (!row || !isOpsRole(row.role)) return { ok: false, error: "missing" };
  if (!input.active && row.role === "manager" && row.active && activeManagers(row.id) === 0) {
    return { ok: false, error: "last_manager" };
  }
  db.update(opsStaff).set({ active: input.active }).where(eq(opsStaff.id, row.id)).run();
  opsAudit(actor.staffId, actor.warehouseId, input.active ? "staff.activate" : "staff.deactivate", "ops_staff", String(row.id), row.code);
  return { ok: true };
}

export function unlockStaff(actor: AdminActor, staffId: number): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const row = db.select().from(opsStaff).where(eq(opsStaff.id, staffId)).get();
  if (!row) return { ok: false, error: "missing" };
  db.update(opsStaff).set({ failedAttempts: 0, lockedUntil: null }).where(eq(opsStaff.id, row.id)).run();
  opsAudit(actor.staffId, actor.warehouseId, "staff.unlock", "ops_staff", String(row.id), row.code);
  return { ok: true };
}

export function resetStaffPin(actor: AdminActor, input: { staffId: number; pin: string; confirm: string }): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const pinError = pinsMatch(input.pin, input.confirm);
  if (pinError) return { ok: false, error: pinError };
  const db = getDb();
  const row = db.select().from(opsStaff).where(eq(opsStaff.id, input.staffId)).get();
  if (!row) return { ok: false, error: "missing" };
  db.update(opsStaff)
    .set({ pinHash: hashPassword(input.pin.trim()), failedAttempts: 0, lockedUntil: null })
    .where(eq(opsStaff.id, row.id))
    .run();
  opsAudit(actor.staffId, actor.warehouseId, "staff.pin_reset", "ops_staff", String(row.id), "reset");
  return { ok: true };
}

export function staffPinMatches(staffId: number, pin: string): boolean {
  const row = getDb().select().from(opsStaff).where(eq(opsStaff.id, staffId)).get();
  if (!row) return false;
  return verifyPassword(pin, row.pinHash);
}

export type AdminWarehouse = {
  id: number;
  cityId: number;
  cityName: string;
  code: string;
  name: string;
  address: string;
  active: boolean;
  storeId: number | null;
};

export function listAdminWarehouses(): AdminWarehouse[] {
  const db = getDb();
  return db
    .select()
    .from(opsWarehouses)
    .all()
    .map((row) => ({
      id: row.id,
      cityId: row.cityId,
      cityName: db.select().from(cities).where(eq(cities.id, row.cityId)).get()?.name || "",
      code: row.code,
      name: row.name,
      address: row.address,
      active: row.active,
      storeId: row.storeId ?? null,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function listCities(): { id: number; name: string; slug: string }[] {
  return getDb()
    .select({ id: cities.id, name: cities.name, slug: cities.slug })
    .from(cities)
    .all()
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function createWarehouse(actor: AdminActor, input: { cityId: number; code: string; name: string }): Ok<{ id: number }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const name = cleanName(input.name);
  const code = cleanCode(input.code);
  if (!name) return { ok: false, error: "name" };
  if (!code) return { ok: false, error: "code" };
  const db = getDb();
  const city = db.select().from(cities).where(eq(cities.id, input.cityId)).get();
  if (!city) return { ok: false, error: "city" };
  if (db.select().from(opsWarehouses).where(eq(opsWarehouses.code, code)).get()) return { ok: false, error: "code_taken" };
  const inserted = db
    .insert(opsWarehouses)
    .values({ cityId: city.id, code, name, address: city.name, active: true })
    .run();
  const id = Number(inserted.lastInsertRowid);
  opsAudit(actor.staffId, id, "warehouse.create", "ops_warehouse", String(id), `${code} ${city.slug}`);
  return { ok: true, id };
}

export function updateWarehouse(
  actor: AdminActor,
  input: { warehouseId: number; cityId: number; code: string; name: string; active: boolean },
): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const name = cleanName(input.name);
  const code = cleanCode(input.code);
  if (!name) return { ok: false, error: "name" };
  if (!code) return { ok: false, error: "code" };
  const db = getDb();
  const row = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, input.warehouseId)).get();
  if (!row) return { ok: false, error: "missing" };
  const city = db.select().from(cities).where(eq(cities.id, input.cityId)).get();
  if (!city) return { ok: false, error: "city" };
  const taken = db.select().from(opsWarehouses).where(eq(opsWarehouses.code, code)).get();
  if (taken && taken.id !== row.id) return { ok: false, error: "code_taken" };
  if (row.storeId) {
    const linked = db.select().from(stores).where(eq(stores.id, row.storeId)).get();
    if (!linked || linked.cityId !== city.id) return { ok: false, error: "city" };
  }
  db.update(opsWarehouses)
    .set({ cityId: city.id, code, name, active: input.active })
    .where(eq(opsWarehouses.id, row.id))
    .run();
  opsAudit(actor.staffId, row.id, "warehouse.update", "ops_warehouse", String(row.id), `${code} ${city.slug}`);
  return { ok: true };
}

export type AdminLocation = {
  id: number;
  warehouseId: number;
  parentId: number | null;
  kind: string;
  code: string;
  name: string;
  sortKey: number;
  active: boolean;
};

export function listAdminLocations(warehouseId: number): AdminLocation[] {
  return getDb()
    .select()
    .from(opsLocations)
    .where(eq(opsLocations.warehouseId, warehouseId))
    .all()
    .map((row) => ({
      id: row.id,
      warehouseId: row.warehouseId,
      parentId: row.parentId,
      kind: row.kind,
      code: row.code,
      name: row.name,
      sortKey: row.sortKey,
      active: row.active,
    }))
    .sort((a, b) => a.sortKey - b.sortKey || a.code.localeCompare(b.code));
}

export function createLocation(
  actor: AdminActor,
  input: { warehouseId: number; kind: string; parentId: number | null; code: string; name: string; sortKey: number },
): Ok<{ id: number }> | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const name = cleanName(input.name);
  const code = cleanCode(input.code);
  if (!name) return { ok: false, error: "name" };
  if (!code) return { ok: false, error: "code" };
  if (!Number.isInteger(input.sortKey) || input.sortKey < 0 || input.sortKey > 100000) return { ok: false, error: "qty" };
  const db = getDb();
  const warehouse = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, input.warehouseId)).get();
  if (!warehouse) return { ok: false, error: "missing" };
  if (input.kind === "rack") {
    if (input.parentId) return { ok: false, error: "location" };
  } else if (input.kind === "bin") {
    const parent = input.parentId ? db.select().from(opsLocations).where(eq(opsLocations.id, input.parentId)).get() : undefined;
    if (!parent || parent.kind !== "rack" || parent.warehouseId !== warehouse.id) return { ok: false, error: "location" };
  } else {
    return { ok: false, error: "location" };
  }
  const taken = db
    .select()
    .from(opsLocations)
    .all()
    .find((row) => row.warehouseId === warehouse.id && row.code === code);
  if (taken) return { ok: false, error: "code_taken" };
  const inserted = db
    .insert(opsLocations)
    .values({
      warehouseId: warehouse.id,
      parentId: input.kind === "rack" ? null : input.parentId,
      kind: input.kind,
      code,
      name,
      sortKey: input.sortKey,
      active: true,
    })
    .run();
  const id = Number(inserted.lastInsertRowid);
  opsAudit(actor.staffId, warehouse.id, "location.create", "ops_location", String(id), `${input.kind} ${code} sort ${input.sortKey}`);
  return { ok: true, id };
}

export function updateLocation(
  actor: AdminActor,
  input: { locationId: number; code: string; name: string; sortKey: number; active: boolean },
): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const name = cleanName(input.name);
  const code = cleanCode(input.code);
  if (!name) return { ok: false, error: "name" };
  if (!code) return { ok: false, error: "code" };
  if (!Number.isInteger(input.sortKey) || input.sortKey < 0 || input.sortKey > 100000) return { ok: false, error: "qty" };
  const db = getDb();
  const row = db.select().from(opsLocations).where(eq(opsLocations.id, input.locationId)).get();
  if (!row) return { ok: false, error: "missing" };
  const taken = db
    .select()
    .from(opsLocations)
    .all()
    .find((item) => item.warehouseId === row.warehouseId && item.code === code && item.id !== row.id);
  if (taken) return { ok: false, error: "code_taken" };
  if (!input.active || code !== row.code) {
    const held = getSqliteHold(row.id);
    if (held.stock) return { ok: false, error: "BIN_HOLDS_STOCK" };
    if (held.picks) return { ok: false, error: "BIN_OPEN_PICKS" };
  }
  db.update(opsLocations)
    .set({ code, name, sortKey: input.sortKey, active: input.active })
    .where(eq(opsLocations.id, row.id))
    .run();
  opsAudit(actor.staffId, row.warehouseId, "location.update", "ops_location", String(row.id), `${code} sort ${input.sortKey}`);
  return { ok: true };
}

export function listStoresForCity(cityId: number): { id: number; name: string; enabled: boolean }[] {
  return getDb()
    .select({ id: stores.id, name: stores.name, enabled: stores.enabled })
    .from(stores)
    .where(eq(stores.cityId, cityId))
    .all()
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Link a warehouse to the storefront store whose inventory it owns.
 * The store must be in the warehouse's city, and only one warehouse can own a store.
 * Linking does not change any inventory quantities.
 */
export function updateWarehouseFulfilment(
  actor: AdminActor,
  input: { warehouseId: number; storeId: number | null },
): { ok: true } | Fail {
  const denied = managerOnly(actor);
  if (denied) return { ok: false, error: denied };
  const db = getDb();
  const row = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, input.warehouseId)).get();
  if (!row) return { ok: false, error: "missing" };
  let storeId: number | null = null;
  if (input.storeId) {
    const store = db.select().from(stores).where(eq(stores.id, input.storeId)).get();
    if (!store || store.cityId !== row.cityId) return { ok: false, error: "city" };
    const taken = db.select().from(opsWarehouses).where(eq(opsWarehouses.storeId, store.id)).get();
    if (taken && taken.id !== row.id) return { ok: false, error: "store_taken" };
    storeId = store.id;
  }
  if (storeId !== row.storeId) {
    const sqlite = getSqlite();
    const stock = sqlite
      .prepare(`SELECT COALESCE(SUM(s.on_hand), 0) as qty FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id WHERE l.warehouse_id = ?`)
      .get(row.id) as { qty: number };
    const picks = sqlite
      .prepare(`SELECT COUNT(*) as n FROM ops_fulfilments WHERE warehouse_id = ? AND status IN ('picking', 'picked', 'packed', 'on_hold')`)
      .get(row.id) as { n: number };
    if (stock.qty > 0) return { ok: false, error: "BIN_HOLDS_STOCK" };
    if (picks.n > 0) return { ok: false, error: "BIN_OPEN_PICKS" };
  }
  db.update(opsWarehouses).set({ storeId }).where(eq(opsWarehouses.id, row.id)).run();
  opsAudit(actor.staffId, row.id, "warehouse.fulfilment", "ops_warehouse", String(row.id), `store ${storeId ?? "-"}`);
  return { ok: true };
}

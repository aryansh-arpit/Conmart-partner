import { eq } from "drizzle-orm";
import { hashPassword, verifyPassword } from "../passwords";
import { getDb } from "../db";
import { opsStaff, opsStaffWarehouses } from "../db/schema";
import { opsAudit } from "./audit";
import { PIN_LOCK_MS, PIN_MAX_ATTEMPTS } from "./constants";
import { isOpsRole, type OpsRole } from "./roles";

export type PinLoginResult =
  | { ok: true; staffId: number; name: string; code: string; role: OpsRole; warehouseIds: number[] }
  | { ok: false; error: "bad_pin" | "inactive" | "locked" | "no_warehouse"; lockedUntil?: string };

let dummyHash: string | null = null;

function dummyPinHash(): string {
  if (!dummyHash) dummyHash = hashPassword("locked-check");
  return dummyHash;
}

export function attemptPinLogin(input: { code: string; pin: string; now?: number }): PinLoginResult {
  const now = input.now ?? Date.now();
  const code = input.code.trim().toUpperCase();
  const pin = input.pin.trim();
  if (!/^[A-Z0-9-]{2,16}$/.test(code) || !/^\d{4,6}$/.test(pin)) {
    return { ok: false, error: "bad_pin" };
  }
  const db = getDb();
  const row = db.select().from(opsStaff).where(eq(opsStaff.code, code)).get();
  if (!row || !isOpsRole(row.role)) {
    verifyPassword(pin, dummyPinHash());
    return { ok: false, error: "bad_pin" };
  }
  if (!row.active) return { ok: false, error: "inactive" };
  if (row.lockedUntil && Date.parse(row.lockedUntil) > now) {
    return { ok: false, error: "locked", lockedUntil: row.lockedUntil };
  }
  if (!verifyPassword(pin, row.pinHash)) {
    const attempts = row.failedAttempts + 1;
    const lock = attempts >= PIN_MAX_ATTEMPTS;
    const lockedUntil = lock ? new Date(now + PIN_LOCK_MS).toISOString() : null;
    db.update(opsStaff)
      .set({ failedAttempts: lock ? 0 : attempts, lockedUntil })
      .where(eq(opsStaff.id, row.id))
      .run();
    opsAudit(row.id, null, "pin.fail", "ops_staff", String(row.id), lock ? "locked" : "rejected");
    return lock ? { ok: false, error: "locked", lockedUntil: lockedUntil || undefined } : { ok: false, error: "bad_pin" };
  }
  db.update(opsStaff).set({ failedAttempts: 0, lockedUntil: null }).where(eq(opsStaff.id, row.id)).run();
  const warehouseIds = db
    .select()
    .from(opsStaffWarehouses)
    .where(eq(opsStaffWarehouses.staffId, row.id))
    .all()
    .map((link) => link.warehouseId)
    .sort((a, b) => a - b);
  if (!warehouseIds.length) return { ok: false, error: "no_warehouse" };
  opsAudit(row.id, warehouseIds[0] ?? null, "pin.ok", "ops_staff", String(row.id), row.role);
  return { ok: true, staffId: row.id, name: row.name, code: row.code, role: row.role, warehouseIds };
}

export function listLoginStaff(): { code: string; name: string; role: OpsRole }[] {
  return getDb()
    .select({ code: opsStaff.code, name: opsStaff.name, role: opsStaff.role })
    .from(opsStaff)
    .where(eq(opsStaff.active, true))
    .all()
    .flatMap((row) => (isOpsRole(row.role) ? [{ code: row.code, name: row.name, role: row.role }] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
}

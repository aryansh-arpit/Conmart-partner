import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "../db";
import { opsSessions, opsStaff, opsStaffWarehouses, opsWarehouses } from "../db/schema";
import { randomId } from "../passwords";
import { readSigned, signValue } from "../security";
import { opsAudit } from "./audit";
import { OPS_COOKIE, OPS_IDLE_MS, OPS_PREAUTH_COOKIE, OPS_PREAUTH_MS, OPS_SESSION_MS } from "./constants";
import { accessDecision, isOpsRole, type OpsPerm, type OpsRole } from "./roles";

export type OpsPrincipal = {
  sessionId: string;
  staffId: number;
  name: string;
  code: string;
  role: OpsRole;
  warehouseId: number;
  warehouseName: string;
  warehouseCode: string;
  warehouseIds: number[];
};

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.ENV === "production",
    path: "/",
    maxAge,
  };
}

export function issueOpsSession(staffId: number, warehouseId: number, now = Date.now()): string {
  const db = getDb();
  const staff = db.select().from(opsStaff).where(eq(opsStaff.id, staffId)).get();
  if (!staff || !staff.active || !isOpsRole(staff.role)) throw new Error("staff");
  const link = db
    .select()
    .from(opsStaffWarehouses)
    .where(eq(opsStaffWarehouses.staffId, staffId))
    .all()
    .some((row) => row.warehouseId === warehouseId);
  const warehouse = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, warehouseId)).get();
  if (!link || !warehouse || !warehouse.active) throw new Error("warehouse");
  const token = randomId(32);
  const stamp = new Date(now).toISOString();
  db.insert(opsSessions)
    .values({
      id: token,
      staffId,
      warehouseId,
      expiresAt: new Date(now + OPS_SESSION_MS).toISOString(),
      lastSeenAt: stamp,
    })
    .run();
  return token;
}

export function revokeOpsSession(token: string): void {
  if (!token) return;
  getDb().delete(opsSessions).where(eq(opsSessions.id, token)).run();
}

function readOpsPrincipal(token: string, now: number, touch: boolean): OpsPrincipal | null {
  if (!token) return null;
  const db = getDb();
  const session = db.select().from(opsSessions).where(eq(opsSessions.id, token)).get();
  if (!session) return null;
  const seen = Date.parse(session.lastSeenAt);
  const exp = Date.parse(session.expiresAt);
  if (exp <= now || now - seen > OPS_IDLE_MS) {
    db.delete(opsSessions).where(eq(opsSessions.id, token)).run();
    return null;
  }
  const staff = db.select().from(opsStaff).where(eq(opsStaff.id, session.staffId)).get();
  if (!staff || !staff.active || !isOpsRole(staff.role)) {
    db.delete(opsSessions).where(eq(opsSessions.id, token)).run();
    return null;
  }
  const warehouseIds = db
    .select()
    .from(opsStaffWarehouses)
    .where(eq(opsStaffWarehouses.staffId, staff.id))
    .all()
    .map((row) => row.warehouseId);
  if (!warehouseIds.includes(session.warehouseId)) {
    db.delete(opsSessions).where(eq(opsSessions.id, token)).run();
    return null;
  }
  const warehouse = db.select().from(opsWarehouses).where(eq(opsWarehouses.id, session.warehouseId)).get();
  if (!warehouse || !warehouse.active) {
    db.delete(opsSessions).where(eq(opsSessions.id, token)).run();
    return null;
  }
  if (touch) db.update(opsSessions).set({ lastSeenAt: new Date(now).toISOString() }).where(eq(opsSessions.id, token)).run();
  return {
    sessionId: session.id,
    staffId: staff.id,
    name: staff.name,
    code: staff.code,
    role: staff.role,
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    warehouseCode: warehouse.code,
    warehouseIds,
  };
}

export function loadOpsSession(token: string, now = Date.now()): OpsPrincipal | null {
  return readOpsPrincipal(token, now, true);
}

/** Same checks as loadOpsSession, but polling must not extend the idle logout clock. */
export function peekOpsSession(token: string, now = Date.now()): OpsPrincipal | null {
  return readOpsPrincipal(token, now, false);
}

export async function setOpsCookie(token: string): Promise<void> {
  const jar = await cookies();
  jar.set(OPS_COOKIE, token, cookieOptions(Math.floor(OPS_SESSION_MS / 1000)));
}

export async function clearOpsCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(OPS_COOKIE);
}

export async function currentOps(): Promise<OpsPrincipal | null> {
  const jar = await cookies();
  const token = jar.get(OPS_COOKIE)?.value || "";
  return loadOpsSession(token);
}

export async function peekOps(): Promise<OpsPrincipal | null> {
  const jar = await cookies();
  const token = jar.get(OPS_COOKIE)?.value || "";
  return peekOpsSession(token);
}

export async function requireOps(perm?: OpsPerm): Promise<OpsPrincipal> {
  const user = await currentOps();
  if (!user) redirect("/ops/login");
  const denied = accessDecision({
    role: user.role,
    perm,
    warehouseId: user.warehouseId,
    assignedWarehouseIds: user.warehouseIds,
  });
  if (denied) redirect(`/ops?error=${denied}`);
  return user;
}

export async function setOpsPreauth(staffId: number, warehouseIds: number[]): Promise<void> {
  const exp = Date.now() + OPS_PREAUTH_MS;
  const jar = await cookies();
  jar.set(OPS_PREAUTH_COOKIE, signValue(`${staffId}:${exp}:${warehouseIds.join(",")}`), cookieOptions(Math.floor(OPS_PREAUTH_MS / 1000)));
}

export async function readOpsPreauth(): Promise<{ staffId: number; warehouseIds: number[] } | null> {
  const jar = await cookies();
  const token = jar.get(OPS_PREAUTH_COOKIE)?.value;
  if (!token) return null;
  const value = readSigned(token);
  if (!value) return null;
  const [id, exp, list] = value.split(":");
  if (!id || !exp || Number(exp) < Date.now()) return null;
  const warehouseIds = (list || "")
    .split(",")
    .map((part) => Number(part))
    .filter((part) => Number.isInteger(part) && part > 0);
  if (!warehouseIds.length) return null;
  return { staffId: Number(id), warehouseIds };
}

export async function clearOpsPreauth(): Promise<void> {
  const jar = await cookies();
  jar.delete(OPS_PREAUTH_COOKIE);
}

export function auditSession(staffId: number, warehouseId: number, action: string): void {
  opsAudit(staffId, warehouseId, action, "ops_session", String(staffId), "");
}

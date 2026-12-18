import { eq } from "drizzle-orm";
import { safeEqual } from "./auth";
import { getDb, getSqlite, nowIso } from "./db";
import { staff, staffSessions } from "./db/schema";
import { hashPassword, passwordNeedsUpgrade, randomId, verifyPassword } from "./passwords";
import { AREA_PERMS, isRole, type Role } from "./permissions";
import { staffCan } from "./phase23-read";
import { normalizePhone } from "./phone";
import { clientIp, rateLimit, readSigned, signValue } from "./security";
import { decryptSecret, verifyTotp } from "./totp";

const KNOWN_PERMS = [...new Set(Object.values(AREA_PERMS).flat())];

export type AdminPrincipal = {
  id: number;
  name: string;
  email: string;
  role: Role;
  storeId: number | null;
  phone: string;
  permissions: string[];
  token: string;
};

export type AdminPublic = {
  id: number;
  name: string;
  email: string;
  role: Role;
  permissions: string[];
};

type StaffRow = {
  id: number;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: string;
  storeId: number | null;
  active: boolean;
  totpSecret: string | null;
  totpEnabled: boolean;
};

function permissionsFor(row: { id: number; role: Role }): string[] {
  if (row.role === "owner") return ["*", ...KNOWN_PERMS];
  return KNOWN_PERMS.filter((perm) => staffCan(row, perm));
}

function publicAdmin(row: { id: number; name: string; email: string; role: Role }): AdminPublic {
  return { id: row.id, name: row.name, email: row.email, role: row.role, permissions: permissionsFor(row) };
}

function envOwnerPassword(password: string): boolean {
  const candidates = [process.env.STOREFRONT_ADMIN_PASSWORD, process.env.ADMIN_PASSWORD].map((value) => (value || "").trim()).filter(Boolean);
  return candidates.some((candidate) => safeEqual(password, candidate));
}

function loadStaff(identifier: string): StaffRow | undefined {
  const trimmed = identifier.trim();
  if (!trimmed) return undefined;
  const phone = normalizePhone(trimmed);
  const rows = getSqlite()
    .prepare(
      `SELECT id, name, email, phone, password_hash as passwordHash, role, store_id as storeId, active,
              totp_secret as totpSecret, totp_enabled as totpEnabled
       FROM staff
       WHERE lower(email) = lower(?) OR phone = ? OR phone = ? OR lower(name) = lower(?)
       LIMIT 8`,
    )
    .all(trimmed, trimmed, phone || trimmed, trimmed) as StaffRow[];
  if (!rows.length) return undefined;
  const email = rows.find((row) => row.email.toLowerCase() === trimmed.toLowerCase());
  return email || rows[0];
}

export function issueAdminToken(staffId: number): string {
  const token = signValue(randomId());
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  getDb().insert(staffSessions).values({ id: token, staffId, expiresAt }).run();
  return token;
}

export function revokeAdminToken(token: string): void {
  if (!token) return;
  getDb().delete(staffSessions).where(eq(staffSessions.id, token)).run();
}

export function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)/i);
  return match ? match[1] : "";
}

export function adminFromBearer(request: Request): AdminPrincipal | null {
  const token = bearerToken(request);
  if (!token || !readSigned(token)) return null;
  const session = getDb().select().from(staffSessions).where(eq(staffSessions.id, token)).get();
  if (!session || session.expiresAt < nowIso()) {
    if (session) revokeAdminToken(token);
    return null;
  }
  const row = getDb().select().from(staff).where(eq(staff.id, session.staffId)).get();
  if (!row || !row.active || !isRole(row.role)) return null;
  const admin = publicAdmin({ id: row.id, name: row.name, email: row.email, role: row.role });
  return { ...admin, storeId: row.storeId, phone: row.phone, token };
}

export async function loginAdmin(body: Record<string, unknown>): Promise<{ ok: true; token: string; admin: AdminPublic } | { ok: false; code: string; error: string; status: number }> {
  const identifier = String(body.identifier || body.email || body.username || "").trim();
  const password = String(body.password || "");
  if (!identifier || !password) return { ok: false, code: "invalid", error: "Identifier and password are required.", status: 400 };
  const ip = await clientIp();
  if (!rateLimit(`admin-login:${ip}:${identifier.toLowerCase()}`, 8, 15 * 60 * 1000)) {
    return { ok: false, code: "rate", error: "Too many attempts. Wait 15 minutes and try again.", status: 429 };
  }
  const row = loadStaff(identifier);
  const ownerEnv = Boolean(row && row.role === "owner" && row.active && envOwnerPassword(password));
  const passwordOk = Boolean(row && row.active && (verifyPassword(password, row.passwordHash) || ownerEnv));
  if (!row || !passwordOk || !isRole(row.role)) {
    const { audit } = await import("./notify");
    audit(null, "login.fail", "staff", identifier.slice(0, 120), "admin-api");
    return { ok: false, code: "unauthorized", error: "Those details did not match an active staff account.", status: 401 };
  }
  if (!ownerEnv && passwordNeedsUpgrade(row.passwordHash)) {
    getDb().update(staff).set({ passwordHash: hashPassword(password) }).where(eq(staff.id, row.id)).run();
  }
  if (row.totpEnabled) {
    const code = String(body.otp || body.code || "");
    if (!code) return { ok: false, code: "totp_required", error: "Two-factor code is required.", status: 403 };
    if (!row.totpSecret || !verifyTotp(decryptSecret(row.totpSecret), code)) {
      return { ok: false, code: "unauthorized", error: "That two-factor code did not match.", status: 401 };
    }
  }
  const token = issueAdminToken(row.id);
  const admin = publicAdmin({ id: row.id, name: row.name, email: row.email, role: row.role });
  const { audit } = await import("./notify");
  audit(row.id, "login.ok", "staff", String(row.id), "admin-api");
  return { ok: true, token, admin };
}

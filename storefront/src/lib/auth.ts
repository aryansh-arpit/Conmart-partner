import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, nowIso } from "./db";
import { customerSessions, customers, otpChallenges, staff, staffSessions } from "./db/schema";
import { staffCan } from "./phase23-read";
import { isRole, type Role } from "./permissions";
import { randomId } from "./passwords";
import { readSigned, signValue } from "./security";

const STAFF_COOKIE = "cm_staff";
const CUSTOMER_COOKIE = "cm_customer";
const CART_COOKIE = "cm_cart";
const PIN_COOKIE = "cm_pin";
const LANG_COOKIE = "cm_lang";
const PREAUTH_COOKIE = "cm_preauth";

export function otpDevMode(): boolean {
  if (process.env.OTP_DEV_MODE === "true") return true;
  if (process.env.OTP_DEV_MODE === "false") return false;
  return (process.env.ENV || "development") !== "production";
}

export function googleEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function razorpayEnabled(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

function secret(): string {
  return process.env.SECRET_KEY || "dev-secret-change-me";
}

export function hashOtp(code: string): string {
  return createHash("sha256").update(`${secret()}:${code}`).digest("hex");
}

export function newOtpCode(): string {
  return String(randomInt(100000, 1000000));
}

/** Session cookies are Secure only when ENV=production. Independent of OTP_DEV_MODE. */
export function sessionCookiesSecure(): boolean {
  return process.env.ENV === "production";
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: sessionCookiesSecure(),
    path: "/",
    maxAge,
  };
}

export async function cookieJar() {
  return cookies();
}

export async function readLang(): Promise<"en" | "hi"> {
  const jar = await cookies();
  return jar.get(LANG_COOKIE)?.value === "hi" ? "hi" : "en";
}

export async function readCheckoutLang(): Promise<"en" | "hi" | "hinglish"> {
  const jar = await cookies();
  const value = jar.get(LANG_COOKIE)?.value;
  if (value === "hi" || value === "hinglish") return value;
  return "en";
}

export async function readPin(): Promise<string> {
  const jar = await cookies();
  return jar.get(PIN_COOKIE)?.value || "";
}

export async function setPin(code: string) {
  const jar = await cookies();
  jar.set(PIN_COOKIE, code, cookieOptions(60 * 60 * 24 * 180));
}

export async function setLang(lang: "en" | "hi") {
  const jar = await cookies();
  jar.set(LANG_COOKIE, lang, cookieOptions(60 * 60 * 24 * 365));
}

export async function cartId(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CART_COOKIE)?.value || null;
}

export async function ensureCartId(): Promise<string> {
  const existing = await cartId();
  if (existing) return existing;
  const id = randomId(16);
  const jar = await cookies();
  jar.set(CART_COOKIE, id, cookieOptions(60 * 60 * 24 * 30));
  return id;
}

export type StaffSession = {
  id: number;
  name: string;
  email: string;
  role: Role;
  storeId: number | null;
  phone: string;
};

export async function currentStaff(): Promise<StaffSession | null> {
  const jar = await cookies();
  const token = jar.get(STAFF_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const session = db.select().from(staffSessions).where(eq(staffSessions.id, token)).get();
  if (!session || session.expiresAt < nowIso()) return null;
  const row = db.select().from(staff).where(eq(staff.id, session.staffId)).get();
  if (!row || !row.active || !isRole(row.role)) return null;
  return { id: row.id, name: row.name, email: row.email, role: row.role, storeId: row.storeId, phone: row.phone };
}

export async function requireStaff(perm?: string): Promise<StaffSession> {
  const { assertSameOrigin } = await import("./security");
  await assertSameOrigin();
  const user = await currentStaff();
  if (!user) redirect("/admin/login");
  if (perm && !staffCan(user, perm)) {
    if (user.role === "rider") redirect("/rider");
    if (staffCan(user, "ops") && !staffCan(user, "dashboard")) redirect("/desk");
    if (staffCan(user, "dashboard")) redirect("/admin?error=not-allowed");
    redirect("/admin/login");
  }
  return user;
}

export async function setPreauth(staffId: number) {
  const exp = Date.now() + 5 * 60 * 1000;
  const jar = await cookies();
  jar.set(PREAUTH_COOKIE, signValue(`${staffId}:${exp}`), cookieOptions(300));
}

export async function readPreauth(): Promise<number | null> {
  const jar = await cookies();
  const token = jar.get(PREAUTH_COOKIE)?.value;
  if (!token) return null;
  const value = readSigned(token);
  if (!value) return null;
  const [id, exp] = value.split(":");
  if (!id || Number(exp) < Date.now()) return null;
  return Number(id);
}

export async function clearPreauth() {
  const jar = await cookies();
  jar.delete(PREAUTH_COOKIE);
}

export async function loginStaff(id: number) {
  const token = randomId();
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  getDb().insert(staffSessions).values({ id: token, staffId: id, expiresAt: expires }).run();
  const jar = await cookies();
  jar.set(STAFF_COOKIE, token, cookieOptions(60 * 60 * 24 * 14));
}

export async function logoutStaff() {
  const jar = await cookies();
  const token = jar.get(STAFF_COOKIE)?.value;
  if (token) getDb().delete(staffSessions).where(eq(staffSessions.id, token)).run();
  jar.delete(STAFF_COOKIE);
}

export type CustomerSession = { id: number; name: string; phone: string; email: string; gstin: string; khataLimitPaise: number; khataBalancePaise: number };

export async function currentCustomer(): Promise<CustomerSession | null> {
  const jar = await cookies();
  const token = jar.get(CUSTOMER_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const session = db.select().from(customerSessions).where(eq(customerSessions.id, token)).get();
  if (!session || session.expiresAt < nowIso()) return null;
  const row = db.select().from(customers).where(eq(customers.id, session.customerId)).get();
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone || "",
    email: row.email,
    gstin: row.gstin,
    khataLimitPaise: row.khataLimitPaise,
    khataBalancePaise: row.khataBalancePaise,
  };
}

export async function loginCustomer(id: number) {
  const token = randomId();
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
  getDb().insert(customerSessions).values({ id: token, customerId: id, expiresAt: expires }).run();
  const jar = await cookies();
  jar.set(CUSTOMER_COOKIE, token, cookieOptions(60 * 60 * 24 * 30));
}

export async function logoutCustomer() {
  const jar = await cookies();
  const token = jar.get(CUSTOMER_COOKIE)?.value;
  if (token) getDb().delete(customerSessions).where(eq(customerSessions.id, token)).run();
  jar.delete(CUSTOMER_COOKIE);
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function recentOtpCount(destination: string): number {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  return getDb()
    .select()
    .from(otpChallenges)
    .all()
    .filter((row) => row.destination === destination && row.createdAt >= since).length;
}

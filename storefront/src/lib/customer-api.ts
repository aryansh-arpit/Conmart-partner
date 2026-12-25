import { eq } from "drizzle-orm";
import { hashOtp, newOtpCode, otpDevMode, safeEqual } from "./auth";
import { getDb, getSqlite, nowIso } from "./db";
import { customers, customerSessions, otpChallenges } from "./db/schema";
import { randomId } from "./passwords";
import { normalizePhone } from "./phone";
import { isTestPhone, testOtpCode } from "./sandbox";

export type ApiCustomer = { id: number; name: string; phone: string; email: string };

export function revokeCustomerToken(token: string | null | undefined): void {
  if (!token) return;
  getSqlite().prepare("DELETE FROM customer_sessions WHERE id = ?").run(token);
}

export function customerFromToken(token: string | null | undefined): ApiCustomer | null {
  if (!token) return null;
  const row = getSqlite()
    .prepare(
      `SELECT c.id, c.name, c.phone, c.email FROM customer_sessions s
       JOIN customers c ON c.id = s.customer_id WHERE s.id = ? AND s.expires_at > ?`,
    )
    .get(token, nowIso()) as ApiCustomer | undefined;
  return row || null;
}

export function issueCustomerToken(customerId: number): string {
  const token = randomId();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
  getDb().insert(customerSessions).values({ id: token, customerId, expiresAt }).run();
  return token;
}

export function requestCustomerOtp(phoneRaw: string): { ok: true; devCode?: string } | { ok: false; code: string; error: string } {
  const phone = normalizePhone(phoneRaw);
  if (!phone) return { ok: false, code: "invalid", error: "Enter a 10-digit Indian mobile number." };
  if (isTestPhone(phone)) {
    const code = testOtpCode();
    if (!code) return { ok: false, code: "otp_dispatch_disabled", error: "Test OTP is not configured." };
    getDb()
      .insert(otpChallenges)
      .values({
        channel: "sms",
        destination: phone,
        codeHash: hashOtp(code),
        devCode: null,
        attempts: 0,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        createdAt: nowIso(),
      })
      .run();
    return { ok: true };
  }
  const dispatch = process.env.CUSTOMER_OTP_DISPATCH === "true";
  const dev = otpDevMode();
  const canSend = Boolean(process.env.MSG91_AUTHKEY && process.env.MSG91_OTP_TEMPLATE_ID);
  if (!dev && !(dispatch && canSend)) {
    return { ok: false, code: "otp_dispatch_disabled", error: "Customer OTP messages are not enabled." };
  }
  const code = newOtpCode();
  getDb()
    .insert(otpChallenges)
    .values({
      channel: "sms",
      destination: phone,
      codeHash: hashOtp(code),
      devCode: dev ? code : null,
      attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      createdAt: nowIso(),
    })
    .run();
  if (dispatch && process.env.MSG91_AUTHKEY && process.env.MSG91_OTP_TEMPLATE_ID) {
    const url = new URL("https://control.msg91.com/api/v5/otp");
    url.searchParams.set("template_id", process.env.MSG91_OTP_TEMPLATE_ID);
    url.searchParams.set("mobile", phone);
    url.searchParams.set("otp", code);
    url.searchParams.set("otp_expiry", "10");
    void fetch(url, { method: "POST", headers: { authkey: process.env.MSG91_AUTHKEY } }).catch(() => undefined);
  } else if (!dev) {
    return { ok: false, code: "otp_dispatch_disabled", error: "Customer OTP messages are not enabled." };
  }
  return dev && !dispatch ? { ok: true, devCode: code } : { ok: true };
}

export function verifyCustomerOtp(phoneRaw: string, codeRaw: string): { ok: true; token: string; customer: ApiCustomer } | { ok: false; code: string; error: string } {
  const phone = normalizePhone(phoneRaw);
  const code = codeRaw.replace(/\D/g, "");
  if (!phone || code.length !== 6) return { ok: false, code: "invalid", error: "Enter the 6-digit code." };
  const db = getDb();
  const challenge = db
    .select()
    .from(otpChallenges)
    .all()
    .filter((row) => row.destination === phone && row.channel === "sms" && !row.consumedAt)
    .sort((a, b) => b.id - a.id)[0];
  if (!challenge || challenge.expiresAt < nowIso()) return { ok: false, code: "expired", error: "That code has expired. Request a new one." };
  if (challenge.attempts >= 5) return { ok: false, code: "locked", error: "Too many tries. Request a new code." };
  if (!safeEqual(challenge.codeHash, hashOtp(code))) {
    db.update(otpChallenges).set({ attempts: challenge.attempts + 1 }).where(eq(otpChallenges.id, challenge.id)).run();
    return { ok: false, code: "mismatch", error: "That code does not match." };
  }
  db.update(otpChallenges).set({ consumedAt: nowIso() }).where(eq(otpChallenges.id, challenge.id)).run();
  let customer = db.select().from(customers).where(eq(customers.phone, phone)).get();
  if (!customer) {
    const inserted = db.insert(customers).values({ phone, email: "", name: "", createdAt: nowIso() }).run();
    customer = db.select().from(customers).where(eq(customers.id, Number(inserted.lastInsertRowid))).get();
  }
  if (!customer) return { ok: false, code: "invalid", error: "Could not open the account." };
  if (customer.blocked) return { ok: false, code: "blocked", error: "This account is blocked and cannot place orders." };
  const token = issueCustomerToken(customer.id);
  return { ok: true, token, customer: { id: customer.id, name: customer.name, phone: customer.phone || "", email: customer.email } };
}

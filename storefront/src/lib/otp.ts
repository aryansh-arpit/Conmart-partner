import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { hashOtp, newOtpCode, safeEqual } from "./auth";
import { getDb } from "./db";
import { customers, otpChallenges, rateLimits } from "./db/schema";
import { normalizePhone } from "./phone";
import { isTestPhone, testOtpCode } from "./sandbox";

export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_COOLDOWN_MS = 30 * 1000;
export const OTP_SENDS_PER_HOUR = 5;
export const OTP_IP_PER_HOUR = 20;
const HOUR_MS = 60 * 60 * 1000;

export const OTP_MESSAGES = {
  badPhone: "10 digit mobile number daalein. 6, 7, 8 ya 9 se start hona chahiye.",
  hourly: "Is number par 5 codes ho chuke hain. Ek ghante baad try karein.",
  ip: "Is network se bahut saari requests aa rahi hain. Thodi der baad try karein.",
  unconfigured: "OTP abhi on nahi hai. Thodi der baad try karein.",
  sendFailed: "SMS nahi ja paya. Thodi der baad dobara try karein.",
  expired: "Code expire ho gaya. Naya code maangein.",
  mismatch: "Code match nahi hua. Dobara try karein.",
  locked: "5 galat tries ho gaye. Naya code maangein.",
  badCode: "6 digit code daalein.",
  missing: "Pehle code maangein, phir yahan daalein.",
  used: "Ye code use ho chuka hai. Naya code maangein.",
  account: "Account nahi khul paya. Dobara try karein.",
};

export function cooldownMessage(seconds: number): string {
  const wait = Math.max(1, seconds);
  return `Code abhi bheja hai. ${wait} second baad dobara try karein.`;
}

type IssueOk = { ok: true; devCode?: string };
type IssueErr = { ok: false; error: string };
export type IssueResult = IssueOk | IssueErr;

export type VerifyResult =
  | { ok: true; customerId: number; created: boolean }
  | { ok: false; error: string };

type FetchImpl = typeof fetch;

type OtpEnv = Record<string, string | undefined>;

function envValue(env: OtpEnv, key: string): string {
  return (env[key] || "").trim();
}

export function msg91Settings(env: OtpEnv = process.env): { authKey: string; templateId: string; senderId: string } | null {
  const authKey = envValue(env, "MSG91_AUTH_KEY") || envValue(env, "MSG91_AUTHKEY");
  const templateId = envValue(env, "MSG91_OTP_TEMPLATE_ID");
  const senderId = envValue(env, "MSG91_SENDER_ID");
  if (!authKey || !templateId) return null;
  return { authKey, templateId, senderId };
}

export function otpDevEnabled(env: OtpEnv = process.env): boolean {
  const flag = env.OTP_DEV_MODE;
  if (flag === "true") return true;
  if (flag === "false") return false;
  return (env.ENV || "development") !== "production";
}

function iso(now: number): string {
  return new Date(now).toISOString();
}

function recentChallenges(db: Pick<ReturnType<typeof getDb>, "select">, phone: string, now: number) {
  const since = iso(now - HOUR_MS);
  return db
    .select()
    .from(otpChallenges)
    .where(and(eq(otpChallenges.destination, phone), gte(otpChallenges.createdAt, since)))
    .all();
}

function gateFromRecent(recent: { createdAt: string }[], now: number): IssueErr | null {
  if (recent.length >= OTP_SENDS_PER_HOUR) return { ok: false, error: OTP_MESSAGES.hourly };
  const latest = recent.reduce<{ createdAt: string } | null>((best, row) => {
    if (!best || row.createdAt > best.createdAt) return row;
    return best;
  }, null);
  if (latest) {
    const elapsed = now - new Date(latest.createdAt).getTime();
    if (elapsed < OTP_COOLDOWN_MS) {
      return { ok: false, error: cooldownMessage(Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000)) };
    }
  }
  return null;
}

function phoneGate(phone: string, now: number): IssueErr | null {
  return gateFromRecent(recentChallenges(getDb(), phone, now), now);
}

function consumeIp(ip: string): boolean {
  const db = getDb();
  const key = `otp-ip:${ip || "local"}`;
  const now = Date.now();
  const row = db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (!row || new Date(row.resetAt).getTime() <= now) {
    const resetAt = new Date(now + HOUR_MS).toISOString();
    if (row) db.update(rateLimits).set({ count: 1, resetAt }).where(eq(rateLimits.key, key)).run();
    else db.insert(rateLimits).values({ key, count: 1, resetAt }).run();
    return true;
  }
  if (row.count >= OTP_IP_PER_HOUR) return false;
  db.update(rateLimits).set({ count: row.count + 1 }).where(eq(rateLimits.key, key)).run();
  return true;
}

async function sendMsg91(phone: string, code: string, fetchImpl: FetchImpl, env: OtpEnv): Promise<IssueErr | null> {
  const settings = msg91Settings(env);
  if (!settings) return { ok: false, error: OTP_MESSAGES.unconfigured };
  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.searchParams.set("template_id", settings.templateId);
  url.searchParams.set("mobile", phone);
  url.searchParams.set("otp", code);
  url.searchParams.set("otp_expiry", "5");
  url.searchParams.set("realTimeResponse", "1");
  if (settings.senderId) url.searchParams.set("sender", settings.senderId);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { authkey: settings.authKey, "content-type": "application/json" },
      body: JSON.stringify({ OTP: code }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await response.text().catch(() => "");
    if (!response.ok) return { ok: false, error: OTP_MESSAGES.sendFailed };
    if (text) {
      try {
        const body = JSON.parse(text) as { type?: string };
        if (body.type && body.type.toLowerCase() !== "success") return { ok: false, error: OTP_MESSAGES.sendFailed };
      } catch {
        // A non-JSON 200 still counts as accepted.
      }
    }
    return null;
  } catch {
    return { ok: false, error: OTP_MESSAGES.sendFailed };
  }
}

function saveChallenge(phone: string, code: string, now: number, dev: boolean): IssueErr | null {
  const db = getDb();
  let failed: IssueErr | null = null;
  db.transaction((tx) => {
    const gate = gateFromRecent(recentChallenges(tx, phone, now), now);
    if (gate) {
      failed = gate;
      return;
    }
    const stamp = iso(now);
    tx.update(otpChallenges)
      .set({ consumedAt: stamp })
      .where(and(eq(otpChallenges.destination, phone), isNull(otpChallenges.consumedAt)))
      .run();
    tx.insert(otpChallenges)
      .values({
        channel: "sms",
        destination: phone,
        codeHash: hashOtp(code),
        devCode: dev ? code : null,
        attempts: 0,
        expiresAt: iso(now + OTP_TTL_MS),
        createdAt: stamp,
      })
      .run();
  });
  return failed;
}

export async function issueCustomerOtp(input: {
  phoneRaw: string;
  ip: string;
  now?: number;
  code?: string;
  fetchImpl?: FetchImpl;
  env?: OtpEnv;
}): Promise<IssueResult> {
  const phone = normalizePhone(input.phoneRaw);
  if (!phone) return { ok: false, error: OTP_MESSAGES.badPhone };
  const now = input.now ?? Date.now();
  const env = input.env ?? process.env;
  if (isTestPhone(phone, env)) {
    const fixed = testOtpCode(env);
    if (!fixed) return { ok: false, error: OTP_MESSAGES.unconfigured };
    const gated = phoneGate(phone, now);
    if (gated) return gated;
    if (!consumeIp(input.ip)) return { ok: false, error: OTP_MESSAGES.ip };
    const saved = saveChallenge(phone, fixed, now, false);
    if (saved) return saved;
    return { ok: true };
  }
  const msg91 = msg91Settings(env);
  const dev = !msg91 && otpDevEnabled(env);
  if (!msg91 && !dev) return { ok: false, error: OTP_MESSAGES.unconfigured };
  const gated = phoneGate(phone, now);
  if (gated) return gated;
  if (!consumeIp(input.ip)) return { ok: false, error: OTP_MESSAGES.ip };
  const code = input.code && /^\d{6}$/.test(input.code) ? input.code : newOtpCode();
  if (msg91) {
    const failed = await sendMsg91(phone, code, input.fetchImpl ?? fetch, env);
    if (failed) return failed;
  }
  const saved = saveChallenge(phone, code, now, dev);
  if (saved) return saved;
  if (dev) return { ok: true, devCode: code };
  return { ok: true };
}

export function verifyCustomerOtp(input: { phoneRaw: string; code: string; now?: number }): VerifyResult {
  const phone = normalizePhone(input.phoneRaw);
  if (!phone) return { ok: false, error: OTP_MESSAGES.badPhone };
  const code = input.code.replace(/\D/g, "");
  if (code.length !== 6) return { ok: false, error: OTP_MESSAGES.badCode };
  const now = input.now ?? Date.now();
  const db = getDb();
  const challenge = db
    .select()
    .from(otpChallenges)
    .where(eq(otpChallenges.destination, phone))
    .orderBy(desc(otpChallenges.id))
    .limit(1)
    .get();
  if (!challenge) return { ok: false, error: OTP_MESSAGES.missing };
  if (challenge.consumedAt) return { ok: false, error: OTP_MESSAGES.used };
  if (new Date(challenge.expiresAt).getTime() <= now) return { ok: false, error: OTP_MESSAGES.expired };
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    db.update(otpChallenges).set({ consumedAt: iso(now) }).where(eq(otpChallenges.id, challenge.id)).run();
    return { ok: false, error: OTP_MESSAGES.locked };
  }
  if (!safeEqual(challenge.codeHash, hashOtp(code))) {
    const attempts = challenge.attempts + 1;
    db.update(otpChallenges)
      .set({ attempts, consumedAt: attempts >= OTP_MAX_ATTEMPTS ? iso(now) : null })
      .where(eq(otpChallenges.id, challenge.id))
      .run();
    return { ok: false, error: attempts >= OTP_MAX_ATTEMPTS ? OTP_MESSAGES.locked : OTP_MESSAGES.mismatch };
  }

  let customerId = 0;
  let created = false;
  let used = false;
  db.transaction((tx) => {
    const current = tx.select().from(otpChallenges).where(eq(otpChallenges.id, challenge.id)).get();
    if (!current || current.consumedAt) {
      used = true;
      return;
    }
    tx.update(otpChallenges).set({ consumedAt: iso(now) }).where(eq(otpChallenges.id, challenge.id)).run();
    let customer = tx.select().from(customers).where(eq(customers.phone, phone)).get();
    if (!customer) {
      const inserted = tx
        .insert(customers)
        .values({ phone, email: "", name: "", createdAt: iso(now) })
        .run();
      customer = tx.select().from(customers).where(eq(customers.id, Number(inserted.lastInsertRowid))).get();
      created = true;
    }
    customerId = customer?.id ?? 0;
  });
  if (used) return { ok: false, error: OTP_MESSAGES.used };
  if (!customerId) return { ok: false, error: OTP_MESSAGES.account };
  return { ok: true, customerId, created };
}

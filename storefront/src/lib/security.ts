import { createHmac, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { rateLimits } from "./db/schema";

type HeaderReader = { get(name: string): string | null };

const MAX_IP_LENGTH = 64;

function cleanIp(value: string | null | undefined): string | null {
  const raw = (value || "").trim().replace(/^\[|\]$/g, "");
  if (!raw || raw.length > MAX_IP_LENGTH) return null;
  if (!/^[0-9a-fA-F:.]+$/.test(raw)) return null;
  return raw;
}

/**
 * Resolve the caller IP for rate limits.
 * nginx overwrites X-Real-IP with the connecting client, so that header wins.
 * The first X-Forwarded-For hop is client-controlled and is never trusted.
 * When X-Real-IP is absent (local Next.js), use the rightmost forwarded hop,
 * then fall back to "local" so tests and `next dev` keep working.
 */
export function clientIpFromHeaders(header: HeaderReader): string {
  const realIp = cleanIp(header.get("x-real-ip"));
  if (realIp) return realIp;
  const hops = (header.get("x-forwarded-for") || "")
    .split(",")
    .map((part) => cleanIp(part))
    .filter((part): part is string => Boolean(part));
  if (hops.length) return hops[hops.length - 1];
  return "local";
}

export async function clientIp(): Promise<string> {
  try {
    return clientIpFromHeaders(await headers());
  } catch {
    return "local";
  }
}

export async function assertSameOrigin(): Promise<void> {
  const header = await headers();
  const origin = header.get("origin");
  const host = header.get("x-forwarded-host") || header.get("host");
  if (!origin || !host) return;
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new Error("Bad origin");
  }
  if (originHost !== host) throw new Error("Cross-site request blocked");
}

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const db = getDb();
  const now = Date.now();
  const row = db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (!row || new Date(row.resetAt).getTime() <= now) {
    const resetAt = new Date(now + windowMs).toISOString();
    if (row) db.update(rateLimits).set({ count: 1, resetAt }).where(eq(rateLimits.key, key)).run();
    else db.insert(rateLimits).values({ key, count: 1, resetAt }).run();
    return true;
  }
  if (row.count >= limit) return false;
  db.update(rateLimits).set({ count: row.count + 1 }).where(eq(rateLimits.key, key)).run();
  return true;
}

export function rateLimitRetryAfter(key: string): number {
  const row = getDb().select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (!row) return 1;
  return Math.max(1, Math.ceil((new Date(row.resetAt).getTime() - Date.now()) / 1000));
}

/** Gemini Vision Parcha scans. Strict: each call can spend quota. */
export const LIST_ORDER_SCAN_LIMIT = 10;
export const LIST_ORDER_SCAN_WINDOW_MS = 10 * 60 * 1000;

/** Tap-to-Order / typed list matching. Local parser, still abuse-limited. */
export const VOICE_ORDER_PARSE_LIMIT = 30;
export const VOICE_ORDER_PARSE_WINDOW_MS = 10 * 60 * 1000;

export function signValue(value: string): string {
  const secret = process.env.SECRET_KEY || "dev-secret-change-me";
  const mac = createHmac("sha256", secret).update(value).digest("hex");
  return `${value}.${mac}`;
}

export function readSigned(token: string): string | null {
  const split = token.lastIndexOf(".");
  if (split <= 0) return null;
  const value = token.slice(0, split);
  const expected = signValue(value);
  const left = Buffer.from(token);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return value;
}

export function razorpaySignature(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function signaturesMatch(expected: string, given: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(given);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function httpsRedirect(proto: string | null, host: string | null, path: string): string | null {
  if ((process.env.ENV || "development") !== "production") return null;
  if (proto !== "http" || !host) return null;
  return `https://${host}${path}`;
}

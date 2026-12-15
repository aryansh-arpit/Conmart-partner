import { createHmac, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { rateLimits } from "./db/schema";

export async function clientIp(): Promise<string> {
  try {
    const header = await headers();
    const forwarded = header.get("x-forwarded-for")?.split(",")[0]?.trim();
    return forwarded || header.get("x-real-ip") || "local";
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

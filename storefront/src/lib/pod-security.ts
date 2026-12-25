import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { getSqlite, nowIso } from "./db";
import { randomId } from "./passwords";
import { uploadRoot } from "./media";
import type { LangMessages } from "./api-errors";
import { POD_OTP_LOCK_MS, POD_OTP_MAX_ATTEMPTS, podOtpLockMinutes } from "./pod-otp-limits";

export { POD_OTP_LOCK_MS, POD_OTP_MAX_ATTEMPTS, podOtpLockMinutes };

export const POD_OTP_MISMATCH: LangMessages = {
  en: "That delivery OTP does not match.",
  hi: "यह डिलीवरी ओटीपी मेल नहीं खाता।",
  hinglish: "Yeh delivery OTP match nahi karta.",
};

export const POD_OTP_LOCKED: LangMessages = {
  en: `Too many wrong delivery OTP attempts. Wait ${podOtpLockMinutes()} minutes and try again.`,
  hi: `बहुत बार गलत डिलीवरी ओटीपी डाला गया। ${podOtpLockMinutes()} मिनट बाद फिर कोशिश करें।`,
  hinglish: `Bahut baar galat delivery OTP dala gaya. ${podOtpLockMinutes()} minute baad phir try karein.`,
};

function secret(): string {
  return (process.env.POD_OTP_SECRET || process.env.SECRET_KEY || "dev-secret-change-me").trim();
}

export function hashPodOtp(code: string): string {
  return createHmac("sha256", secret()).update(`pod-otp:${code}`).digest("hex");
}

function sealKey(): Buffer {
  return createHmac("sha256", secret()).update("pod-otp-seal").digest();
}

export function sealPodOtp(code: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv);
  const enc = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("hex")}.${tag.toString("hex")}.${enc.toString("hex")}`;
}

export function unsealPodOtp(sealed: string): string {
  if (!sealed.startsWith("v1.")) return "";
  const [, ivHex, tagHex, dataHex] = sealed.split(".");
  if (!ivHex || !tagHex || !dataHex) return "";
  try {
    const decipher = createDecipheriv("aes-256-gcm", sealKey(), Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

function hashesMatch(given: string, stored: string): boolean {
  const left = Buffer.from(given);
  const right = Buffer.from(stored);
  return left.length === right.length && timingSafeEqual(left, right);
}

function orderCols(): Set<string> {
  const rows = getSqlite().pragma("table_info(orders)") as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

/** Hash a leftover plaintext OTP on first read. Safe to call repeatedly. */
export function ensureHashedPodOtp(orderId: number): void {
  const cols = orderCols();
  if (!cols.has("pod_otp")) return;
  const sqlite = getSqlite();
  const row = sqlite.prepare("SELECT pod_otp as otp, pod_otp_sealed as sealed FROM orders WHERE id = ?").get(orderId) as { otp: string; sealed?: string } | undefined;
  if (!row?.otp) return;
  if (/^\d{4}$/.test(row.otp)) {
    const sealed = cols.has("pod_otp_sealed") ? sealPodOtp(row.otp) : "";
    if (cols.has("pod_otp_sealed")) {
      sqlite.prepare("UPDATE orders SET pod_otp = ?, pod_otp_sealed = ? WHERE id = ? AND pod_otp = ?").run(hashPodOtp(row.otp), sealed, orderId, row.otp);
    } else {
      sqlite.prepare("UPDATE orders SET pod_otp = ? WHERE id = ? AND pod_otp = ?").run(hashPodOtp(row.otp), orderId, row.otp);
    }
  }
}

export function issuePodOtp(orderId: number, code: string): void {
  const cols = orderCols();
  if (cols.has("pod_otp_sealed")) {
    getSqlite().prepare("UPDATE orders SET pod_otp = ?, pod_otp_sealed = ?, pod_otp_attempts = 0, pod_otp_locked_until = NULL WHERE id = ?").run(hashPodOtp(code), sealPodOtp(code), orderId);
  } else {
    getSqlite().prepare("UPDATE orders SET pod_otp = ? WHERE id = ?").run(hashPodOtp(code), orderId);
  }
}

export function revealPodOtp(orderId: number): string {
  ensureHashedPodOtp(orderId);
  const cols = orderCols();
  if (!cols.has("pod_otp_sealed")) return "";
  const row = getSqlite().prepare("SELECT pod_otp_sealed as sealed FROM orders WHERE id = ?").get(orderId) as { sealed: string } | undefined;
  return unsealPodOtp(row?.sealed || "");
}

export function unlockPodOtp(orderId: number, actor: { id: number; name: string; email: string }): { ok: true; unlocked: boolean } | { ok: false; error: string } {
  const sqlite = getSqlite();
  const cols = orderCols();
  if (!cols.has("pod_otp_attempts")) return { ok: false, error: "OTP lock is not available on this order." };
  const row = sqlite.prepare("SELECT id, pod_otp_attempts as attempts, pod_otp_locked_until as lockedUntil FROM orders WHERE id = ?").get(orderId) as
    | { id: number; attempts: number; lockedUntil: string | null }
    | undefined;
  if (!row) return { ok: false, error: "Order not found." };
  const now = nowIso();
  sqlite.prepare("UPDATE orders SET pod_otp_attempts = 0, pod_otp_locked_until = NULL, updated_at = ? WHERE id = ?").run(now, orderId);
  try {
    sqlite
      .prepare("INSERT INTO pod_otp_attempt_log (order_id, actor, ok, result, created_at) VALUES (?, ?, 1, 'unlock', ?)")
      .run(orderId, `${actor.email}`.slice(0, 120), now);
  } catch {
    /* table is created by migration */
  }
  const { audit } = require("./notify") as typeof import("./notify");
  audit(actor.id, "order.pod_otp_unlock", "order", String(orderId), `unlocked by ${actor.name || actor.email} at ${now}`);
  return { ok: true, unlocked: Boolean(row.lockedUntil || row.attempts) };
}

export function verifyPodOtp(orderId: number, givenRaw: string, actor: string): { ok: true } | { ok: false; code: "POD_OTP_MISMATCH" | "POD_OTP_LOCKED"; messages: LangMessages } {
  ensureHashedPodOtp(orderId);
  const sqlite = getSqlite();
  const cols = orderCols();
  const given = givenRaw.replace(/\D/g, "");
  const row = sqlite
    .prepare(
      `SELECT pod_otp as otp, ${cols.has("pod_otp_attempts") ? "pod_otp_attempts" : "0"} as attempts,
              ${cols.has("pod_otp_locked_until") ? "pod_otp_locked_until" : "NULL"} as lockedUntil
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as { otp: string; attempts: number; lockedUntil: string | null } | undefined;
  const now = nowIso();
  if (row?.lockedUntil && row.lockedUntil > now) {
    logAttempt(orderId, actor, false, "locked");
    return { ok: false, code: "POD_OTP_LOCKED", messages: POD_OTP_LOCKED };
  }
  const expectedHash = row?.otp && !/^\d{4}$/.test(row.otp) ? row.otp : hashPodOtp(row?.otp || "");
  const match = given.length === 4 && hashesMatch(hashPodOtp(given), expectedHash);
  logAttempt(orderId, actor, match, match ? "ok" : "mismatch");
  if (match) {
    if (cols.has("pod_otp_attempts")) sqlite.prepare("UPDATE orders SET pod_otp_attempts = 0, pod_otp_locked_until = NULL WHERE id = ?").run(orderId);
    return { ok: true };
  }
  const attempts = (row?.attempts || 0) + 1;
  if (cols.has("pod_otp_attempts")) {
    const lockedUntil = attempts >= POD_OTP_MAX_ATTEMPTS ? new Date(Date.now() + POD_OTP_LOCK_MS).toISOString() : null;
    sqlite.prepare("UPDATE orders SET pod_otp_attempts = ?, pod_otp_locked_until = ? WHERE id = ?").run(attempts, lockedUntil, orderId);
    if (lockedUntil) return { ok: false, code: "POD_OTP_LOCKED", messages: POD_OTP_LOCKED };
  }
  return { ok: false, code: "POD_OTP_MISMATCH", messages: POD_OTP_MISMATCH };
}

function logAttempt(orderId: number, actor: string, ok: boolean, result: string) {
  try {
    getSqlite()
      .prepare("INSERT INTO pod_otp_attempt_log (order_id, actor, ok, result, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(orderId, actor.slice(0, 120), ok ? 1 : 0, result, nowIso());
  } catch {
    /* table is created by migration */
  }
}

export function podPrivateRoot(): string {
  const configured = process.env.POD_DIR?.trim();
  if (configured) return path.resolve(/*turbopackIgnore: true*/ configured);
  const uploads = process.env.UPLOAD_DIR?.trim();
  if (uploads) return path.resolve(/*turbopackIgnore: true*/ uploads, "..", "private", "pod");
  return path.resolve(/*turbopackIgnore: true*/ path.join(process.cwd(), "data", "private", "pod"));
}

export function storePrivatePod(bytes: Buffer, contentType: string): { url: string; file: string } {
  const ext = contentType.includes("png") ? ".png" : contentType.includes("webp") ? ".webp" : ".jpg";
  const name = `${randomId(12)}${ext}`;
  const root = podPrivateRoot();
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, name);
  fs.writeFileSync(file, bytes);
  return { url: `pod-private:${name}`, file };
}

export function resolvePrivatePod(stored: string): { file: string; contentType: string } | null {
  const name = stored.startsWith("pod-private:") ? stored.slice("pod-private:".length) : "";
  if (!name || name.includes("..") || name.includes("/") || name.includes("\\") || name.includes("\0")) return null;
  const root = podPrivateRoot();
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep) && file !== root) return null;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  const ext = path.extname(file).toLowerCase();
  const contentType = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  return { file, contentType };
}

export function publicPodUrl(orderId: number): string {
  return `/api/v1/pod/${orderId}`;
}

/** Move leftover public /uploads/pod files behind the private store and rewrite the order URL. */
export function migratePublicPodFiles(sqlite: Database.Database = getSqlite()): void {
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  if (!cols.some((col) => col.name === "pod_photo_url")) return;
  const rows = sqlite.prepare("SELECT id, pod_photo_url as url FROM orders WHERE pod_photo_url LIKE '/uploads/pod/%'").all() as { id: number; url: string }[];
  const root = uploadRoot();
  for (const row of rows) {
    const rel = row.url.replace(/^\/uploads\//, "");
    const source = path.resolve(root, rel);
    if (!source.startsWith(root + path.sep) || !fs.existsSync(source)) {
      sqlite.prepare("UPDATE orders SET pod_photo_url = ? WHERE id = ?").run(publicPodUrl(row.id), row.id);
      continue;
    }
    const bytes = fs.readFileSync(source);
    const ext = path.extname(source).toLowerCase() || ".jpg";
    const stored = storePrivatePod(bytes, ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg");
    sqlite.prepare("UPDATE orders SET pod_photo_url = ? WHERE id = ?").run(stored.url, row.id);
    try {
      fs.unlinkSync(source);
    } catch {
      /* keep going if the public file cannot be removed */
    }
  }
}

export function hashExistingPodOtps(sqlite: Database.Database = getSqlite()): void {
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  if (!cols.some((col) => col.name === "pod_otp")) return;
  const hasSeal = cols.some((col) => col.name === "pod_otp_sealed");
  const rows = sqlite.prepare("SELECT id, pod_otp as otp FROM orders WHERE pod_otp GLOB '[0-9][0-9][0-9][0-9]'").all() as { id: number; otp: string }[];
  for (const row of rows) {
    if (hasSeal) sqlite.prepare("UPDATE orders SET pod_otp = ?, pod_otp_sealed = ? WHERE id = ?").run(hashPodOtp(row.otp), sealPodOtp(row.otp), row.id);
    else sqlite.prepare("UPDATE orders SET pod_otp = ? WHERE id = ?").run(hashPodOtp(row.otp), row.id);
  }
}

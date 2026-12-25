import { createHash } from "node:crypto";
import { getSqlite, nowIso } from "./db";

export const CHECKOUT_WINDOW_MS = 90_000;

export function cartFingerprint(lines: { variantId: number; qty: number; shadeCode?: string }[]): string {
  const normalized = lines
    .map((line) => `${line.variantId}:${line.qty}:${line.shadeCode || ""}`)
    .sort()
    .join("|");
  return createHash("sha256").update(normalized).digest("hex");
}

export function findRecentDuplicate(input: { phone: string; fingerprint: string; payment: string }): { orderId: number; number: string; token: string } | null {
  const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!cols.has("checkout_fingerprint")) return null;
  const since = new Date(Date.now() - CHECKOUT_WINDOW_MS).toISOString();
  const row = getSqlite()
    .prepare(
      `SELECT id as orderId, number, public_token as token FROM orders
       WHERE guest_phone = ? AND checkout_fingerprint = ? AND payment_method = ? AND created_at >= ? AND status != 'cancelled'
       ORDER BY id DESC LIMIT 1`,
    )
    .get(input.phone, input.fingerprint, input.payment, since) as { orderId: number; number: string; token: string } | undefined;
  return row || null;
}

export function findByIdempotencyKey(key: string): { orderId: number; number: string; token: string } | null {
  const trimmed = key.trim().slice(0, 80);
  if (!trimmed) return null;
  const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!cols.has("idempotency_key")) return null;
  const row = getSqlite()
    .prepare("SELECT id as orderId, number, public_token as token FROM orders WHERE idempotency_key = ?")
    .get(trimmed) as { orderId: number; number: string; token: string } | undefined;
  return row || null;
}

export function stampCheckoutGuard(orderId: number, key: string, fingerprint: string): void {
  const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  if (!cols.has("idempotency_key")) return;
  getSqlite()
    .prepare("UPDATE orders SET idempotency_key = ?, checkout_fingerprint = ?, updated_at = ? WHERE id = ?")
    .run(key.trim().slice(0, 80) || null, fingerprint, nowIso(), orderId);
}

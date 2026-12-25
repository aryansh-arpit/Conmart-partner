import { createHmac } from "node:crypto";
import { getSqlite, nowIso } from "./db";
import { signaturesMatch } from "./security";

export type SyncKind = "catalog" | "stock" | "orders";

export function signPartnerBody(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function verifyPartnerSignature(body: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  const given = header.trim().replace(/^sha256=/i, "");
  const expected = signPartnerBody(body, secret);
  return signaturesMatch(expected, given);
}

export function recordSync(input: { kind: string; direction: "inbound" | "outbound"; ok: boolean; detail: string; bytes: number }): void {
  getSqlite()
    .prepare("INSERT INTO partner_sync_log (kind, direction, ok, detail, payload_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(input.kind, input.direction, input.ok ? 1 : 0, input.detail.slice(0, 400), input.bytes, nowIso());
}

export type SyncHealth = {
  id: number;
  kind: string;
  direction: string;
  ok: number;
  detail: string;
  bytes: number;
  createdAt: string;
};

export function recentSync(limit = 12): SyncHealth[] {
  return getSqlite()
    .prepare(
      `SELECT id, kind, direction, ok, detail, payload_bytes as bytes, created_at as createdAt
       FROM partner_sync_log ORDER BY id DESC LIMIT ?`,
    )
    .all(limit) as SyncHealth[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item && typeof item === "object") as Record<string, unknown>[];
}

export function applyPartnerPayload(kind: SyncKind, payload: unknown): { applied: number; skipped: number } {
  const sqlite = getSqlite();
  const body = asRecord(payload) || {};
  let applied = 0;
  let skipped = 0;
  if (kind === "catalog") {
    for (const item of asList(body.items)) {
      const sku = String(item.sku || "").trim();
      const name = String(item.name || "").trim();
      if (!sku || !name) {
        skipped += 1;
        continue;
      }
      const row = sqlite.prepare("SELECT id FROM products WHERE sku = ?").get(sku) as { id: number } | undefined;
      if (!row) {
        skipped += 1;
        continue;
      }
      sqlite.prepare("UPDATE products SET name = ? WHERE id = ?").run(name.slice(0, 180), row.id);
      applied += 1;
    }
    return { applied, skipped };
  }
  if (kind === "stock") {
    const code = String(body.warehouseCode || body.warehouse_code || "").trim();
    const warehouse = code
      ? (sqlite.prepare("SELECT id FROM warehouses WHERE code = ?").get(code) as { id: number } | undefined)
      : undefined;
    if (!warehouse) return { applied: 0, skipped: asList(body.items).length || 1 };
    for (const item of asList(body.items)) {
      const qty = Number(item.stockQty ?? item.stock_qty);
      if (!Number.isFinite(qty) || qty < 0) {
        skipped += 1;
        continue;
      }
      const sku = String(item.sku || "").trim();
      const productId = Number(item.productId || item.product_id || 0);
      const product = sku
        ? (sqlite.prepare("SELECT id FROM products WHERE sku = ?").get(sku) as { id: number } | undefined)
        : productId
          ? (sqlite.prepare("SELECT id FROM products WHERE id = ?").get(productId) as { id: number } | undefined)
          : undefined;
      if (!product) {
        skipped += 1;
        continue;
      }
      sqlite
        .prepare(
          `INSERT INTO warehouse_inventory (warehouse_id, product_id, stock_qty, low_stock_threshold, updated_at)
           VALUES (?, ?, ?, 5, ?)
           ON CONFLICT(warehouse_id, product_id) DO UPDATE SET stock_qty = excluded.stock_qty, updated_at = excluded.updated_at`,
        )
        .run(warehouse.id, product.id, Math.round(qty), nowIso());
      applied += 1;
    }
    return { applied, skipped };
  }
  for (const item of asList(body.orders)) {
    const number = String(item.number || "").trim();
    if (!number) {
      skipped += 1;
      continue;
    }
    const order = sqlite.prepare("SELECT id, status FROM orders WHERE number = ?").get(number) as { id: number; status: string } | undefined;
    if (!order) {
      skipped += 1;
      continue;
    }
    const note = String(item.note || "Partner sync").slice(0, 300);
    sqlite
      .prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(order.id, order.status, note, "partner-sync", nowIso());
    applied += 1;
  }
  return { applied, skipped };
}

export function acceptPartnerSync(kind: SyncKind, rawBody: string, signature: string | null): { status: number; body: { ok: boolean; data?: unknown; error?: { code: string; message: string } } } {
  const secret = process.env.PARTNER_SYNC_SECRET || "";
  if (!secret) {
    recordSync({ kind, direction: "inbound", ok: false, detail: "PARTNER_SYNC_SECRET is not set", bytes: rawBody.length });
    return { status: 503, body: { ok: false, error: { code: "sync_unconfigured", message: "Partner sync secret is not set." } } };
  }
  if (rawBody.length > 1_000_000) {
    recordSync({ kind, direction: "inbound", ok: false, detail: "payload too large", bytes: rawBody.length });
    return { status: 413, body: { ok: false, error: { code: "payload_too_large", message: "Sync payload is too large." } } };
  }
  if (!verifyPartnerSignature(rawBody, signature, secret)) {
    recordSync({ kind, direction: "inbound", ok: false, detail: "bad signature", bytes: rawBody.length });
    return { status: 401, body: { ok: false, error: { code: "bad_signature", message: "HMAC signature did not match." } } };
  }
  let payload: unknown;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    recordSync({ kind, direction: "inbound", ok: false, detail: "invalid json", bytes: rawBody.length });
    return { status: 400, body: { ok: false, error: { code: "invalid_json", message: "Sync body must be JSON." } } };
  }
  const result = applyPartnerPayload(kind, payload);
  recordSync({
    kind,
    direction: "inbound",
    ok: true,
    detail: `applied=${result.applied} skipped=${result.skipped}`,
    bytes: rawBody.length,
  });
  return { status: 200, body: { ok: true, data: { kind, ...result, bytes: rawBody.length } } };
}

export async function outboundSync(kind: SyncKind, payload: unknown): Promise<{ ok: boolean; skipped: boolean; detail: string }> {
  const base = (process.env.PARTNER_API_BASE_URL || "").replace(/\/$/, "");
  const secret = process.env.PARTNER_SYNC_SECRET || "";
  const body = JSON.stringify(payload ?? {});
  if (!base || !secret) {
    recordSync({ kind, direction: "outbound", ok: true, detail: "skipped: partner sync env not set", bytes: body.length });
    return { ok: true, skipped: true, detail: "Partner sync is not configured." };
  }
  const signature = signPartnerBody(body, secret);
  try {
    const response = await fetch(`${base}/api/v1/partner/sync/${kind}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-conmart-signature": signature },
      body,
      signal: AbortSignal.timeout(8000),
    });
    const detail = `HTTP ${response.status}`;
    recordSync({ kind, direction: "outbound", ok: response.ok, detail, bytes: body.length });
    return { ok: response.ok, skipped: false, detail };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "request failed";
    recordSync({ kind, direction: "outbound", ok: false, detail: detail.slice(0, 180), bytes: body.length });
    return { ok: false, skipped: false, detail };
  }
}

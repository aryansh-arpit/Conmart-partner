import { getSqlite, nowIso } from "../db";
import { getSetting, intSetting } from "../settings";

export type ExceptionKind = "unassigned" | "short_pick" | "failed_delivery" | "cod_mismatch" | "otp_locked" | "late";

export const SLA_EXCEPTION_PREFIX = "sla_";

export function isSlaExceptionKind(kind: string): boolean {
  return kind.startsWith(SLA_EXCEPTION_PREFIX);
}

export type ExceptionRow = {
  id: number;
  orderId: number;
  orderNumber: string;
  kind: string;
  status: string;
  reason: string;
  ownerStaffId: number | null;
  ownerName: string;
  dueAt: string | null;
  createdAt: string;
  assignedAt: string | null;
};

function dueAt(): string {
  const minutes = intSetting("exception_due_minutes", 60);
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

export function openException(orderId: number, kind: ExceptionKind, reason: string): number {
  const sqlite = getSqlite();
  const existing = sqlite.prepare(`SELECT id FROM ops_exceptions WHERE order_id = ? AND kind = ? AND status = 'open'`).get(orderId, kind) as { id: number } | undefined;
  if (existing) return existing.id;
  const inserted = sqlite
    .prepare(`INSERT INTO ops_exceptions (order_id, kind, status, reason, due_at, created_at) VALUES (?, ?, 'open', ?, ?, ?)`)
    .run(orderId, kind, reason.slice(0, 300), dueAt(), nowIso());
  return Number(inserted.lastInsertRowid);
}

export function resolveExceptions(orderId: number, kind?: ExceptionKind): void {
  if (kind) getSqlite().prepare(`UPDATE ops_exceptions SET status = 'resolved', resolved_at = ? WHERE order_id = ? AND kind = ? AND status = 'open'`).run(nowIso(), orderId, kind);
  else getSqlite().prepare(`UPDATE ops_exceptions SET status = 'resolved', resolved_at = ? WHERE order_id = ? AND status = 'open'`).run(nowIso(), orderId);
}

export function refreshExceptionQueue(): void {
  const sqlite = getSqlite();
  const unassignedMinutes = intSetting("exception_unassigned_minutes", 15);
  const cutoff = new Date(Date.now() - unassignedMinutes * 60 * 1000).toISOString();
  const unassigned = sqlite
    .prepare(
      `SELECT id FROM orders
       WHERE status IN ('placed', 'confirmed', 'packing', 'packed')
         AND (delivery_rider_id IS NULL OR delivery_rider_id = 0)
         AND created_at <= ?`,
    )
    .all(cutoff) as { id: number }[];
  for (const row of unassigned) openException(row.id, "unassigned", "Unassigned too long");

  const shorts = sqlite.prepare(`SELECT id, hold_reason as reason FROM orders WHERE status = 'on_hold'`).all() as { id: number; reason: string }[];
  for (const row of shorts) openException(row.id, "short_pick", row.reason || "Short pick");

  const failed = sqlite.prepare(`SELECT id, failure_reason as reason FROM orders WHERE delivery_status = 'FAILED' AND status NOT IN ('cancelled', 'delivered')`).all() as {
    id: number;
    reason: string;
  }[];
  for (const row of failed) openException(row.id, "failed_delivery", row.reason || "Failed delivery");

  try {
    const mismatches = sqlite.prepare(`SELECT id FROM orders WHERE COALESCE(cod_mismatch, 0) = 1 AND status != 'cancelled'`).all() as { id: number }[];
    for (const row of mismatches) openException(row.id, "cod_mismatch", "COD amount mismatch");
  } catch {
    /* column may be missing on very old DBs */
  }

  try {
    const now = nowIso();
    const locked = sqlite
      .prepare(`SELECT id FROM orders WHERE pod_otp_locked_until IS NOT NULL AND pod_otp_locked_until > ? AND status NOT IN ('cancelled', 'delivered')`)
      .all(now) as { id: number }[];
    for (const row of locked) openException(row.id, "otp_locked", "Delivery OTP locked");
  } catch {
    /* additive */
  }

  const late = sqlite
    .prepare(
      `SELECT id FROM orders
       WHERE status NOT IN ('cancelled', 'delivered', 'quote')
         AND eta_minutes IS NOT NULL
         AND datetime(created_at, '+' || eta_minutes || ' minutes') < datetime('now')`,
    )
    .all() as { id: number }[];
  for (const row of late) openException(row.id, "late", "Delivery is late");
}

export function listExceptions(): ExceptionRow[] {
  refreshExceptionQueue();
  return getSqlite()
    .prepare(
      `SELECT e.id, e.order_id as orderId, o.number as orderNumber, e.kind, e.status, e.reason,
        e.owner_staff_id as ownerStaffId, COALESCE(s.name, s.email, '') as ownerName,
        e.due_at as dueAt, e.created_at as createdAt, e.assigned_at as assignedAt
       FROM ops_exceptions e
       JOIN orders o ON o.id = e.order_id
       LEFT JOIN staff s ON s.id = e.owner_staff_id
       WHERE e.status = 'open' AND e.kind NOT LIKE 'sla_%'
       ORDER BY e.due_at, e.id`,
    )
    .all() as ExceptionRow[];
}

export function assignException(id: number, ownerStaffId: number, dueAtValue?: string): { ok: true } | { ok: false; error: string; code: string } {
  const sqlite = getSqlite();
  const row = sqlite.prepare(`SELECT id, status FROM ops_exceptions WHERE id = ?`).get(id) as { id: number; status: string } | undefined;
  if (!row) return { ok: false, error: "Exception not found.", code: "not_found" };
  if (row.status !== "open") return { ok: false, error: "That exception is already closed.", code: "EXCEPTION_CLOSED" };
  const staff = sqlite.prepare(`SELECT id FROM staff WHERE id = ?`).get(ownerStaffId) as { id: number } | undefined;
  if (!staff) return { ok: false, error: "Choose a staff owner.", code: "EXCEPTION_OWNER" };
  sqlite
    .prepare(`UPDATE ops_exceptions SET owner_staff_id = ?, due_at = COALESCE(?, due_at), assigned_at = ? WHERE id = ?`)
    .run(ownerStaffId, dueAtValue || null, nowIso(), id);
  return { ok: true };
}

export function exceptionMessages(code: string): { en: string; hi: string; hinglish: string } {
  if (code === "EXCEPTION_CLOSED") {
    return { en: "That exception is already closed.", hi: "यह अपवाद पहले ही बंद हो चुका है।", hinglish: "Yeh exception pehle hi band ho chuka hai." };
  }
  if (code === "EXCEPTION_OWNER") {
    return { en: "Choose a staff owner.", hi: "स्टाफ ओनर चुनें।", hinglish: "Staff owner chuno." };
  }
  return { en: "Could not update that exception.", hi: "अपवाद अपडेट नहीं हो सका।", hinglish: "Exception update nahi ho saka." };
}

void getSetting;

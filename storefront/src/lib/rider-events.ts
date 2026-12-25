import { getSqlite, nowIso } from "./db";

export function readRiderEvent(eventId: string): { resultJson: string } | null {
  if (!eventId) return null;
  try {
    const row = getSqlite().prepare(`SELECT result_json as resultJson FROM rider_status_events WHERE event_id = ?`).get(eventId) as { resultJson: string } | undefined;
    return row || null;
  } catch {
    return null;
  }
}

export function writeRiderEvent(input: { orderId: number; riderId: number; eventId: string; status: string; result: unknown }): void {
  if (!input.eventId) return;
  try {
    getSqlite()
      .prepare(`INSERT INTO rider_status_events (order_id, rider_id, event_id, status, result_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(input.orderId, input.riderId, input.eventId.slice(0, 80), input.status, JSON.stringify(input.result), nowIso());
  } catch {
    /* unique event_id: a concurrent replay already stored the original result */
  }
}

export function parseEventId(value: unknown): string {
  return String(value || "")
    .trim()
    .slice(0, 80);
}

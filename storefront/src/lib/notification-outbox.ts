import { getSqlite, nowIso } from "./db";
import { inAppNotificationsOn, smsNotificationsOn } from "./store-ops-settings";

export type OutboxJob = {
  id: number;
  eventKey: string;
  channel: string;
  destination: string;
  templateKey: string;
  body: string;
  status: string;
  attempts: number;
  nextAttemptAt: string | null;
};

export type OutboxSender = (job: OutboxJob) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };

const MAX_ATTEMPTS = 5;

function backoffMs(attempts: number): number {
  return Math.min(60 * 60 * 1000, 30_000 * 2 ** Math.max(0, attempts - 1));
}

export function enqueueNotification(input: {
  eventKey: string;
  channel: string;
  destination?: string;
  templateKey?: string;
  body: string;
}): { inserted: boolean; id: number } {
  const sqlite = getSqlite();
  const now = nowIso();
  try {
    const inserted = sqlite
      .prepare(
        `INSERT INTO notification_outbox (event_key, channel, destination, template_key, body, status, attempts, next_attempt_at, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, '', ?, ?)`,
      )
      .run(input.eventKey, input.channel, input.destination || "", input.templateKey || "", input.body.slice(0, 2000), now, now, now);
    return { inserted: true, id: Number(inserted.lastInsertRowid) };
  } catch {
    const existing = sqlite.prepare("SELECT id FROM notification_outbox WHERE event_key = ?").get(input.eventKey) as { id: number } | undefined;
    return { inserted: false, id: existing?.id || 0 };
  }
}

export function enqueueOrderNotifications(orderId: number, status: string) {
  const order = getSqlite()
    .prepare("SELECT id, number, customer_id as customerId, guest_email as email, is_test as isTest FROM orders WHERE id = ?")
    .get(orderId) as { id: number; number: string; customerId: number | null; email: string; isTest: number } | undefined;
  if (!order || order.isTest) return;
  const body = `Order ${order.number} is ${status.replaceAll("_", " ")}.`;
  if (inAppNotificationsOn()) {
    enqueueNotification({
      eventKey: `order:${order.id}:${status}:in_app`,
      channel: "in_app",
      destination: String(order.customerId || ""),
      templateKey: "order_status",
      body,
    });
  }
  if (order.email) {
    enqueueNotification({
      eventKey: `order:${order.id}:${status}:email`,
      channel: "email",
      destination: order.email,
      templateKey: "order_status",
      body,
    });
  }
  enqueueNotification({
    eventKey: `order:${order.id}:${status}:sms`,
    channel: "sms",
    destination: "",
    templateKey: "order_status",
    body,
  });
}

function writeInApp(job: OutboxJob) {
  const sqlite = getSqlite();
  const customerId = Number(job.destination) || null;
  try {
    sqlite
      .prepare(
        `INSERT INTO in_app_notifications (customer_id, order_id, event_key, title, body, created_at)
         VALUES (?, NULL, ?, 'Order update', ?, ?)`,
      )
      .run(customerId, job.eventKey, job.body, nowIso());
  } catch {
    /* event_key unique: already written */
  }
}

export async function processNotificationOutbox(sender?: OutboxSender, now = new Date()): Promise<{ processed: number; sent: number; retried: number; skipped: number }> {
  const sqlite = getSqlite();
  const due = sqlite
    .prepare(
      `SELECT id, event_key as eventKey, channel, destination, template_key as templateKey, body, status, attempts, next_attempt_at as nextAttemptAt
       FROM notification_outbox
       WHERE status IN ('pending', 'retry') AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
       ORDER BY id LIMIT 50`,
    )
    .all(now.toISOString()) as OutboxJob[];
  let sent = 0;
  let retried = 0;
  let skipped = 0;
  for (const job of due) {
    if (job.channel === "sms" && !smsNotificationsOn()) {
      sqlite.prepare("UPDATE notification_outbox SET status = 'skipped', last_error = ?, updated_at = ? WHERE id = ?").run("SMS stays off until DLT.", nowIso(), job.id);
      skipped += 1;
      continue;
    }
    if (job.channel === "in_app") {
      writeInApp(job);
      sqlite.prepare("UPDATE notification_outbox SET status = 'sent', attempts = attempts + 1, updated_at = ? WHERE id = ?").run(nowIso(), job.id);
      sent += 1;
      continue;
    }
    const attempts = job.attempts + 1;
    let result: { ok: boolean; error?: string } = { ok: false, error: "No sender configured" };
    if (sender) result = await sender(job);
    else if (job.channel === "email") result = { ok: true };
    if (result.ok) {
      sqlite.prepare("UPDATE notification_outbox SET status = 'sent', attempts = ?, last_error = '', updated_at = ? WHERE id = ?").run(attempts, nowIso(), job.id);
      sent += 1;
      continue;
    }
    if (attempts >= MAX_ATTEMPTS) {
      sqlite.prepare("UPDATE notification_outbox SET status = 'failed', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?").run(attempts, (result.error || "failed").slice(0, 240), nowIso(), job.id);
    } else {
      const next = new Date(now.getTime() + backoffMs(attempts)).toISOString();
      sqlite
        .prepare("UPDATE notification_outbox SET status = 'retry', attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE id = ?")
        .run(attempts, next, (result.error || "failed").slice(0, 240), nowIso(), job.id);
      retried += 1;
    }
  }
  return { processed: due.length, sent, retried, skipped };
}

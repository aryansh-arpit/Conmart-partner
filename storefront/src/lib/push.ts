import { getSqlite, nowIso } from "./db";

const EXPO_SEND_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const EXPO_BATCH = 100;
const TOKEN_RE = /^ExponentPushToken\[[A-Za-z0-9+/_\-]{16,200}\]$/;

export const PUSH_ORDER_STATUSES = ["confirmed", "dispatched", "out_for_delivery", "delivered", "cancelled"] as const;
export type PushOrderStatus = (typeof PUSH_ORDER_STATUSES)[number];
export type PushApp = "customer" | "rider";
export type PushPlatform = "ios" | "android";

const ORDER_COPY: Record<PushOrderStatus, { title: string; body: (orderNumber: string) => string }> = {
  confirmed: { title: "Order confirm ho gaya", body: (orderNumber) => `Aapka order ${orderNumber} confirm ho gaya hai.` },
  dispatched: { title: "Order dispatch ho gaya", body: (orderNumber) => `Aapka order ${orderNumber} dispatch ho gaya hai.` },
  out_for_delivery: { title: "Order nikal gaya", body: (orderNumber) => `Aapka order ${orderNumber} delivery ke liye nikal gaya hai.` },
  delivered: { title: "Order pahunch gaya", body: (orderNumber) => `Aapka order ${orderNumber} deliver ho gaya hai.` },
  cancelled: { title: "Order cancel ho gaya", body: (orderNumber) => `Aapka order ${orderNumber} cancel ho gaya hai.` },
};

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: "default";
  data: Record<string, string | number>;
};

type ExpoTicket = {
  status?: string;
  id?: string;
  message?: string;
  details?: { error?: string } | null;
};

type OrderPushRow = {
  id: number;
  number: string;
  status: string;
  customerId: number | null;
  citySlug: string;
  isTest: number;
};

let chain: Promise<void> = Promise.resolve();

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "send failed";
  if (/ExponentPushToken|ExpoPushToken/i.test(message)) return "send failed";
  return message.slice(0, 180);
}

function enqueue(task: () => Promise<void>): void {
  chain = chain
    .catch(() => undefined)
    .then(task)
    .catch((error) => {
      console.error(`[push] ${safeError(error)}`);
    });
}

/** Tests await this. Request handlers must not. */
export function flushPushes(): Promise<void> {
  return chain
    .catch(() => undefined)
    .then(() => import("./fcm-hooter").then((mod) => mod.flushHooterPushes()))
    .catch(() => undefined);
}

export function pushEnabled(): boolean {
  const value = (process.env.PUSH_ENABLED || "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function pushAllowed(id: number): boolean {
  const raw = process.env.PUSH_ALLOWLIST;
  if (raw == null || raw.trim() === "") return true;
  const allowed = new Set<number>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (/^[1-9]\d*$/.test(trimmed)) allowed.add(Number(trimmed));
  }
  return allowed.has(id);
}

export function maskToken(token: string): string {
  const match = /^ExponentPushToken\[([^\]]+)\]$/.exec(token);
  if (!match || match[1].length <= 8) return "ExponentPushToken[…]";
  return `ExponentPushToken[${match[1].slice(0, 4)}...${match[1].slice(-4)}]`;
}

function redact(messages: PushMessage[]): PushMessage[] {
  return messages.map((message) => ({ ...message, to: maskToken(message.to) }));
}

export function normalizePushToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  return TOKEN_RE.test(token) ? token : null;
}

export function parsePushApp(value: unknown): PushApp | null {
  if (typeof value !== "string") return null;
  const app = value.trim().toLowerCase();
  return app === "customer" || app === "rider" ? app : null;
}

export function parsePushPlatform(value: unknown): PushPlatform | null {
  if (typeof value !== "string") return null;
  const platform = value.trim().toLowerCase();
  return platform === "ios" || platform === "android" ? platform : null;
}

/** null means the client omitted the id. "bad" means it was present but not a positive integer. */
export function claimedAccountId(value: unknown): number | null | "bad" {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^[1-9]\d*$/.test(value.trim())) return Number(value.trim());
  return "bad";
}

export function savePushToken(input: {
  token: string;
  app: PushApp;
  platform: PushPlatform;
  citySlug: string;
  customerId: number | null;
  riderId: number | null;
}): { ok: true; citySlug: string; customerId: number | null; riderId: number | null } | { ok: false; code: string; error: string } {
  const token = normalizePushToken(input.token);
  if (!token) return { ok: false, code: "invalid", error: "token must be an ExponentPushToken." };
  const slug = input.citySlug.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) return { ok: false, code: "invalid", error: "citySlug is not valid." };
  const city = getSqlite().prepare("SELECT slug FROM cities WHERE slug = ?").get(slug) as { slug: string } | undefined;
  if (!city) return { ok: false, code: "city", error: "That city is not in the directory." };
  const customerId = input.app === "customer" ? input.customerId : null;
  const riderId = input.app === "rider" ? input.riderId : null;
  if (input.app === "customer" && !customerId) return { ok: false, code: "unauthorized", error: "Sign in required." };
  if (input.app === "rider" && !riderId) return { ok: false, code: "unauthorized", error: "Rider sign-in required." };
  const now = nowIso();
  getSqlite()
    .prepare(
      `INSERT INTO push_tokens (token, app, platform, city_slug, customer_id, rider_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(token) DO UPDATE SET
         app = excluded.app,
         platform = excluded.platform,
         city_slug = excluded.city_slug,
         customer_id = excluded.customer_id,
         rider_id = excluded.rider_id,
         updated_at = excluded.updated_at`,
    )
    .run(token, input.app, input.platform, city.slug, customerId, riderId, now, now);
  return { ok: true, citySlug: city.slug, customerId, riderId };
}

export function removePushToken(token: string, owner: { customerId: number | null; riderId: number | null }): boolean {
  const row = getSqlite()
    .prepare("SELECT customer_id as customerId, rider_id as riderId FROM push_tokens WHERE token = ?")
    .get(token) as { customerId: number | null; riderId: number | null } | undefined;
  if (!row) return false;
  const owns =
    (owner.customerId != null && row.customerId === owner.customerId) || (owner.riderId != null && row.riderId === owner.riderId);
  if (!owns) return false;
  getSqlite().prepare("DELETE FROM push_tokens WHERE token = ?").run(token);
  return true;
}

function tokensFor(app: PushApp, id: number): string[] {
  const column = app === "customer" ? "customer_id" : "rider_id";
  const rows = getSqlite().prepare(`SELECT token FROM push_tokens WHERE app = ? AND ${column} = ? ORDER BY id`).all(app, id) as { token: string }[];
  return rows.map((row) => row.token);
}

function loadOrder(orderId: number): OrderPushRow | undefined {
  return getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, o.customer_id as customerId, o.is_test as isTest, c.slug as citySlug
       FROM orders o JOIN cities c ON c.id = o.city_id WHERE o.id = ?`,
    )
    .get(orderId) as OrderPushRow | undefined;
}

function expoAccessToken(): string | null {
  const token = (process.env.EXPO_ACCESS_TOKEN || "").trim();
  if (!token || token.length > 512 || /[\r\n]/.test(token)) return null;
  return token;
}

function expoHeaders(): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
  const access = expoAccessToken();
  if (access) headers.authorization = `Bearer ${access}`;
  return headers;
}

function deviceNotRegistered(ticket: ExpoTicket | undefined): boolean {
  return ticket?.details?.error === "DeviceNotRegistered";
}

function forgetToken(token: string): void {
  const result = getSqlite().prepare("DELETE FROM push_tokens WHERE token = ?").run(token);
  if (result.changes > 0) console.info(`[push] removed unregistered device ${maskToken(token)}`);
}

async function readReceipts(slice: { id: string; token: string }[]): Promise<void> {
  if (slice.length === 0) return;
  let response: Response;
  try {
    response = await fetch(EXPO_RECEIPTS_URL, {
      method: "POST",
      headers: expoHeaders(),
      body: JSON.stringify({ ids: slice.map((item) => item.id) }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    console.error(`[push] ${safeError(error)}`);
    return;
  }
  if (!response.ok) {
    console.error(`[push] expo receipts HTTP ${response.status}`);
    return;
  }
  let data: Record<string, ExpoTicket> = {};
  try {
    const parsed = (await response.json()) as { data?: Record<string, ExpoTicket> };
    data = parsed.data && typeof parsed.data === "object" ? parsed.data : {};
  } catch {
    console.error("[push] expo receipts returned invalid JSON");
    return;
  }
  for (const item of slice) {
    if (deviceNotRegistered(data[item.id])) forgetToken(item.token);
  }
}

async function applyTickets(batch: PushMessage[], tickets: ExpoTicket[]): Promise<void> {
  const pending: { id: string; token: string }[] = [];
  for (let index = 0; index < batch.length; index += 1) {
    const ticket = tickets[index];
    const token = batch[index]?.to;
    if (!token || !ticket) continue;
    if (deviceNotRegistered(ticket)) {
      forgetToken(token);
      continue;
    }
    if (ticket.status === "ok" && typeof ticket.id === "string" && ticket.id) pending.push({ id: ticket.id, token });
  }
  for (let offset = 0; offset < pending.length; offset += EXPO_BATCH) {
    await readReceipts(pending.slice(offset, offset + EXPO_BATCH));
  }
}

async function sendExpo(messages: PushMessage[]): Promise<void> {
  for (let offset = 0; offset < messages.length; offset += EXPO_BATCH) {
    const batch = messages.slice(offset, offset + EXPO_BATCH);
    if (!pushEnabled()) {
      console.info(`[push] PUSH_ENABLED is off; would send ${JSON.stringify(redact(batch))}`);
      continue;
    }
    let response: Response;
    try {
      response = await fetch(EXPO_SEND_URL, {
        method: "POST",
        headers: expoHeaders(),
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      console.error(`[push] ${safeError(error)}`);
      continue;
    }
    if (!response.ok) {
      console.error(`[push] expo send HTTP ${response.status}`);
      continue;
    }
    let tickets: ExpoTicket[] = [];
    try {
      const parsed = (await response.json()) as { data?: ExpoTicket[] };
      tickets = Array.isArray(parsed.data) ? parsed.data : [];
    } catch {
      console.error("[push] expo send returned invalid JSON");
      continue;
    }
    await applyTickets(batch, tickets);
  }
}

export async function deliverOrderStatusPush(orderId: number, status: string): Promise<PushMessage[]> {
  if (!(PUSH_ORDER_STATUSES as readonly string[]).includes(status)) return [];
  const order = loadOrder(orderId);
  if (!order || order.isTest || order.status !== status || order.customerId == null) return [];
  if (!pushAllowed(order.customerId)) {
    console.info(`[push] allowlist skipped customer ${order.customerId}`);
    return [];
  }
  const tokens = tokensFor("customer", order.customerId);
  if (tokens.length === 0) return [];
  const copy = ORDER_COPY[status as PushOrderStatus];
  const messages: PushMessage[] = tokens.map((token) => ({
    to: token,
    title: copy.title,
    body: copy.body(order.number),
    sound: "default",
    data: { type: "order_status", orderId: order.id, citySlug: order.citySlug, status },
  }));
  await sendExpo(messages);
  return messages;
}

export async function deliverRiderAssignmentPush(orderId: number, riderId: number): Promise<PushMessage[]> {
  const order = loadOrder(orderId);
  if (!order || !riderId) return [];
  if (!pushAllowed(riderId)) {
    console.info(`[push] allowlist skipped rider ${riderId}`);
    return [];
  }
  const { riderUsesFcmHooter } = await import("./fcm-hooter");
  if (riderUsesFcmHooter(riderId)) return [];
  const tokens = tokensFor("rider", riderId);
  if (tokens.length === 0) return [];
  const messages: PushMessage[] = tokens.map((token) => ({
    to: token,
    title: "Naya order aaya",
    body: `Aapko order ${order.number} assign hua hai.`,
    sound: "default",
    data: { type: "rider_assignment", orderId: order.id, citySlug: order.citySlug },
  }));
  await sendExpo(messages);
  return messages;
}

export async function sendCampaignMessages(messages: PushMessage[]): Promise<"sent" | "disabled" | "empty"> {
  if (!messages.length) return "empty";
  if (!pushEnabled()) return "disabled";
  await sendExpo(messages);
  return "sent";
}

export function scheduleOrderStatusPush(orderId: number, status: string): void {
  try {
    enqueue(() => deliverOrderStatusPush(orderId, status).then(() => undefined));
  } catch (error) {
    console.error(`[push] ${safeError(error)}`);
  }
}

export function scheduleRiderAssignmentPush(orderId: number, riderId: number): void {
  try {
    enqueue(() => deliverRiderAssignmentPush(orderId, riderId).then(() => undefined));
  } catch (error) {
    console.error(`[push] ${safeError(error)}`);
  }
}

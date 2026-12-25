import { getSqlite, nowIso } from "./db";
import type { LangMessages } from "./api-errors";

export const SUPPORT_NEED_HELP: LangMessages = {
  en: "For help with an order, open the order and tap Need help.",
  hi: "ऑर्डर में मदद के लिए ऑर्डर खोलें और Need help दबाएँ।",
  hinglish: "Order mein madad ke liye order kholo aur Need help dabao.",
};

export const SUPPORT_LOGIN: LangMessages = {
  en: "Sign in to ask for help with this order.",
  hi: "इस ऑर्डर में मदद के लिए साइन इन करें।",
  hinglish: "Is order mein madad ke liye sign in karein.",
};

export const SUPPORT_NOT_FOUND: LangMessages = {
  en: "That order was not found.",
  hi: "वह ऑर्डर नहीं मिला।",
  hinglish: "Woh order nahi mila.",
};

export const SUPPORT_MESSAGE: LangMessages = {
  en: "Write a short note about the order.",
  hi: "ऑर्डर के बारे में एक छोटा नोट लिखें।",
  hinglish: "Order ke baare mein ek chhota note likho.",
};

export type SupportCaseDto = {
  id: number;
  orderId: number;
  orderNumber: string;
  status: string;
  subject: string;
  channel: string;
  createdAt: string;
  updatedAt: string;
  messages: { id: number; authorKind: string; body: string; createdAt: string }[];
};

function caseDto(id: number): SupportCaseDto | null {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `SELECT c.id, c.order_id as orderId, o.number as orderNumber, c.status, c.subject, c.channel, c.created_at as createdAt, c.updated_at as updatedAt
       FROM support_cases c JOIN orders o ON o.id = c.order_id WHERE c.id = ?`,
    )
    .get(id) as Omit<SupportCaseDto, "messages"> | undefined;
  if (!row) return null;
  const messages = sqlite
    .prepare("SELECT id, author_kind as authorKind, body, created_at as createdAt FROM support_case_messages WHERE case_id = ? ORDER BY id")
    .all(id) as SupportCaseDto["messages"];
  return { ...row, messages };
}

export function createSupportCase(input: {
  orderId: number;
  customerId: number | null;
  token?: string;
  message: string;
  subject?: string;
}): { ok: true; case: SupportCaseDto } | { ok: false; code: string; messages: LangMessages; status: number } {
  const sqlite = getSqlite();
  const order = sqlite
    .prepare("SELECT id, number, customer_id as customerId, public_token as token FROM orders WHERE id = ?")
    .get(input.orderId) as { id: number; number: string; customerId: number | null; token: string } | undefined;
  if (!order) return { ok: false, code: "NOT_FOUND", messages: SUPPORT_NOT_FOUND, status: 404 };
  const owns = (input.customerId && order.customerId === input.customerId) || (input.token && input.token === order.token);
  if (!owns) return { ok: false, code: "NOT_FOUND", messages: SUPPORT_NOT_FOUND, status: 404 };
  const body = input.message.trim().slice(0, 1000);
  if (body.length < 3) return { ok: false, code: "VALIDATION", messages: SUPPORT_MESSAGE, status: 400 };
  const now = nowIso();
  const inserted = sqlite
    .prepare(
      `INSERT INTO support_cases (order_id, customer_id, status, subject, channel, created_at, updated_at)
       VALUES (?, ?, 'open', ?, 'email', ?, ?)`,
    )
    .run(order.id, input.customerId || order.customerId, (input.subject || `Help with ${order.number}`).slice(0, 160), now, now);
  const caseId = Number(inserted.lastInsertRowid);
  sqlite
    .prepare("INSERT INTO support_case_messages (case_id, author_kind, author_id, body, created_at) VALUES (?, 'customer', ?, ?, ?)")
    .run(caseId, input.customerId || order.customerId, body, now);
  const created = caseDto(caseId);
  if (!created) return { ok: false, code: "NOT_FOUND", messages: SUPPORT_NOT_FOUND, status: 404 };
  return { ok: true, case: created };
}

export function listSupportCasesForOrder(orderId: number, customerId: number): SupportCaseDto[] {
  const ids = getSqlite()
    .prepare("SELECT id FROM support_cases WHERE order_id = ? AND customer_id = ? ORDER BY id DESC")
    .all(orderId, customerId) as { id: number }[];
  return ids.map((row) => caseDto(row.id)).filter((row): row is SupportCaseDto => Boolean(row));
}

export function listCustomerSupport(customerId: number): SupportCaseDto[] {
  const ids = getSqlite()
    .prepare("SELECT id FROM support_cases WHERE customer_id = ? ORDER BY id DESC")
    .all(customerId) as { id: number }[];
  return ids.map((row) => caseDto(row.id)).filter((row): row is SupportCaseDto => Boolean(row));
}

export function listAdminSupport(): SupportCaseDto[] {
  const ids = getSqlite().prepare("SELECT id FROM support_cases ORDER BY id DESC LIMIT 200").all() as { id: number }[];
  return ids.map((row) => caseDto(row.id)).filter((row): row is SupportCaseDto => Boolean(row));
}

export function updateSupportCase(input: {
  id: number;
  staffId: number;
  status?: string;
  reply?: string;
}): { ok: true; case: SupportCaseDto } | { ok: false; code: string; messages: LangMessages; status: number } {
  const sqlite = getSqlite();
  const current = caseDto(input.id);
  if (!current) return { ok: false, code: "NOT_FOUND", messages: SUPPORT_NOT_FOUND, status: 404 };
  const now = nowIso();
  const status = input.status === "closed" || input.status === "open" || input.status === "pending" ? input.status : current.status;
  sqlite.prepare("UPDATE support_cases SET status = ?, updated_at = ? WHERE id = ?").run(status, now, input.id);
  const reply = (input.reply || "").trim().slice(0, 1000);
  if (reply) {
    sqlite
      .prepare("INSERT INTO support_case_messages (case_id, author_kind, author_id, body, created_at) VALUES (?, 'staff', ?, ?, ?)")
      .run(input.id, input.staffId, reply, now);
  }
  const updated = caseDto(input.id);
  if (!updated) return { ok: false, code: "NOT_FOUND", messages: SUPPORT_NOT_FOUND, status: 404 };
  return { ok: true, case: updated };
}

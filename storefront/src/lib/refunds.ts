import { getSqlite, nowIso } from "./db";
import { audit } from "./notify";
import type { LangMessages } from "./api-errors";

export const REFUND_OVER_PAID: LangMessages = {
  en: "This refund is more than the amount paid minus earlier refunds.",
  hi: "यह रिफंड भुगतान की गई राशि में से पहले के रिफंड घटाकर बची राशि से अधिक है।",
  hinglish: "Yeh refund paid amount minus pehle ke refunds se zyada hai.",
};

export const REFUND_AMOUNT_INVALID: LangMessages = {
  en: "Enter a refund amount greater than zero.",
  hi: "शून्य से अधिक रिफंड राशि दर्ज करें।",
  hinglish: "Zero se zyada refund amount daalein.",
};

export const REFUND_KEY_REQUIRED: LangMessages = {
  en: "Send an idempotency key so a double submit cannot refund twice.",
  hi: "डबल सबमिट से दो बार रिफंड न हो, इसके लिए आइडेम्पोटेंसी कुंजी भेजें।",
  hinglish: "Double submit se do baar refund na ho, isliye idempotency key bhejein.",
};

type OrderPay = {
  id: number;
  totalPaise: number;
  refundPaise: number;
  paymentMethod: string;
  paymentStatus: string;
  collectedPaise: number | null;
  razorpayPaymentId: string | null;
};

export function paidAmountPaise(order: OrderPay): number {
  if (order.paymentMethod === "razorpay" || order.paymentMethod === "upi") {
    if (["paid", "partially_refunded", "refunded"].includes(order.paymentStatus)) return order.totalPaise;
    return 0;
  }
  if (order.paymentMethod === "cod") {
    if (order.paymentStatus === "paid") return order.collectedPaise ?? order.totalPaise;
    if (order.paymentStatus === "collected") return order.collectedPaise ?? 0;
    return 0;
  }
  if (order.paymentMethod === "khata" && order.paymentStatus === "credit") return order.totalPaise;
  return 0;
}

function loadOrder(orderId: number): OrderPay | undefined {
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  const collected = cols.some((col) => col.name === "cod_collected_paise") ? "cod_collected_paise" : "NULL";
  return sqlite
    .prepare(
      `SELECT id, total_paise as totalPaise, refund_paise as refundPaise, payment_method as paymentMethod,
              payment_status as paymentStatus, ${collected} as collectedPaise, razorpay_payment_id as razorpayPaymentId
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderPay | undefined;
}

export function listRefunds(orderId: number) {
  return getSqlite()
    .prepare(
      `SELECT id, order_id as orderId, amount_paise as amountPaise, reason, status, actor, staff_id as staffId,
              idempotency_key as idempotencyKey, detail, created_at as createdAt
       FROM order_refunds WHERE order_id = ? ORDER BY id`,
    )
    .all(orderId) as {
    id: number;
    orderId: number;
    amountPaise: number;
    reason: string;
    status: string;
    actor: string;
    staffId: number | null;
    idempotencyKey: string;
    detail: string;
    createdAt: string;
  }[];
}

export async function recordRefund(input: {
  orderId: number;
  amountPaise: number;
  reason: string;
  actor: string;
  staffId?: number | null;
  idempotencyKey: string;
}): Promise<
  | { ok: true; replayed: boolean; refundPaise: number; paymentStatus: string; refundId: number }
  | { ok: false; code: string; messages: LangMessages; status: number }
> {
  const key = input.idempotencyKey.trim().slice(0, 80);
  if (!key) return { ok: false, code: "REFUND_KEY_REQUIRED", messages: REFUND_KEY_REQUIRED, status: 400 };
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    return { ok: false, code: "REFUND_AMOUNT_INVALID", messages: REFUND_AMOUNT_INVALID, status: 400 };
  }
  const sqlite = getSqlite();
  const existing = sqlite.prepare("SELECT id, order_id as orderId, amount_paise as amountPaise, status FROM order_refunds WHERE idempotency_key = ?").get(key) as
    | { id: number; orderId: number; amountPaise: number; status: string }
    | undefined;
  if (existing) {
    if (existing.orderId !== input.orderId) {
      return { ok: false, code: "REFUND_KEY_CONFLICT", messages: { en: "That idempotency key was already used on another order.", hi: "यह आइडेम्पोटेंसी कुंजी दूसरे ऑर्डर पर पहले ही उपयोग हो चुकी है।", hinglish: "Yeh idempotency key doosre order par pehle use ho chuki hai." }, status: 409 };
    }
    const order = loadOrder(input.orderId);
    return { ok: true, replayed: true, refundPaise: order?.refundPaise || existing.amountPaise, paymentStatus: order?.paymentStatus || "", refundId: existing.id };
  }
  const order = loadOrder(input.orderId);
  if (!order) return { ok: false, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  const paid = paidAmountPaise(order);
  const already = order.refundPaise;
  if (already + input.amountPaise > paid) {
    return { ok: false, code: "REFUND_OVER_PAID", messages: REFUND_OVER_PAID, status: 409 };
  }
  let detail = "recorded";
  let status = "recorded";
  if (order.paymentMethod === "razorpay" && order.razorpayPaymentId && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    const response = await fetch(`https://api.razorpay.com/v1/payments/${order.razorpayPaymentId}/refund`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64")}`,
        "content-type": "application/json",
        "X-Razorpay-Idempotency": key,
      },
      body: JSON.stringify({ amount: input.amountPaise }),
    });
    if (!response.ok) {
      detail = (await response.text()).slice(0, 180);
      status = "failed";
    } else {
      detail = "razorpay";
      status = "succeeded";
    }
  }
  const now = nowIso();
  const nextRefund = already + (status === "failed" ? 0 : input.amountPaise);
  const paymentStatus = status === "failed" ? order.paymentStatus : nextRefund >= paid && paid > 0 ? "refunded" : "partially_refunded";
  const inserted = sqlite.transaction(() => {
    const again = sqlite.prepare("SELECT id FROM order_refunds WHERE idempotency_key = ?").get(key) as { id: number } | undefined;
    if (again) return again.id;
    const row = sqlite
      .prepare(
        `INSERT INTO order_refunds (order_id, amount_paise, reason, status, actor, staff_id, idempotency_key, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.orderId, input.amountPaise, input.reason.slice(0, 240), status, input.actor.slice(0, 120), input.staffId ?? null, key, detail, now);
    if (status !== "failed") {
      sqlite.prepare("UPDATE orders SET refund_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?").run(nextRefund, paymentStatus, now, input.orderId);
    }
    return Number(row.lastInsertRowid);
  }).immediate();
  audit(input.staffId ?? null, "order.refund", "order", String(input.orderId), `${input.amountPaise} ${status} ${input.reason}`.slice(0, 240));
  if (status !== "failed") {
    try {
      const { adjustCommissionAfterRefund } = require("./kaarigar") as typeof import("./kaarigar");
      adjustCommissionAfterRefund(input.orderId);
    } catch {
      /* kaarigar ledger is additive */
    }
  }
  return { ok: true, replayed: false, refundPaise: nextRefund, paymentStatus, refundId: inserted };
}

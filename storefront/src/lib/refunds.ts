import { getSqlite, nowIso } from "./db";
import { audit } from "./notify";
import type { LangMessages } from "./api-errors";
import { creditWalletRefund, reverseWalletOrderPayment, walletPaidFromOrder } from "./wallet";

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

export const REFUND_WALLET_COPY: LangMessages = {
  en: "added to your Conmart Wallet",
  hi: "आपके कॉनमार्ट वॉलेट में जोड़ दिए गए",
  hinglish: "aapke Conmart Wallet mein add ho gaye",
};

type OrderPay = {
  id: number;
  customerId: number | null;
  totalPaise: number;
  refundPaise: number;
  paymentMethod: string;
  paymentStatus: string;
  collectedPaise: number | null;
  razorpayPaymentId: string | null;
  walletPaidPaise: number;
  isTest: number;
};

export function paidAmountPaise(order: OrderPay): number {
  const walletPaid = Math.max(0, order.walletPaidPaise || 0);
  if (order.paymentMethod === "razorpay" || order.paymentMethod === "upi") {
    if (["paid", "partially_refunded", "refunded"].includes(order.paymentStatus)) return order.totalPaise;
    return walletPaid;
  }
  if (order.paymentMethod === "cod") {
    if (order.paymentStatus === "paid") return Math.max(walletPaid, order.collectedPaise != null ? walletPaid + order.collectedPaise : order.totalPaise);
    if (order.paymentStatus === "collected") return walletPaid + (order.collectedPaise ?? 0);
    return walletPaid;
  }
  if (order.paymentMethod === "khata" && order.paymentStatus === "credit") return order.totalPaise;
  if (order.paymentMethod === "wallet" && ["paid", "partially_refunded", "refunded"].includes(order.paymentStatus)) return order.totalPaise;
  return walletPaid;
}

function loadOrder(orderId: number): OrderPay | undefined {
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  const names = new Set(cols.map((col) => col.name));
  const collected = names.has("cod_collected_paise") ? "cod_collected_paise" : "NULL";
  const wallet = names.has("wallet_paid_paise") ? "COALESCE(wallet_paid_paise, 0)" : "0";
  const test = names.has("is_test") ? "COALESCE(is_test, 0)" : "0";
  return sqlite
    .prepare(
      `SELECT id, customer_id as customerId, total_paise as totalPaise, refund_paise as refundPaise, payment_method as paymentMethod,
              payment_status as paymentStatus, ${collected} as collectedPaise, razorpay_payment_id as razorpayPaymentId,
              ${wallet} as walletPaidPaise, ${test} as isTest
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

export function refundAddedToWalletMessage(amountPaise: number): LangMessages {
  const rupees = (amountPaise / 100).toFixed(amountPaise % 100 === 0 ? 0 : 2);
  return {
    en: `₹${rupees} added to your Conmart Wallet`,
    hi: `₹${rupees} आपके कॉनमार्ट वॉलेट में जोड़ दिए गए`,
    hinglish: `₹${rupees} aapke Conmart Wallet mein add ho gaye`,
  };
}

export function recordRefundSync(input: {
  orderId: number;
  amountPaise: number;
  reason: string;
  actor: string;
  staffId?: number | null;
  idempotencyKey: string;
  returnId?: number | null;
}):
  | { ok: true; replayed: boolean; refundPaise: number; paymentStatus: string; refundId: number; walletCreditedPaise: number; messages: LangMessages }
  | { ok: false; code: string; messages: LangMessages; status: number } {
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
    if (order?.customerId && existing.status !== "failed") {
      creditWalletRefund({
        customerId: order.customerId,
        orderId: input.orderId,
        refundId: existing.id,
        amountPaise: existing.amountPaise,
        idempotencyKey: key,
        note: input.reason,
        createdBy: input.staffId ?? null,
        isTest: Boolean(order.isTest),
        returnId: input.returnId ?? null,
      });
    }
    return {
      ok: true,
      replayed: true,
      refundPaise: order?.refundPaise || existing.amountPaise,
      paymentStatus: order?.paymentStatus || "",
      refundId: existing.id,
      walletCreditedPaise: order?.isTest ? 0 : existing.amountPaise,
      messages: refundAddedToWalletMessage(existing.amountPaise),
    };
  }
  const order = loadOrder(input.orderId);
  if (!order) return { ok: false, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  const paid = paidAmountPaise(order);
  const already = order.refundPaise;
  if (already + input.amountPaise > paid) {
    return { ok: false, code: "REFUND_OVER_PAID", messages: REFUND_OVER_PAID, status: 409 };
  }
  const detail = "wallet";
  const status = "recorded";
  const now = nowIso();
  const nextRefund = already + input.amountPaise;
  const paymentStatus = nextRefund >= paid && paid > 0 ? "refunded" : "partially_refunded";
  const inserted = sqlite.transaction(() => {
    const again = sqlite.prepare("SELECT id FROM order_refunds WHERE idempotency_key = ?").get(key) as { id: number } | undefined;
    if (again) return again.id;
    const row = sqlite
      .prepare(
        `INSERT INTO order_refunds (order_id, amount_paise, reason, status, actor, staff_id, idempotency_key, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.orderId, input.amountPaise, input.reason.slice(0, 240), status, input.actor.slice(0, 120), input.staffId ?? null, key, detail, now);
    sqlite.prepare("UPDATE orders SET refund_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?").run(nextRefund, paymentStatus, now, input.orderId);
    const refundId = Number(row.lastInsertRowid);
    if (order.customerId) {
      const credited = creditWalletRefund({
        customerId: order.customerId,
        orderId: input.orderId,
        refundId,
        amountPaise: input.amountPaise,
        idempotencyKey: key,
        note: input.reason,
        createdBy: input.staffId ?? null,
        isTest: Boolean(order.isTest),
        returnId: input.returnId ?? null,
      });
      if (!credited.ok) throw new Error(credited.messages.en);
    }
    return refundId;
  }).immediate();
  audit(input.staffId ?? null, "order.refund", "order", String(input.orderId), `${input.amountPaise} wallet ${input.reason}`.slice(0, 240));
  try {
    const { adjustCommissionAfterRefund } = require("./kaarigar") as typeof import("./kaarigar");
    adjustCommissionAfterRefund(input.orderId);
  } catch {
    /* kaarigar ledger is additive */
  }
  return {
    ok: true,
    replayed: false,
    refundPaise: nextRefund,
    paymentStatus,
    refundId: inserted,
    walletCreditedPaise: order.isTest || !order.customerId ? 0 : input.amountPaise,
    messages: refundAddedToWalletMessage(input.amountPaise),
  };
}

export async function recordRefund(input: Parameters<typeof recordRefundSync>[0]): Promise<ReturnType<typeof recordRefundSync>> {
  return recordRefundSync(input);
}

/** After cancel: reverse any wallet debit, then credit remaining prepaid/COD-collected cash to the wallet. */
export function settleCancelledOrderMoney(orderId: number, actor: string): void {
  const reversed = reverseWalletOrderPayment(orderId);
  if (!reversed.ok) console.error("wallet reversal failed", reversed.error);
  const order = loadOrder(orderId);
  if (!order) return;
  const walletPaid = walletPaidFromOrder(orderId);
  const paid = paidAmountPaise({ ...order, walletPaidPaise: walletPaid });
  const otherPaid = Math.max(0, paid - walletPaid);
  const already = order.refundPaise;
  const remaining = Math.max(0, otherPaid - already);
  if (remaining <= 0) return;
  recordRefundSync({
    orderId,
    amountPaise: remaining,
    reason: "Order cancelled; prepaid amount credited to Conmart Wallet",
    actor,
    idempotencyKey: `cancel-refund-${orderId}`,
  });
}

import { getSqlite, nowIso } from "./db";
import { audit } from "./notify";
import { getSetting, intSetting } from "./settings";
import { computeEtaState, pincodeEtaMinutes } from "./order-tracking";
import { postWalletEntry, walletBalancePaise } from "./wallet";
import type { LangMessages } from "./api-errors";

export const LATE_FEE_WAIVER_REASON = "late";

export const WAIVER_REASON_REQUIRED: LangMessages = {
  en: "Add a reason for this delivery fee change.",
  hi: "डिलीवरी शुल्क बदलाव का कारण लिखें।",
  hinglish: "Delivery fee change ka reason likhein.",
};

export type WaiverView = {
  deliveryFeeWaivedPaise: number;
  deliveryFeeWaiverReason: string | null;
  deliveryFeeWaivedAt: string | null;
  deliveryFeeOriginalPaise: number;
  billedDeliveryPaise: number;
  promisedEtaAt: string | null;
};

type OrderMoney = {
  id: number;
  customerId: number | null;
  status: string;
  deliveryStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  totalPaise: number;
  deliveryPaise: number;
  walletPaidPaise: number;
  collectedPaise: number | null;
  isTest: number;
  pincode: string;
  cityId: number;
  createdAt: string;
  deliveredAt: string | null;
  promisedEtaAt: string | null;
  waivedPaise: number;
  waiverReason: string;
  waivedAt: string | null;
  originalPaise: number | null;
  walletCreditedPaise: number;
  walletPaidReducedPaise: number;
  reversedAt: string | null;
  finalFeePaise: number | null;
};

function columns(): Set<string> {
  try {
    return new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  } catch {
    return new Set();
  }
}

function ready(): boolean {
  const cols = columns();
  return cols.has("delivery_fee_waived_paise") && cols.has("promised_eta_at");
}

export function lateFeeWaiverEnabled(): boolean {
  return getSetting("late_fee_waiver_enabled") !== "false";
}

export function lateFeeWaiverGraceMin(): number {
  const value = intSetting("late_fee_waiver_grace_min", 0);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function confirmedAt(orderId: number): string | null {
  const row = getSqlite()
    .prepare("SELECT created_at as at FROM order_events WHERE order_id = ? AND status = 'confirmed' ORDER BY id LIMIT 1")
    .get(orderId) as { at: string } | undefined;
  return row?.at || null;
}

/** Same clock as customer etaState: confirmed_at if present, else placed_at, plus pincode ETA minutes. */
export function promisedEtaAtForPlacement(input: { createdAt: string; pincode: string; cityId: number }): string | null {
  const minutes = pincodeEtaMinutes(input.pincode, input.cityId);
  if (!minutes) return null;
  const start = Date.parse(input.createdAt);
  if (!Number.isFinite(start)) return null;
  return new Date(start + minutes * 60_000).toISOString();
}

export function capturePromisedEta(orderId: number): void {
  if (!ready() || !orderId) return;
  const sqlite = getSqlite();
  const row = sqlite
    .prepare("SELECT created_at as createdAt, pincode, city_id as cityId, promised_eta_at as promisedEtaAt FROM orders WHERE id = ?")
    .get(orderId) as { createdAt: string; pincode: string; cityId: number; promisedEtaAt: string | null } | undefined;
  if (!row || row.promisedEtaAt) return;
  const promised = promisedEtaAtForPlacement(row);
  if (!promised) return;
  sqlite.prepare("UPDATE orders SET promised_eta_at = ? WHERE id = ? AND (promised_eta_at IS NULL OR promised_eta_at = '')").run(promised, orderId);
}

function loadOrder(orderId: number): OrderMoney | undefined {
  if (!ready()) return undefined;
  const cols = columns();
  const collected = cols.has("cod_collected_paise") ? "cod_collected_paise" : "NULL";
  const wallet = cols.has("wallet_paid_paise") ? "COALESCE(wallet_paid_paise, 0)" : "0";
  const test = cols.has("is_test") ? "COALESCE(is_test, 0)" : "0";
  const delivered = cols.has("delivered_at") ? "delivered_at" : "NULL";
  const deliveryStatus = cols.has("delivery_status") ? "COALESCE(delivery_status, '')" : "''";
  const finalFee = cols.has("delivery_fee_final_paise") ? "delivery_fee_final_paise" : "NULL";
  return getSqlite()
    .prepare(
      `SELECT id, customer_id as customerId, status, ${deliveryStatus} as deliveryStatus, payment_method as paymentMethod,
              payment_status as paymentStatus, total_paise as totalPaise, delivery_paise as deliveryPaise, ${wallet} as walletPaidPaise,
              ${collected} as collectedPaise, ${test} as isTest, pincode, city_id as cityId, created_at as createdAt, ${delivered} as deliveredAt,
              promised_eta_at as promisedEtaAt, COALESCE(delivery_fee_waived_paise, 0) as waivedPaise,
              COALESCE(delivery_fee_waiver_reason, '') as waiverReason, delivery_fee_waived_at as waivedAt,
              delivery_fee_original_paise as originalPaise, COALESCE(delivery_fee_waiver_wallet_paise, 0) as walletCreditedPaise,
              COALESCE(delivery_fee_waiver_wallet_paid_reduced_paise, 0) as walletPaidReducedPaise,
              delivery_fee_waiver_reversed_at as reversedAt, ${finalFee} as finalFeePaise
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderMoney | undefined;
}

function chargedFeePaise(order: OrderMoney): number {
  if (order.originalPaise != null && order.originalPaise > 0 && order.waivedPaise > 0) return order.originalPaise;
  if (order.finalFeePaise != null && order.finalFeePaise >= 0) return order.finalFeePaise;
  return Math.max(0, order.deliveryPaise || 0);
}

function isDelivered(order: OrderMoney): boolean {
  return order.status.trim().toLowerCase() === "delivered" || order.deliveryStatus.trim().toUpperCase() === "DELIVERED";
}

function isCancelled(order: OrderMoney): boolean {
  return order.status.trim().toLowerCase() === "cancelled" || order.deliveryStatus.trim().toUpperCase() === "CANCELLED";
}

/** Promised due time. Stored promised_eta_at wins. Old orders fall back to the etaState clock, including after delivery. */
export function promisedDueAt(order: {
  id: number;
  status: string;
  deliveryStatus: string;
  createdAt: string;
  pincode: string;
  cityId: number;
  promisedEtaAt?: string | null;
}): number | null {
  const stored = (order.promisedEtaAt || "").trim();
  if (stored) {
    const due = Date.parse(stored);
    return Number.isFinite(due) ? due : null;
  }
  const confirmed = confirmedAt(order.id);
  const live = computeEtaState(
    {
      status: isDelivered({ status: order.status, deliveryStatus: order.deliveryStatus } as OrderMoney) ? "out_for_delivery" : order.status,
      deliveryStatus: isDelivered({ status: order.status, deliveryStatus: order.deliveryStatus } as OrderMoney) ? "OUT_FOR_DELIVERY" : order.deliveryStatus,
      createdAt: order.createdAt,
      confirmedAt: confirmed,
      pincode: order.pincode,
      cityId: order.cityId,
    },
    Date.now(),
  );
  if (live.dueAt) return live.dueAt;
  const minutes = pincodeEtaMinutes(order.pincode, order.cityId);
  if (!minutes) return null;
  const start = Date.parse((confirmed || "").trim() || order.createdAt);
  if (!Number.isFinite(start)) return null;
  return start + minutes * 60_000;
}

export function orderIsLateForWaiver(orderId: number, now = Date.now()): boolean {
  const order = loadOrder(orderId);
  if (!order || isCancelled(order)) return false;
  // Automatic waiver applies only to orders placed after this ships, which store promised_eta_at.
  // Old orders with a null promised ETA stay on the bill they were placed with.
  if (!(order.promisedEtaAt || "").trim()) return false;
  const dueAt = promisedDueAt(order);
  if (dueAt == null) return false;
  const graceMs = lateFeeWaiverGraceMin() * 60_000;
  const deadline = dueAt + graceMs;
  if (isDelivered(order)) {
    const delivered = Date.parse(order.deliveredAt || "") || now;
    return delivered > deadline;
  }
  return now > deadline;
}

/** Late for cancel / late-keep: any active order past its promised ETA or the pincode clock. */
export function orderIsLateForCancel(orderId: number, now = Date.now()): boolean {
  const order = loadOrder(orderId);
  if (!order || isCancelled(order) || isDelivered(order)) return false;
  const dueAt = promisedDueAt(order);
  if (dueAt == null) return false;
  const graceMs = lateFeeWaiverGraceMin() * 60_000;
  return now > dueAt + graceMs;
}

export function waiveFeeForLateKeep(orderId: number): { ok: true; waivedPaise: number; replayed: boolean; walletCreditedPaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  return applyWaiver({
    orderId,
    reason: LATE_FEE_WAIVER_REASON,
    note: "Customer kept a late order",
    staffId: null,
    requireLate: false,
  });
}

function paidAlreadyPaise(order: OrderMoney): number {
  const walletPaid = Math.max(0, order.walletPaidPaise || 0);
  if (order.paymentMethod === "razorpay" || order.paymentMethod === "upi" || order.paymentMethod === "wallet") {
    if (["paid", "partially_refunded", "refunded"].includes(order.paymentStatus)) return order.totalPaise;
    return walletPaid;
  }
  if (order.paymentMethod === "cod") {
    if (order.paymentStatus === "paid") {
      return Math.max(walletPaid, order.collectedPaise != null ? walletPaid + order.collectedPaise : order.totalPaise);
    }
    if (order.paymentStatus === "collected") return walletPaid + (order.collectedPaise ?? 0);
    return walletPaid;
  }
  // Khata is reduced on the customer balance separately. Only wallet money already taken is "paid" here.
  if (order.paymentMethod === "khata") return walletPaid;
  return walletPaid;
}

function inTx<T>(fn: () => T): T {
  const sqlite = getSqlite();
  if (sqlite.inTransaction) return fn();
  return sqlite.transaction(fn).immediate();
}

function recordAdjustment(input: {
  orderId: number;
  kind: "waive" | "reverse";
  amountPaise: number;
  reason: string;
  note: string;
  staffId: number | null;
  walletCreditedPaise: number;
  walletPaidReducedPaise: number;
  previousTotalPaise: number;
  nextTotalPaise: number;
}): void {
  getSqlite()
    .prepare(
      `INSERT INTO delivery_fee_adjustments
        (order_id, kind, amount_paise, reason, note, staff_id, wallet_credited_paise, wallet_paid_reduced_paise, previous_total_paise, next_total_paise, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.orderId,
      input.kind,
      input.amountPaise,
      input.reason.slice(0, 120),
      input.note.slice(0, 240),
      input.staffId,
      input.walletCreditedPaise,
      input.walletPaidReducedPaise,
      input.previousTotalPaise,
      input.nextTotalPaise,
      nowIso(),
    );
}

export function waiverView(orderId: number): WaiverView {
  const empty: WaiverView = {
    deliveryFeeWaivedPaise: 0,
    deliveryFeeWaiverReason: null,
    deliveryFeeWaivedAt: null,
    deliveryFeeOriginalPaise: 0,
    billedDeliveryPaise: 0,
    promisedEtaAt: null,
  };
  const order = loadOrder(orderId);
  if (!order) return empty;
  const original = chargedFeePaise(order);
  const waived = Math.max(0, order.waivedPaise || 0);
  return {
    deliveryFeeWaivedPaise: waived,
    deliveryFeeWaiverReason: waived > 0 ? order.waiverReason || null : null,
    deliveryFeeWaivedAt: waived > 0 ? order.waivedAt : null,
    deliveryFeeOriginalPaise: original,
    billedDeliveryPaise: Math.max(0, original - waived),
    promisedEtaAt: order.promisedEtaAt,
  };
}

export function waiverApiFields(orderId: number): {
  deliveryFeeWaivedPaise: number;
  deliveryFeeWaiverReason: string | null;
  deliveryFeeWaivedAt: string | null;
} {
  maybeEvaluateLateFee(orderId);
  const view = waiverView(orderId);
  return {
    deliveryFeeWaivedPaise: view.deliveryFeeWaivedPaise,
    deliveryFeeWaiverReason: view.deliveryFeeWaiverReason,
    deliveryFeeWaivedAt: view.deliveryFeeWaivedAt,
  };
}

function applyWaiver(input: {
  orderId: number;
  reason: string;
  note: string;
  staffId: number | null;
  requireLate: boolean;
  now?: number;
}): { ok: true; waivedPaise: number; replayed: boolean; walletCreditedPaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  if (!ready()) return { ok: false, code: "unavailable", messages: { en: "Delivery fee waiver is not available.", hi: "डिलीवरी शुल्क माफी उपलब्ध नहीं है।", hinglish: "Delivery fee waiver available nahi hai." }, status: 409 };
  return inTx(() => {
    const order = loadOrder(input.orderId);
    if (!order) return { ok: false as const, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
    if (order.isTest) return { ok: true as const, waivedPaise: 0, replayed: false, walletCreditedPaise: 0 };
    if (isCancelled(order)) return { ok: false as const, code: "cancelled", messages: { en: "A cancelled order cannot have its delivery fee waived.", hi: "रद्द ऑर्डर का डिलीवरी शुल्क माफ नहीं होता।", hinglish: "Cancelled order ka delivery fee waive nahi hota." }, status: 409 };
    if (order.waivedPaise > 0) return { ok: true as const, waivedPaise: order.waivedPaise, replayed: true, walletCreditedPaise: order.walletCreditedPaise };
    if (input.requireLate) {
      if (!lateFeeWaiverEnabled()) return { ok: true as const, waivedPaise: 0, replayed: false, walletCreditedPaise: 0 };
      if (order.reversedAt) return { ok: true as const, waivedPaise: 0, replayed: false, walletCreditedPaise: 0 };
      if (!orderIsLateForWaiver(order.id, input.now ?? Date.now())) return { ok: true as const, waivedPaise: 0, replayed: false, walletCreditedPaise: 0 };
    }
    const fee = chargedFeePaise(order);
    if (fee <= 0) return { ok: true as const, waivedPaise: 0, replayed: false, walletCreditedPaise: 0 };
    const waive = Math.min(fee, Math.max(0, order.totalPaise));
    if (waive <= 0) return { ok: true as const, waivedPaise: 0, replayed: false, walletCreditedPaise: 0 };

    const paid = paidAlreadyPaise(order);
    const nextTotal = Math.max(0, order.totalPaise - waive);
    const overpay = Math.max(0, paid - nextTotal);
    const walletPaid = Math.max(0, order.walletPaidPaise || 0);
    const walletPaidReduced = Math.min(walletPaid, Math.max(0, walletPaid - nextTotal));
    const prepaidCredit = Math.max(0, overpay - walletPaidReduced);
    let walletCredited = 0;
    const stamp = nowIso();

    if (order.customerId && walletPaidReduced > 0) {
      const posted = postWalletEntry({
        customerId: order.customerId,
        type: "credit",
        amountPaise: walletPaidReduced,
        reason: "late_delivery_fee_refund",
        orderId: order.id,
        note: "Delivery fee waived; wallet payment returned",
        createdBy: input.staffId,
        idempotencyKey: `late-fee-wallet-paid-${order.id}-${stamp}`.slice(0, 120),
      });
      if (!posted.ok) return { ok: false as const, code: posted.code, messages: posted.messages, status: posted.status };
      walletCredited += walletPaidReduced;
    }
    if (order.customerId && prepaidCredit > 0 && !order.isTest) {
      const posted = postWalletEntry({
        customerId: order.customerId,
        type: "credit",
        amountPaise: prepaidCredit,
        reason: "late_delivery_fee_refund",
        orderId: order.id,
        note: input.reason === LATE_FEE_WAIVER_REASON ? "Late delivery fee refund" : `Delivery fee waived: ${input.reason}`,
        createdBy: input.staffId,
        idempotencyKey: `late-delivery-fee-refund-${order.id}-${stamp}`.slice(0, 120),
      });
      if (!posted.ok) return { ok: false as const, code: posted.code, messages: posted.messages, status: posted.status };
      walletCredited += prepaidCredit;
    }

    if (order.paymentMethod === "khata" && order.customerId && order.paymentStatus === "credit") {
      const account = getSqlite().prepare("SELECT khata_balance_paise as balance FROM customers WHERE id = ?").get(order.customerId) as { balance: number } | undefined;
      if (account) {
        getSqlite()
          .prepare("UPDATE customers SET khata_balance_paise = ? WHERE id = ?")
          .run(Math.max(0, (account.balance || 0) - waive), order.customerId);
      }
    }

    const nextWalletPaid = Math.max(0, walletPaid - walletPaidReduced);
    getSqlite()
      .prepare(
        `UPDATE orders SET total_paise = ?, wallet_paid_paise = ?, delivery_fee_waived_paise = ?, delivery_fee_waiver_reason = ?,
           delivery_fee_waived_at = ?, delivery_fee_original_paise = ?, delivery_fee_waiver_wallet_paise = ?,
           delivery_fee_waiver_wallet_paid_reduced_paise = ?, delivery_fee_waiver_reversed_at = NULL, updated_at = ?
         WHERE id = ? AND COALESCE(delivery_fee_waived_paise, 0) = 0`,
      )
      .run(nextTotal, nextWalletPaid, waive, input.reason.slice(0, 80), stamp, fee, walletCredited, walletPaidReduced, stamp, order.id);

    recordAdjustment({
      orderId: order.id,
      kind: "waive",
      amountPaise: waive,
      reason: input.reason,
      note: input.note,
      staffId: input.staffId,
      walletCreditedPaise: walletCredited,
      walletPaidReducedPaise: walletPaidReduced,
      previousTotalPaise: order.totalPaise,
      nextTotalPaise: nextTotal,
    });
    audit(input.staffId, "order.delivery_fee_waive", "order", String(order.id), `${waive} ${input.reason} ${input.note}`.trim());
    return { ok: true as const, waivedPaise: waive, replayed: false, walletCreditedPaise: walletCredited };
  });
}

export function maybeEvaluateLateFee(orderId: number, now = Date.now()): void {
  try {
    if (!orderId || !ready()) return;
    applyWaiver({ orderId, reason: LATE_FEE_WAIVER_REASON, note: "Automatic late delivery fee waiver", staffId: null, requireLate: true, now });
  } catch (error) {
    console.error("late fee waiver", error instanceof Error ? error.message : "error");
  }
}

export function waiveDeliveryFeeManual(input: {
  orderId: number;
  reason: string;
  staffId: number;
}): { ok: true; waivedPaise: number; replayed: boolean; walletCreditedPaise: number; view: WaiverView } | { ok: false; code: string; messages: LangMessages; status: number } {
  const reason = input.reason.trim();
  if (!reason) return { ok: false, code: "WAIVER_REASON_REQUIRED", messages: WAIVER_REASON_REQUIRED, status: 400 };
  const result = applyWaiver({
    orderId: input.orderId,
    reason: reason.slice(0, 80),
    note: reason,
    staffId: input.staffId,
    requireLate: false,
  });
  if (!result.ok) return result;
  return { ...result, view: waiverView(input.orderId) };
}

export function reverseDeliveryFeeWaiver(input: {
  orderId: number;
  reason: string;
  staffId: number;
}): { ok: true; reversedPaise: number; view: WaiverView } | { ok: false; code: string; messages: LangMessages; status: number } {
  const reason = input.reason.trim();
  if (!reason) return { ok: false, code: "WAIVER_REASON_REQUIRED", messages: WAIVER_REASON_REQUIRED, status: 400 };
  if (!ready()) return { ok: false, code: "unavailable", messages: { en: "Delivery fee waiver is not available.", hi: "डिलीवरी शुल्क माफी उपलब्ध नहीं है।", hinglish: "Delivery fee waiver available nahi hai." }, status: 409 };
  return inTx(() => {
    const order = loadOrder(input.orderId);
    if (!order) return { ok: false as const, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
    if (order.waivedPaise <= 0) {
      return { ok: false as const, code: "not_waived", messages: { en: "This order has no delivery fee waiver to reverse.", hi: "इस ऑर्डर पर डिलीवरी शुल्क माफी नहीं है।", hinglish: "Is order par delivery fee waiver nahi hai." }, status: 409 };
    }
    const credited = Math.max(0, order.walletCreditedPaise || 0);
    if (order.customerId && credited > 0 && !order.isTest) {
      if (walletBalancePaise(order.customerId) < credited) {
        return {
          ok: false as const,
          code: "WALLET_INSUFFICIENT",
          messages: {
            en: "The customer has already spent the waived delivery fee credit. Reverse is blocked until the wallet covers it.",
            hi: "ग्राहक माफ किए गए डिलीवरी शुल्क का क्रेडिट खर्च कर चुका है। वॉलेट में राशि होने तक वापसी नहीं होगी।",
            hinglish: "Customer waived delivery fee credit kharch kar chuka hai. Wallet mein amount hone tak reverse nahi hoga.",
          },
          status: 409,
        };
      }
      const posted = postWalletEntry({
        customerId: order.customerId,
        type: "debit",
        amountPaise: credited,
        reason: "reversal",
        orderId: order.id,
        note: `Delivery fee waiver reversed: ${reason}`.slice(0, 240),
        createdBy: input.staffId,
        idempotencyKey: `late-fee-waiver-reverse-${order.id}-${order.waivedAt || nowIso()}`.slice(0, 120),
      });
      if (!posted.ok) return { ok: false as const, code: posted.code, messages: posted.messages, status: posted.status };
    }
    const restoredWalletPaid = Math.max(0, order.walletPaidPaise || 0) + Math.max(0, order.walletPaidReducedPaise || 0);
    const nextTotal = order.totalPaise + order.waivedPaise;
    if (order.paymentMethod === "khata" && order.customerId && order.paymentStatus === "credit") {
      const account = getSqlite().prepare("SELECT khata_balance_paise as balance FROM customers WHERE id = ?").get(order.customerId) as { balance: number } | undefined;
      if (account) {
        getSqlite()
          .prepare("UPDATE customers SET khata_balance_paise = ? WHERE id = ?")
          .run((account.balance || 0) + order.waivedPaise, order.customerId);
      }
    }
    const stamp = nowIso();
    getSqlite()
      .prepare(
        `UPDATE orders SET total_paise = ?, wallet_paid_paise = ?, delivery_fee_waived_paise = 0, delivery_fee_waiver_reason = '',
           delivery_fee_waived_at = NULL, delivery_fee_waiver_wallet_paise = 0, delivery_fee_waiver_wallet_paid_reduced_paise = 0,
           delivery_fee_waiver_reversed_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextTotal, restoredWalletPaid, stamp, stamp, order.id);
    recordAdjustment({
      orderId: order.id,
      kind: "reverse",
      amountPaise: order.waivedPaise,
      reason,
      note: reason,
      staffId: input.staffId,
      walletCreditedPaise: 0,
      walletPaidReducedPaise: 0,
      previousTotalPaise: order.totalPaise,
      nextTotalPaise: nextTotal,
    });
    audit(input.staffId, "order.delivery_fee_waiver_reverse", "order", String(order.id), reason.slice(0, 240));
    return { ok: true as const, reversedPaise: order.waivedPaise, view: waiverView(order.id) };
  });
}

export function listFeeAdjustments(orderId: number) {
  if (!ready()) return [];
  try {
    return getSqlite()
      .prepare(
        `SELECT id, kind, amount_paise as amountPaise, reason, note, staff_id as staffId, wallet_credited_paise as walletCreditedPaise,
                previous_total_paise as previousTotalPaise, next_total_paise as nextTotalPaise, created_at as createdAt
         FROM delivery_fee_adjustments WHERE order_id = ? ORDER BY id`,
      )
      .all(orderId) as {
      id: number;
      kind: string;
      amountPaise: number;
      reason: string;
      note: string;
      staffId: number | null;
      walletCreditedPaise: number;
      previousTotalPaise: number;
      nextTotalPaise: number;
      createdAt: string;
    }[];
  } catch {
    return [];
  }
}

export function waivedFeeReport(range: { from: string; to: string; cityId?: number; storeId?: number }) {
  if (!ready()) return { waivedPaise: 0, waivedCount: 0, originalDeliveryPaise: 0 };
  const from = `${range.from}T00:00:00.000Z`;
  const to = `${range.to}T23:59:59.999Z`;
  const cityId = range.cityId || 0;
  const storeId = range.storeId || 0;
  const row = getSqlite()
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(delivery_fee_waived_paise, 0)), 0) as waivedPaise,
              COALESCE(SUM(CASE WHEN COALESCE(delivery_fee_waived_paise, 0) > 0 THEN 1 ELSE 0 END), 0) as waivedCount,
              COALESCE(SUM(COALESCE(delivery_fee_original_paise, delivery_paise)), 0) as originalDeliveryPaise
       FROM orders
       WHERE COALESCE(is_test, 0) = 0 AND status != 'cancelled' AND created_at >= ? AND created_at <= ?
         AND (? = 0 OR city_id = ?) AND (? = 0 OR store_id = ?)`,
    )
    .get(from, to, cityId, cityId, storeId, storeId) as { waivedPaise: number; waivedCount: number; originalDeliveryPaise: number };
  return row;
}

export function sweepLateFeeWaivers(now = Date.now()): number {
  if (!ready() || !lateFeeWaiverEnabled()) return 0;
  const rows = getSqlite()
    .prepare(
      `SELECT id FROM orders
       WHERE COALESCE(is_test, 0) = 0
         AND status != 'cancelled'
         AND COALESCE(delivery_status, '') != 'CANCELLED'
         AND COALESCE(delivery_fee_waived_paise, 0) = 0
         AND COALESCE(delivery_fee_waiver_reversed_at, '') = ''
         AND promised_eta_at IS NOT NULL AND TRIM(promised_eta_at) != ''
         AND COALESCE(delivery_paise, 0) > 0
       ORDER BY id DESC LIMIT 400`,
    )
    .all() as { id: number }[];
  let waived = 0;
  for (const row of rows) {
    const before = loadOrder(row.id)?.waivedPaise || 0;
    maybeEvaluateLateFee(row.id, now);
    const after = loadOrder(row.id)?.waivedPaise || 0;
    if (after > before) waived += 1;
  }
  return waived;
}

export function lateWaiverChatNote(orderId: number, lang: "en" | "hi" | "hinglish"): string {
  maybeEvaluateLateFee(orderId);
  const view = waiverView(orderId);
  if (view.deliveryFeeWaivedPaise <= 0 || view.deliveryFeeWaiverReason !== LATE_FEE_WAIVER_REASON) return "";
  if (lang === "hi") return " माफ़ कीजिए, डिलीवरी में देरी हुई। डिलीवरी शुल्क माफ कर दिया गया है।";
  if (lang === "hinglish") return " Sorry, delivery late hui. Delivery fee waive kar di gayi hai.";
  return " Sorry your order is late. The delivery fee has been waived.";
}

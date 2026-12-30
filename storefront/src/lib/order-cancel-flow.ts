import { getSqlite, nowIso } from "./db";
import { cancelOrderRecord } from "./admin-phase1";
import { getSetting, intSetting } from "./settings";
import { orderIsLateForCancel, waiveFeeForLateKeep, waiverView } from "./late-fee-waiver";
import { lookupPin } from "./read";
import { deliveryFeeEngineOn, quoteCheckoutFee } from "./delivery-fee";
import { startWarehouseReturn } from "./ops/returns";
import { scheduleRiderHooterStart, scheduleStaffHooterStart } from "./fcm-hooter";
import { paidAmountPaise } from "./refunds";
import type { LangMessages } from "./api-errors";
import type { UiLang } from "./i18n";

export const CANCEL_REASON_CODES = [
  "late",
  "wrong_item",
  "plan_change",
  "cheaper",
  "wrong_address",
  "other",
  "wrong_material",
  "wrong_location",
] as const;

export const CANCEL_REASON_CHIPS = ["late", "wrong_item", "plan_change", "cheaper", "wrong_address", "other"] as const;

export function canonicalCancelReason(code: string): CancelReasonCode | null {
  const raw = code.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (raw === "wrong_material") return "wrong_item";
  if (raw === "wrong_location") return "wrong_address";
  return (CANCEL_REASON_CODES as readonly string[]).includes(raw) ? (raw as CancelReasonCode) : null;
}

export function isWrongMaterialReason(code: string): boolean {
  return code === "wrong_item" || code === "wrong_material";
}

export function isWrongAddressReason(code: string): boolean {
  return code === "wrong_address" || code === "wrong_location";
}

export type CancelReasonCode = (typeof CANCEL_REASON_CODES)[number];

export const CANCEL_REASON_REQUIRED: LangMessages = {
  en: "Choose a cancel reason.",
  hi: "रद्द करने का कारण चुनें।",
  hinglish: "Cancel ka reason choose karo.",
};

export const CANCEL_OTHER_TEXT_REQUIRED: LangMessages = {
  en: "Write the other reason.",
  hi: "दूसरा कारण लिखें।",
  hinglish: "Other reason likho.",
};

export const CANCEL_NOT_ALLOWED: LangMessages = {
  en: "This order can no longer be cancelled.",
  hi: "यह ऑर्डर अब रद्द नहीं किया जा सकता।",
  hinglish: "Yeh order ab cancel nahi ho sakta.",
};

export const CANCEL_DISABLED: LangMessages = {
  en: "Customer cancel is switched off.",
  hi: "ग्राहक द्वारा रद्द करना बंद है।",
  hinglish: "Customer cancel band hai.",
};

type OrderRow = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  customerId: number | null;
  paymentMethod: string;
  paymentStatus: string;
  totalPaise: number;
  walletPaidPaise: number;
  deliveryPaise: number;
  cityId: number;
  storeId: number | null;
  pincode: string;
  addressLine: string;
  area: string;
  landmark: string;
  handedOverAt: string | null;
  promisedEtaAt: string | null;
  riderId: number | null;
  isTest: number;
  collectedPaise: number | null;
  refundPaise: number;
};

function cols(): Set<string> {
  try {
    return new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  } catch {
    return new Set();
  }
}

function loadOrder(orderId: number): OrderRow | undefined {
  const names = cols();
  const handed = names.has("handed_over_at") ? "handed_over_at" : "NULL";
  const promised = names.has("promised_eta_at") ? "promised_eta_at" : "NULL";
  const wallet = names.has("wallet_paid_paise") ? "COALESCE(wallet_paid_paise, 0)" : "0";
  const collected = names.has("cod_collected_paise") ? "cod_collected_paise" : "NULL";
  const test = names.has("is_test") ? "COALESCE(is_test, 0)" : "0";
  return getSqlite()
    .prepare(
      `SELECT id, number, status, COALESCE(delivery_status, '') as deliveryStatus, customer_id as customerId,
              payment_method as paymentMethod, payment_status as paymentStatus, total_paise as totalPaise,
              ${wallet} as walletPaidPaise, delivery_paise as deliveryPaise, city_id as cityId, store_id as storeId,
              pincode, address_line as addressLine, COALESCE(area, '') as area, COALESCE(landmark, '') as landmark,
              ${handed} as handedOverAt, ${promised} as promisedEtaAt, delivery_rider_id as riderId,
              ${test} as isTest, ${collected} as collectedPaise, COALESCE(refund_paise, 0) as refundPaise
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as OrderRow | undefined;
}

export function orderIsLate(orderId: number, now = Date.now()): boolean {
  const order = loadOrder(orderId);
  if (!order) return false;
  if (order.status === "cancelled" || order.status === "delivered") return false;
  if (["DELIVERED", "CANCELLED", "FAILED"].includes(order.deliveryStatus.toUpperCase())) return false;
  return orderIsLateForCancel(orderId, now);
}

export function orderHandedOver(orderId: number): boolean {
  const order = loadOrder(orderId);
  if (!order) return false;
  if (order.handedOverAt) return true;
  return ["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(order.deliveryStatus.toUpperCase());
}

export function orderWithRider(orderId: number): boolean {
  const order = loadOrder(orderId);
  if (!order) return false;
  if (order.handedOverAt) return true;
  return ["PICKED_UP", "OUT_FOR_DELIVERY"].includes(order.deliveryStatus.toUpperCase());
}

export function dispatchedOnTime(orderId: number): boolean {
  const order = loadOrder(orderId);
  if (!order || order.status === "cancelled" || order.status === "delivered") return false;
  if (["DELIVERED", "CANCELLED", "FAILED"].includes(order.deliveryStatus.toUpperCase())) return false;
  return orderHandedOver(orderId) && !orderIsLate(orderId);
}

export function customerCanCancel(orderId: number): boolean {
  if (getSetting("customer_cancel_before_handover") !== "true") return false;
  const order = loadOrder(orderId);
  if (!order || order.status === "cancelled" || order.status === "delivered") return false;
  if (["DELIVERED", "CANCELLED", "FAILED"].includes(order.deliveryStatus.toUpperCase())) return false;
  if (orderIsLate(orderId)) return true;
  return !orderHandedOver(orderId);
}

export function customerCanOpenCancelSheet(orderId: number): boolean {
  const order = loadOrder(orderId);
  if (!order || order.status === "cancelled" || order.status === "delivered") return false;
  if (["DELIVERED", "CANCELLED", "FAILED"].includes(order.deliveryStatus.toUpperCase())) return false;
  if (customerCanCancel(orderId)) return true;
  return dispatchedOnTime(orderId);
}

export function cancelReasonChips(lang: UiLang = "hinglish") {
  const labels: Record<CancelReasonCode, LangMessages> = {
    late: { en: "It got late", hi: "लेट हो गया", hinglish: "Late ho gaya" },
    wrong_item: { en: "Wrong material/quantity", hi: "गलत मटेरियल या मात्रा", hinglish: "Galat material/quantity" },
    plan_change: { en: "Plan changed", hi: "प्लान बदल गया", hinglish: "Plan change" },
    cheaper: { en: "Found it cheaper", hi: "सस्ता मिल गया", hinglish: "Sasta mil gaya" },
    wrong_address: { en: "Wrong address", hi: "पता गलत", hinglish: "Address galat" },
    other: { en: "Other (write)", hi: "अन्य (लिखें)", hinglish: "Other (likho)" },
    wrong_material: { en: "Wrong material/quantity", hi: "गलत मटेरियल या मात्रा", hinglish: "Galat material/quantity" },
    wrong_location: { en: "Wrong address", hi: "पता गलत", hinglish: "Address galat" },
  };
  return CANCEL_REASON_CHIPS.map((code) => ({ code, label: labels[code][lang] || labels[code].hinglish }));
}

export function parseCancelReason(input: { reasonCode?: string; reason?: string; reasonText?: string; comment?: string }):
  | { ok: true; reasonCode: CancelReasonCode; reasonText: string; comment: string }
  | { ok: false; code: string; messages: LangMessages; status: number } {
  const rawCode = String(input.reasonCode || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const legacy = String(input.reason || "").trim();
  let reasonCode = canonicalCancelReason(rawCode);
  if (!reasonCode && legacy) {
    reasonCode = canonicalCancelReason(legacy) || "other";
  }
  if (!reasonCode) return { ok: false, code: "CANCEL_REASON_REQUIRED", messages: CANCEL_REASON_REQUIRED, status: 400 };
  const reasonText = String(input.reasonText || (reasonCode === "other" ? legacy : "") || "").trim().slice(0, 300);
  if (reasonCode === "other" && !reasonText) return { ok: false, code: "CANCEL_OTHER_TEXT_REQUIRED", messages: CANCEL_OTHER_TEXT_REQUIRED, status: 400 };
  return { ok: true, reasonCode, reasonText, comment: String(input.comment || "").trim().slice(0, 300) };
}

function storeReason(orderId: number, reasonCode: string, reasonText: string, comment: string) {
  const names = cols();
  if (!names.has("cancel_reason_code")) return;
  getSqlite()
    .prepare(`UPDATE orders SET cancel_reason_code = ?, cancel_reason_text = ?, cancel_comment = ? WHERE id = ?`)
    .run(reasonCode, reasonText, comment, orderId);
}

function recordRequest(input: {
  orderId: number;
  reasonCode: string;
  reasonText: string;
  comment: string;
  outcome: string;
  guidance: string;
  riderFeePaise?: number;
}) {
  try {
    getSqlite()
      .prepare(
        `INSERT INTO order_cancel_requests (order_id, reason_code, reason_text, comment, outcome, guidance, rider_fee_paise, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.orderId, input.reasonCode, input.reasonText, input.comment, input.outcome, input.guidance.slice(0, 500), input.riderFeePaise || 0, nowIso());
  } catch {
    /* table is additive */
  }
}

function refundPreview(order: OrderRow) {
  const paid = paidAmountPaise({
    id: order.id,
    customerId: order.customerId,
    totalPaise: order.totalPaise,
    refundPaise: order.refundPaise,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    collectedPaise: order.collectedPaise,
    razorpayPaymentId: null,
    walletPaidPaise: order.walletPaidPaise,
    isTest: order.isTest,
  });
  const walletCreditPaise = order.paymentMethod === "cod" && order.paymentStatus !== "paid" && order.paymentStatus !== "collected" ? Math.max(0, order.walletPaidPaise) : paid;
  const codCollectPaise = order.paymentMethod === "cod" ? 0 : 0;
  return { walletCreditPaise: Math.max(0, walletCreditPaise), codCollectPaise, paymentMethod: order.paymentMethod };
}

export function cancelPreview(orderId: number, lang: UiLang = "hinglish") {
  const order = loadOrder(orderId);
  if (!order) return null;
  const late = orderIsLate(orderId);
  const money = refundPreview(order);
  const note =
    order.paymentMethod === "cod" && money.walletCreditPaise <= 0
      ? lang === "hi"
        ? "COD: कुछ कलेक्ट नहीं होगा।"
        : lang === "en"
          ? "COD: nothing will be collected."
          : "COD: kuch collect nahi hoga."
      : lang === "hi"
        ? `₹${Math.round(money.walletCreditPaise / 100)} कॉनमार्ट वॉलेट में जुड़ेंगे। बैंक में नहीं जाएँगे।`
        : lang === "en"
          ? `₹${Math.round(money.walletCreditPaise / 100)} will be credited to your Conmart Wallet, not the bank.`
          : `₹${Math.round(money.walletCreditPaise / 100)} Conmart Wallet mein credit honge. Bank mein nahi jayenge.`;
  return {
    late,
    canCancel: customerCanCancel(orderId),
    canOpenCancelSheet: customerCanOpenCancelSheet(orderId),
    dispatchedOnTime: dispatchedOnTime(orderId),
    reasons: cancelReasonChips(lang),
    walletCreditPaise: money.walletCreditPaise,
    codCollectPaise: money.codCollectPaise,
    paymentMethod: order.paymentMethod,
    confirmNote: note,
    apology: late
      ? lang === "hi"
        ? `${order.number} में देरी के लिए माफ़ कीजिए।`
        : lang === "en"
          ? `Sorry for the delay on ${order.number}.`
          : `${order.number} delay ke liye sorry.`
      : "",
    exchangeFeePaise: extraTripFeePaise(order, "exchange"),
    addressChangeFeePaise: extraTripFeePaise(order, "address"),
  };
}

export function extraTripFeePaise(order: { cityId: number; pincode: string; deliveryPaise: number }, kind: "exchange" | "address", nextPincode?: string): number {
  const settingKey = kind === "exchange" ? "exchange_rider_fee_paise" : "address_change_rider_fee_paise";
  const flat = Math.max(0, intSetting(settingKey, 4900) || 4900);
  if (!deliveryFeeEngineOn(order.cityId)) return flat;
  const pin = lookupPin(nextPincode || order.pincode);
  const quoted = quoteCheckoutFee({
    cityId: order.cityId,
    pincode: pin.status === "ok" ? pin.code : order.pincode,
    lines: [],
    flatBasePaise: flat,
  });
  if (!quoted.ok) return flat;
  return Math.max(0, quoted.deliveryPaise || flat);
}

function markReturnToWarehouse(orderId: number) {
  const names = cols();
  if (!names.has("return_to_warehouse")) return;
  getSqlite()
    .prepare(`UPDATE orders SET return_to_warehouse = 1, return_to_warehouse_status = 'pending', updated_at = ? WHERE id = ?`)
    .run(nowIso(), orderId);
  try {
    startWarehouseReturn(orderId, "late_cancel");
  } catch (error) {
    console.error("return to warehouse", error instanceof Error ? error.message : "error");
  }
}

function alertRiderAndOps(order: OrderRow) {
  if (order.riderId) scheduleRiderHooterStart(order.id, order.riderId);
  scheduleStaffHooterStart(order.id);
}

export function keepLateOrder(orderId: number): { ok: true; waivedPaise: number; replayed: boolean; walletCreditedPaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  const order = loadOrder(orderId);
  if (!order) return { ok: false, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  if (order.status === "cancelled" || order.deliveryStatus.toUpperCase() === "CANCELLED") {
    return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
  }
  if (!orderIsLate(orderId)) {
    return { ok: false, code: "NOT_LATE", messages: { en: "This order is not late.", hi: "यह ऑर्डर लेट नहीं है।", hinglish: "Yeh order late nahi hai." }, status: 409 };
  }
  const before = waiverView(orderId);
  const waived = waiveFeeForLateKeep(orderId);
  if (!waived.ok) return waived;
  const view = waiverView(orderId);
  return { ok: true, waivedPaise: view.deliveryFeeWaivedPaise, replayed: before.deliveryFeeWaivedPaise > 0 || waived.replayed, walletCreditedPaise: waived.walletCreditedPaise };
}

function guidanceFor(reasonCode: CancelReasonCode, lang: UiLang, feePaise: number): LangMessages {
  const fee = `₹${Math.round(feePaise / 100)}`;
  if (isWrongMaterialReason(reasonCode)) {
    return {
      en: `Please accept this delivery. We will send the correct material tomorrow. An extra rider fee of ${fee} applies for the extra trip. The wrong material is picked up when the replacement is delivered.`,
      hi: `कृपया यह डिलीवरी ले लें। सही मटेरियल कल भेजेंगे। अतिरिक्त ट्रिप के लिए राइडर शुल्क ${fee} लगेगा। गलत मटेरियल रिप्लेसमेंट डिलीवरी पर पिकअप होगा।`,
      hinglish: `Yeh delivery accept kar lo. Sahi material kal bhejenge. Extra trip ke liye rider fee ${fee} lagegi. Galat material replacement delivery par pickup hoga.`,
    };
  }
  if (isWrongAddressReason(reasonCode)) {
    return {
      en: `The order is not cancelled. Enter a corrected Lucknow address. An extra rider fee of ${fee} applies for the extra trip.`,
      hi: `ऑर्डर रद्द नहीं होगा। लखनऊ का सही पता लिखें। अतिरिक्त ट्रिप के लिए राइडर शुल्क ${fee} लगेगा।`,
      hinglish: `Order cancel nahi hoga. Lucknow ka sahi address likho. Extra trip ke liye rider fee ${fee} lagegi.`,
    };
  }
  return {
    en: "This order is already on the way, so it cannot be cancelled. Open Need help if you want the team to check.",
    hi: "यह ऑर्डर पहले से रास्ते में है, इसलिए रद्द नहीं हो सकता। टीम से जाँच के लिए Need help खोलें।",
    hinglish: "Yeh order pehle se raaste mein hai, isliye cancel nahi ho sakta. Team se check ke liye Need help kholo.",
  };
}

export function confirmExchange(orderId: number, actor: string, reason: { reasonCode: CancelReasonCode; reasonText: string; comment: string }) {
  const order = loadOrder(orderId);
  if (!order) return { ok: false as const, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  if (!dispatchedOnTime(orderId)) return { ok: false as const, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
  const fee = extraTripFeePaise(order, "exchange");
  const existing = getSqlite().prepare(`SELECT id FROM order_exchanges WHERE order_id = ? AND status = 'open'`).get(orderId) as { id: number } | undefined;
  if (existing) return { ok: true as const, replayed: true, exchangeId: existing.id, riderFeePaise: fee, cancelled: false };
  const started = startWarehouseReturn(orderId, "exchange");
  const inserted = getSqlite()
    .prepare(`INSERT INTO order_exchanges (order_id, return_id, rider_fee_paise, status, note, created_at) VALUES (?, ?, ?, 'open', ?, ?)`)
    .run(orderId, started.ok ? started.id : null, fee, "Wrong material exchange; pickup with replacement delivery", nowIso());
  storeReason(orderId, reason.reasonCode, reason.reasonText, reason.comment);
  const guidance = guidanceFor("wrong_material", "en", fee).en;
  recordRequest({ orderId, reasonCode: reason.reasonCode, reasonText: reason.reasonText, comment: reason.comment, outcome: "exchange", guidance, riderFeePaise: fee });
  getSqlite().prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)`).run(orderId, order.status, `Exchange requested. Rider fee ${fee} paise.`, actor.slice(0, 120), nowIso());
  alertRiderAndOps(order);
  return { ok: true as const, replayed: false, exchangeId: Number(inserted.lastInsertRowid), riderFeePaise: fee, cancelled: false };
}

export function confirmAddressChange(
  orderId: number,
  actor: string,
  reason: { reasonCode: CancelReasonCode; reasonText: string; comment: string },
  next: { addressLine: string; area?: string; landmark?: string; pincode: string },
) {
  const order = loadOrder(orderId);
  if (!order) return { ok: false as const, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  if (!dispatchedOnTime(orderId)) return { ok: false as const, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
  const addressLine = next.addressLine.trim().slice(0, 300);
  const pincode = next.pincode.replace(/\D/g, "");
  if (!addressLine) return { ok: false as const, code: "VALIDATION", messages: { en: "Enter the corrected address.", hi: "सही पता लिखें।", hinglish: "Sahi address likho." }, status: 400 };
  const pin = lookupPin(pincode);
  if (pin.status !== "ok" || pin.citySlug !== "lucknow") {
    return { ok: false as const, code: "PIN_NOT_SERVICEABLE", messages: { en: "That pincode is not serviceable in Lucknow.", hi: "यह पिनकोड लखनऊ में सेवा योग्य नहीं है।", hinglish: "Yeh pincode Lucknow mein serviceable nahi hai." }, status: 422 };
  }
  const fee = extraTripFeePaise(order, "address", pincode);
  const stamp = nowIso();
  getSqlite()
    .prepare(
      `UPDATE orders SET address_line = ?, area = ?, landmark = ?, pincode = ?, city_id = ?, total_paise = total_paise + ?, delivery_paise = delivery_paise + ?,
         extra_rider_fee_paise = COALESCE(extra_rider_fee_paise, 0) + ?, extra_rider_fee_kind = 'address_change', updated_at = ?
       WHERE id = ?`,
    )
    .run(addressLine, String(next.area || "").slice(0, 120), String(next.landmark || "").slice(0, 120), pin.code, pin.cityId, fee, fee, fee, stamp, orderId);
  getSqlite()
    .prepare(
      `INSERT INTO order_address_changes (order_id, old_address_line, old_area, old_landmark, old_pincode, new_address_line, new_area, new_landmark, new_pincode, rider_fee_paise, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(orderId, order.addressLine, order.area, order.landmark, order.pincode, addressLine, String(next.area || ""), String(next.landmark || ""), pin.code, fee, stamp);
  storeReason(orderId, reason.reasonCode, reason.reasonText, reason.comment);
  const guidance = guidanceFor("wrong_location", "en", fee).en;
  recordRequest({ orderId, reasonCode: reason.reasonCode, reasonText: reason.reasonText, comment: reason.comment, outcome: "address_change", guidance, riderFeePaise: fee });
  getSqlite()
    .prepare(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)`)
    .run(
      orderId,
      order.status,
      `Address changed from ${order.addressLine}, ${order.pincode} to ${addressLine}, ${pin.code}. Extra rider fee ${fee} paise.`,
      actor.slice(0, 120),
      stamp,
    );
  alertRiderAndOps(order);
  const fresh = loadOrder(orderId)!;
  return {
    ok: true as const,
    cancelled: false,
    riderFeePaise: fee,
    totalPaise: fresh.totalPaise,
    duePaise: fresh.paymentMethod === "cod" ? Math.max(0, fresh.totalPaise - fresh.walletPaidPaise) : Math.max(0, fee),
    addressLine,
    pincode: pin.code,
  };
}

export function submitCancelRequest(
  orderId: number,
  actor: string,
  input: {
    reasonCode?: string;
    reason?: string;
    reasonText?: string;
    comment?: string;
    confirmExchange?: boolean;
    confirmAddress?: boolean;
    addressLine?: string;
    area?: string;
    landmark?: string;
    pincode?: string;
  },
):
  | {
      ok: true;
      replayed: boolean;
      cancelled: boolean;
      outcome: string;
      guidance: LangMessages;
      riderFeePaise: number;
      walletCreditPaise: number;
      codCollectPaise: number;
      exchangeId?: number;
    }
  | { ok: false; code: string; messages: LangMessages; status: number } {
  const parsed = parseCancelReason(input);
  if (!parsed.ok) return parsed;
  const order = loadOrder(orderId);
  if (!order) return { ok: false, code: "not_found", messages: { en: "Order not found.", hi: "ऑर्डर नहीं मिला।", hinglish: "Order nahi mila." }, status: 404 };
  if (order.status === "cancelled" || order.deliveryStatus.toUpperCase() === "CANCELLED") {
    return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: { en: "This order is already cancelled.", hi: "यह ऑर्डर पहले से रद्द है।", hinglish: "Yeh order pehle se cancel hai." }, status: 409 };
  }
  if (getSetting("customer_cancel_before_handover") !== "true" && !orderIsLate(orderId)) {
    return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_DISABLED, status: 409 };
  }

  if (dispatchedOnTime(orderId)) {
    const fee = isWrongMaterialReason(parsed.reasonCode) ? extraTripFeePaise(order, "exchange") : isWrongAddressReason(parsed.reasonCode) ? extraTripFeePaise(order, "address", input.pincode) : 0;
    if (isWrongMaterialReason(parsed.reasonCode)) {
      if (!input.confirmExchange) {
        const guidance = guidanceFor("wrong_material", "hinglish", fee);
        return { ok: true, replayed: false, cancelled: false, outcome: "exchange_preview", guidance, riderFeePaise: fee, walletCreditPaise: 0, codCollectPaise: 0 };
      }
      const done = confirmExchange(orderId, actor, parsed);
      if (!done.ok) return done;
      return { ok: true, replayed: done.replayed, cancelled: false, outcome: "exchange", guidance: guidanceFor("wrong_material", "hinglish", done.riderFeePaise), riderFeePaise: done.riderFeePaise, walletCreditPaise: 0, codCollectPaise: 0, exchangeId: done.exchangeId };
    }
    if (isWrongAddressReason(parsed.reasonCode)) {
      if (!input.confirmAddress) {
        return { ok: true, replayed: false, cancelled: false, outcome: "address_preview", guidance: guidanceFor("wrong_location", "hinglish", fee), riderFeePaise: fee, walletCreditPaise: 0, codCollectPaise: 0 };
      }
      const done = confirmAddressChange(orderId, actor, parsed, { addressLine: String(input.addressLine || ""), area: input.area, landmark: input.landmark, pincode: String(input.pincode || "") });
      if (!done.ok) return done;
      return { ok: true, replayed: false, cancelled: false, outcome: "address_change", guidance: guidanceFor("wrong_location", "hinglish", done.riderFeePaise), riderFeePaise: done.riderFeePaise, walletCreditPaise: 0, codCollectPaise: 0 };
    }
    const guidance = guidanceFor(parsed.reasonCode, "hinglish", 0);
    storeReason(orderId, parsed.reasonCode, parsed.reasonText, parsed.comment);
    recordRequest({ orderId, reasonCode: parsed.reasonCode, reasonText: parsed.reasonText, comment: parsed.comment, outcome: "declined", guidance: guidance.en });
    return { ok: true, replayed: false, cancelled: false, outcome: "declined", guidance, riderFeePaise: 0, walletCreditPaise: 0, codCollectPaise: 0 };
  }

  if (!customerCanCancel(orderId)) {
    return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
  }

  const preview = refundPreview(order);
  const reasonLabel = parsed.reasonText || parsed.reasonCode;
  const cancelled = cancelOrderRecord(orderId, actor, reasonLabel);
  if (!cancelled.ok) {
    if (/no longer|changed/i.test(cancelled.error)) return { ok: false, code: "CANCEL_NOT_ALLOWED", messages: CANCEL_NOT_ALLOWED, status: 409 };
    return { ok: false, code: "invalid", messages: { en: cancelled.error, hi: cancelled.error, hinglish: cancelled.error }, status: 400 };
  }
  storeReason(orderId, parsed.reasonCode, parsed.reasonText, parsed.comment);
  recordRequest({ orderId, reasonCode: parsed.reasonCode, reasonText: parsed.reasonText, comment: parsed.comment, outcome: "cancelled", guidance: "cancelled" });
  if (orderWithRider(orderId) || orderHandedOver(orderId)) {
    markReturnToWarehouse(orderId);
    alertRiderAndOps(order);
  }
  return {
    ok: true,
    replayed: false,
    cancelled: true,
    outcome: "cancelled",
    guidance: { en: "Order cancelled.", hi: "ऑर्डर रद्द हो गया।", hinglish: "Order cancel ho gaya." },
    riderFeePaise: 0,
    walletCreditPaise: preview.walletCreditPaise,
    codCollectPaise: 0,
  };
}

export function cancellationReport(input: { from: string; to: string; reasonCode?: string }) {
  const from = `${input.from}`;
  const to = `${input.to}T23:59:59.999Z`;
  const reason = (input.reasonCode || "").trim();
  const rows = getSqlite()
    .prepare(
      `SELECT COALESCE(NULLIF(o.cancel_reason_code, ''), 'unknown') as reasonCode, COUNT(*) as count
       FROM orders o
       WHERE o.status = 'cancelled' AND o.updated_at >= ? AND o.updated_at <= ? AND COALESCE(o.is_test, 0) = 0
         AND (? = '' OR COALESCE(NULLIF(o.cancel_reason_code, ''), 'unknown') = ?)
       GROUP BY reasonCode
       ORDER BY count DESC`,
    )
    .all(from, to, reason, reason) as { reasonCode: string; count: number }[];
  const orders = getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.cancel_reason_code as reasonCode, o.cancel_reason_text as reasonText, o.cancel_comment as comment, o.cancel_reason as cancelReason, o.updated_at as cancelledAt
       FROM orders o
       WHERE o.status = 'cancelled' AND o.updated_at >= ? AND o.updated_at <= ? AND COALESCE(o.is_test, 0) = 0
         AND (? = '' OR COALESCE(NULLIF(o.cancel_reason_code, ''), 'unknown') = ?)
       ORDER BY o.id DESC LIMIT 200`,
    )
    .all(from, to, reason, reason) as { id: number; number: string; reasonCode: string; reasonText: string; comment: string; cancelReason: string; cancelledAt: string }[];
  return { rows, orders };
}

export function orderCancelAdminView(orderId: number) {
  const names = cols();
  const reason = names.has("cancel_reason_code")
    ? (getSqlite()
        .prepare(
          `SELECT cancel_reason_code as reasonCode, cancel_reason_text as reasonText, cancel_comment as comment, cancel_reason as cancelReason,
                  COALESCE(return_to_warehouse, 0) as returnToWarehouse, COALESCE(return_to_warehouse_status, '') as returnToWarehouseStatus,
                  COALESCE(extra_rider_fee_paise, 0) as extraRiderFeePaise, COALESCE(extra_rider_fee_kind, '') as extraRiderFeeKind
           FROM orders WHERE id = ?`,
        )
        .get(orderId) as {
        reasonCode: string;
        reasonText: string;
        comment: string;
        cancelReason: string;
        returnToWarehouse: number;
        returnToWarehouseStatus: string;
        extraRiderFeePaise: number;
        extraRiderFeeKind: string;
      })
    : null;
  let requests: unknown[] = [];
  let exchanges: unknown[] = [];
  let addressChanges: unknown[] = [];
  try {
    requests = getSqlite().prepare(`SELECT id, reason_code as reasonCode, reason_text as reasonText, comment, outcome, guidance, rider_fee_paise as riderFeePaise, created_at as createdAt FROM order_cancel_requests WHERE order_id = ? ORDER BY id`).all(orderId);
    exchanges = getSqlite().prepare(`SELECT id, return_id as returnId, rider_fee_paise as riderFeePaise, status, note, created_at as createdAt FROM order_exchanges WHERE order_id = ? ORDER BY id`).all(orderId);
    addressChanges = getSqlite()
      .prepare(
        `SELECT id, old_address_line as oldAddressLine, old_pincode as oldPincode, new_address_line as newAddressLine, new_pincode as newPincode, rider_fee_paise as riderFeePaise, created_at as createdAt
         FROM order_address_changes WHERE order_id = ? ORDER BY id`,
      )
      .all(orderId);
  } catch {
    /* additive */
  }
  return { reason, requests, exchanges, addressChanges };
}

export function listReturnToWarehouse(warehouseId?: number) {
  try {
    return getSqlite()
      .prepare(
        `SELECT o.id, o.number, o.return_to_warehouse_status as status, o.delivery_rider_id as riderId
         FROM orders o
         WHERE o.return_to_warehouse = 1 AND o.return_to_warehouse_status != 'received'
         ORDER BY o.id DESC LIMIT 40`,
      )
      .all() as { id: number; number: string; status: string; riderId: number | null }[];
  } catch {
    return [];
  }
  void warehouseId;
}

export function receiveReturnToWarehouse(orderId: number) {
  const names = cols();
  if (!names.has("return_to_warehouse")) return;
  getSqlite().prepare(`UPDATE orders SET return_to_warehouse_status = 'received', updated_at = ? WHERE id = ?`).run(nowIso(), orderId);
}

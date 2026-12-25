import { getSqlite } from "./db";
import { arrivingText, loadOrderCard, orderStillArriving, orderTiming, overdueEtaText, shortProductName, shortTiming, showsLateDeliveryCopy } from "./order-display";
import { normalizePhone } from "./phone";
import type { UiLang } from "./i18n";
import { t } from "./i18n";
import { mostUrgentLiveOrder } from "./live-order-rank";

export const CUSTOMER_STEPS = ["placed", "confirmed", "packed", "out_for_delivery", "delivered"] as const;
export type CustomerStepKey = (typeof CUSTOMER_STEPS)[number];

export type TimelineStep = {
  key: CustomerStepKey | "cancelled";
  label: string;
  at: string | null;
  done: boolean;
  current: boolean;
};

export type TrackRider = {
  name: string;
  phone: string;
  call: boolean;
};

export type EtaState = "on_time" | "overdue" | "none";

export type LiveOrderCard = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  step: CustomerStepKey | "cancelled";
  statusLabel: string;
  etaMinutes: number | null;
  etaState: EtaState;
  etaText: string;
  isLate: boolean;
  itemCount: number;
  totalPaise: number;
  deliveryFeeWaivedPaise: number;
  deliveryFeeWaiverReason: string | null;
  deliveryFeeWaivedAt: string | null;
  itemsSummary: string;
  firstItemName: string;
  firstItemImage: string | null;
  moreCount: number;
  rider: TrackRider | null;
  placedAt: string;
  trackPath: string;
};

export const TRACK_POLL_SECONDS = 25;

/**
 * Timeline clock rule.
 * Walk placed → confirmed → packed → out_for_delivery → delivered.
 * For each reached step, take the earliest matching event at or after the
 * previous displayed step time. If every matching event is earlier than that
 * floor (staff marked a later status before the rider events landed), clamp
 * the displayed time to the previous step. Missing events stay null.
 * A later step never shows an earlier clock time than the step above it.
 */
export const TIMELINE_TIME_RULE =
  "Each step shows the earliest matching event at or after the previous step. If every matching event is earlier, the time clamps to the previous step. A later step never shows an earlier time than the step above it.";

export type CustomerTrackDetail = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  step: CustomerStepKey | "cancelled";
  statusLabel: string;
  cancelled: boolean;
  etaMinutes: number | null;
  etaState: EtaState;
  etaText: string;
  isLate: boolean;
  itemCount: number;
  totalPaise: number;
  walletPaidPaise: number;
  paymentMethod: string;
  paymentLabel: string;
  itemsSummary: string;
  items: { name: string; qty: number; price: number; imageUrl: string | null }[];
  address: string;
  addressMasked: boolean;
  rider: TrackRider | null;
  steps: TimelineStep[];
  placedAt: string;
  updatedAt: string;
  pollSeconds: number;
  canCancel: boolean;
  canOpenCancelSheet: boolean;
  lateForCancel: boolean;
  dispatchedOnTime: boolean;
  lateApology: string;
  onHold: boolean;
  holdReason: string;
  deliveryPaise: number;
  deliveryFeeOriginalPaise: number;
  deliveryFeeWaivedPaise: number;
  deliveryFeeWaiverReason: string | null;
  deliveryFeeWaivedAt: string | null;
  duePaise: number;
};

type OrderRow = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  publicToken: string;
  customerId: number | null;
  guestPhone: string;
  customerPhone: string;
  paymentMethod: string;
  totalPaise: number;
  walletPaidPaise: number;
  addressLine: string;
  area: string;
  landmark: string;
  pincode: string;
  cityId: number;
  cityName: string;
  etaMinutes: number | null;
  riderId: number | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  promisedEtaAt: string | null;
};

type EventRow = { status: string; at: string };

const POLL_SECONDS = TRACK_POLL_SECONDS;

const ORDER_SQL = `SELECT o.id, o.number, o.status, COALESCE(o.delivery_status, '') as deliveryStatus, o.public_token as publicToken,
       o.customer_id as customerId, COALESCE(o.guest_phone, '') as guestPhone, COALESCE(c.phone, '') as customerPhone,
       o.payment_method as paymentMethod, o.total_paise as totalPaise, COALESCE(o.wallet_paid_paise, 0) as walletPaidPaise, o.address_line as addressLine, COALESCE(o.area, '') as area,
       COALESCE(o.landmark, '') as landmark, o.pincode, o.city_id as cityId, COALESCE(ci.name, '') as cityName,
       o.eta_minutes as etaMinutes, o.delivery_rider_id as riderId, o.created_at as createdAt, o.updated_at as updatedAt,
       (SELECT e.created_at FROM order_events e WHERE e.order_id = o.id AND e.status = 'confirmed' ORDER BY e.id LIMIT 1) as confirmedAt,
       o.promised_eta_at as promisedEtaAt
  FROM orders o
  LEFT JOIN customers c ON c.id = o.customer_id
  LEFT JOIN cities ci ON ci.id = o.city_id`;

export function isActiveCustomerOrder(status: string, deliveryStatus = ""): boolean {
  return orderStillArriving(status, deliveryStatus);
}

export function customerStepKey(status: string, deliveryStatus = ""): CustomerStepKey | "cancelled" {
  const orderStatus = status.trim().toLowerCase();
  const delivery = deliveryStatus.trim().toUpperCase();
  if (orderStatus === "cancelled" || delivery === "CANCELLED") return "cancelled";
  if (orderStatus === "delivered" || delivery === "DELIVERED") return "delivered";
  if (orderStatus === "out_for_delivery" || delivery === "OUT_FOR_DELIVERY") return "out_for_delivery";
  if (
    orderStatus === "packing" ||
    orderStatus === "packed" ||
    orderStatus === "dispatched" ||
    orderStatus === "picked_up" ||
    delivery === "PICKED_UP" ||
    delivery === "AT_WAREHOUSE" ||
    delivery === "ACCEPTED"
  ) {
    return "packed";
  }
  if (orderStatus === "confirmed" || delivery === "ASSIGNED") return "confirmed";
  return "placed";
}

export function isOutForDelivery(status: string, deliveryStatus = ""): boolean {
  return customerStepKey(status, deliveryStatus) === "out_for_delivery";
}

function eventTimes(events: EventRow[], keys: string[]): string[] {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  return events.filter((event) => wanted.has(event.status.trim().toLowerCase())).map((event) => event.at);
}

/** Earliest matching time at or after `floor`. If every match is earlier, clamp to `floor`. */
export function timelineStepTime(candidates: string[], floor: string | null): string | null {
  const times = candidates.filter(Boolean).slice().sort((a, b) => a.localeCompare(b));
  if (!times.length) return null;
  if (!floor) return times[0] || null;
  const after = times.find((stamp) => stamp >= floor);
  if (after) return after;
  return floor;
}

export function loadOrderEvents(orderId: number): EventRow[] {
  const sqlite = getSqlite();
  const commerce = sqlite
    .prepare("SELECT status, created_at as at FROM order_events WHERE order_id = ? ORDER BY id")
    .all(orderId) as EventRow[];
  let delivery: EventRow[] = [];
  try {
    delivery = sqlite
      .prepare("SELECT status, created_at as at FROM delivery_events WHERE order_id = ? ORDER BY id")
      .all(orderId) as EventRow[];
  } catch {
    delivery = [];
  }
  return [...commerce, ...delivery].sort((a, b) => a.at.localeCompare(b.at) || 0);
}

export function buildTimelineSteps(
  status: string,
  deliveryStatus: string,
  events: EventRow[],
  placedAt: string,
  lang: UiLang = "en",
): TimelineStep[] {
  const current = customerStepKey(status, deliveryStatus);
  if (current === "cancelled") {
    const placed = timelineStepTime([...eventTimes(events, ["placed", "quote"]), placedAt], null) || placedAt;
    const cancelledAt = timelineStepTime(eventTimes(events, ["cancelled"]), placed);
    return [
      { key: "placed", label: stepLabel(lang, "placed"), at: placed, done: true, current: false },
      { key: "cancelled", label: stepLabel(lang, "cancelled"), at: cancelledAt, done: true, current: true },
    ];
  }
  const raw: Record<CustomerStepKey, string[]> = {
    placed: [...eventTimes(events, ["placed", "quote"]), placedAt],
    confirmed: eventTimes(events, ["confirmed"]),
    packed: eventTimes(events, ["packing", "packed", "dispatched", "picked_up", "AT_WAREHOUSE", "ACCEPTED", "PICKED_UP"]),
    out_for_delivery: eventTimes(events, ["out_for_delivery", "OUT_FOR_DELIVERY"]),
    delivered: eventTimes(events, ["delivered", "DELIVERED"]),
  };
  const currentIndex = CUSTOMER_STEPS.indexOf(current);
  let floor: string | null = null;
  return CUSTOMER_STEPS.map((key, index) => {
    const reached = index <= currentIndex;
    const at = reached ? timelineStepTime(raw[key], floor) : null;
    if (at) floor = at;
    return {
      key,
      label: stepLabel(lang, key),
      at,
      done: index < currentIndex || current === "delivered",
      current: key === current,
    };
  });
}

export function stepLabel(lang: UiLang, key: CustomerStepKey | "cancelled"): string {
  return t(lang, `step_${key}`);
}

export function statusChipLabel(lang: UiLang, status: string, deliveryStatus = ""): string {
  return stepLabel(lang, customerStepKey(status, deliveryStatus));
}

export function pincodeEtaMinutes(pincode: string, cityId: number): number | null {
  const timing = orderTiming(pincode, cityId);
  const short = shortTiming(timing);
  if (short && /^\d/.test(short)) return Number(short.match(/^(\d+)/)?.[1] || 0) || null;
  const hours = timing.match(/(\d+)\s*hours?(?:\s+(\d+)\s*minutes?)?/i);
  if (hours) return Number(hours[1]) * 60 + Number(hours[2] || 0);
  return null;
}

export function computeEtaState(
  order: { status: string; deliveryStatus: string; createdAt: string; confirmedAt?: string | null; pincode: string; cityId: number; promisedEtaAt?: string | null },
  now = Date.now(),
): { etaMinutes: number | null; etaState: EtaState; dueAt: number | null } {
  if (!isActiveCustomerOrder(order.status, order.deliveryStatus)) return { etaMinutes: null, etaState: "none", dueAt: null };
  const promised = (order.promisedEtaAt || "").trim();
  let dueAt = promised ? Date.parse(promised) : NaN;
  if (!Number.isFinite(dueAt)) {
    const minutes = pincodeEtaMinutes(order.pincode, order.cityId);
    if (!minutes) return { etaMinutes: null, etaState: "none", dueAt: null };
    const startIso = (order.confirmedAt || "").trim() || order.createdAt;
    const start = Date.parse(startIso);
    if (!Number.isFinite(start)) return { etaMinutes: null, etaState: "none", dueAt: null };
    dueAt = start + minutes * 60_000;
  }
  const remaining = Math.max(0, Math.ceil((dueAt - now) / 60_000));
  if (remaining <= 0) return { etaMinutes: null, etaState: "overdue", dueAt };
  return { etaMinutes: remaining, etaState: "on_time", dueAt };
}

export function customerFacingEta(
  order: { status: string; deliveryStatus: string; createdAt: string; confirmedAt?: string | null; pincode: string; cityId: number },
  lang: UiLang = "en",
  now = Date.now(),
): { etaMinutes: number | null; etaState: EtaState; etaText: string; isLate: boolean } {
  const computed = computeEtaState(order, now);
  if (computed.etaState === "none") return { etaMinutes: null, etaState: "none", etaText: "", isLate: false };
  if (computed.etaState === "overdue") {
    if (showsLateDeliveryCopy(order.status, order.deliveryStatus)) {
      return { etaMinutes: null, etaState: "overdue", etaText: overdueEtaText(lang), isLate: true };
    }
    return { etaMinutes: null, etaState: "none", etaText: "", isLate: false };
  }
  return { etaMinutes: computed.etaMinutes, etaState: "on_time", etaText: arrivingText(lang, `${computed.etaMinutes} min`), isLate: false };
}

function etaFor(order: OrderRow, lang: UiLang = "en"): { etaMinutes: number | null; etaState: EtaState; etaText: string; isLate: boolean } {
  return customerFacingEta(order, lang);
}

function riderFor(order: OrderRow, allowCall: boolean): TrackRider | null {
  if (!order.riderId) return null;
  if (!isOutForDelivery(order.status, order.deliveryStatus)) return null;
  const rider = getSqlite()
    .prepare("SELECT name, phone FROM riders WHERE id = ?")
    .get(order.riderId) as { name: string; phone: string } | undefined;
  const name = (rider?.name || "").trim();
  const phone = (rider?.phone || "").trim();
  if (!name && !phone) return null;
  return { name, phone: allowCall ? phone : "", call: Boolean(allowCall && phone) };
}

function loadOrder(where: string, value: string | number): OrderRow | undefined {
  return getSqlite().prepare(`${ORDER_SQL} WHERE ${where}`).get(value) as OrderRow | undefined;
}

function phonesMatch(order: OrderRow, phone: string): boolean {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  const guest = normalizePhone(order.guestPhone) || order.guestPhone.replace(/\D/g, "");
  const customer = normalizePhone(order.customerPhone) || order.customerPhone.replace(/\D/g, "");
  return guest === normalized || customer === normalized;
}

function addressText(order: OrderRow, masked: boolean): string {
  if (masked) return [order.area, order.cityName, order.pincode].filter(Boolean).join(", ");
  return [order.addressLine, order.area, order.landmark, order.pincode].filter(Boolean).join(", ");
}

function paymentLabel(method: string, lang: UiLang): string {
  const key = method.trim().toLowerCase();
  if (key === "cod") return t(lang, "cod");
  if (key === "razorpay" || key === "upi") return t(lang, "razorpay");
  if (key === "khata") return t(lang, "khata");
  return method;
}

export function toLiveOrderCard(order: OrderRow, lang: UiLang = "en"): LiveOrderCard {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const eta = etaFor(order, lang);
  const itemCount = card.items.reduce((sum, item) => sum + item.qty, 0);
  const first = card.items[0];
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    deliveryStatus: order.deliveryStatus,
    step: customerStepKey(order.status, order.deliveryStatus),
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    etaMinutes: eta.etaMinutes,
    etaState: eta.etaState,
    etaText: eta.etaText,
    isLate: eta.isLate,
    itemCount,
    totalPaise: order.totalPaise,
    ...(() => {
      try {
        const { waiverApiFields } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
        const fresh = getSqlite().prepare("SELECT total_paise as totalPaise FROM orders WHERE id = ?").get(order.id) as { totalPaise: number } | undefined;
        return { totalPaise: fresh?.totalPaise ?? order.totalPaise, ...waiverApiFields(order.id) };
      } catch {
        return { deliveryFeeWaivedPaise: 0, deliveryFeeWaiverReason: null, deliveryFeeWaivedAt: null };
      }
    })(),
    itemsSummary: card.itemsSummary,
    firstItemName: first ? shortProductName(first.name) : "",
    firstItemImage: first?.imageUrl || null,
    moreCount: Math.max(0, card.items.length - 1),
    rider: riderFor(order, true),
    placedAt: order.createdAt,
    trackPath: `/orders/${order.id}/track`,
  };
}

export function listActiveOrders(customerId: number, lang: UiLang = "en"): LiveOrderCard[] {
  const rows = getSqlite()
    .prepare(`${ORDER_SQL} WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 20`)
    .all(customerId) as OrderRow[];
  return rows.filter((order) => isActiveCustomerOrder(order.status, order.deliveryStatus)).map((order) => toLiveOrderCard(order, lang));
}

export function isDeliveredCustomerOrder(status: string, deliveryStatus = ""): boolean {
  const orderStatus = status.trim().toLowerCase();
  const delivery = deliveryStatus.trim().toUpperCase();
  if (orderStatus === "cancelled" || delivery === "CANCELLED") return false;
  return orderStatus === "delivered" || delivery === "DELIVERED";
}

export function listRecentDeliveredOrders(customerId: number, lang: UiLang = "en", limit = 3): LiveOrderCard[] {
  const rows = getSqlite()
    .prepare(`${ORDER_SQL} WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 40`)
    .all(customerId) as OrderRow[];
  return rows
    .filter((order) => isDeliveredCustomerOrder(order.status, order.deliveryStatus))
    .slice(0, limit)
    .map((order) => toLiveOrderCard(order, lang));
}

export type TrackHomeKind = "guest" | "redirect" | "live" | "empty";

export function liveOrdersSummary(orders: LiveOrderCard[]) {
  const mostUrgent = mostUrgentLiveOrder(orders);
  return {
    liveCount: orders.length,
    mostUrgent: mostUrgent
      ? {
          id: mostUrgent.id,
          number: mostUrgent.number,
          step: mostUrgent.step,
          statusLabel: mostUrgent.statusLabel,
          etaState: mostUrgent.etaState,
          trackPath: mostUrgent.trackPath,
        }
      : null,
  };
}

export function trackHomePlan(loggedIn: boolean, liveCount: number): TrackHomeKind {
  if (!loggedIn) return "guest";
  if (liveCount === 1) return "redirect";
  if (liveCount <= 0) return "empty";
  return "live";
}

export function customerTrackDetail(
  order: OrderRow,
  opts: { lang?: UiLang; guest?: boolean; allowRiderCall?: boolean } = {},
): CustomerTrackDetail {
  const lang = opts.lang || "en";
  const guest = Boolean(opts.guest);
  try {
    const { maybeEvaluateLateFee } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    maybeEvaluateLateFee(order.id);
    const fresh = getSqlite().prepare("SELECT total_paise as totalPaise, COALESCE(wallet_paid_paise, 0) as walletPaidPaise FROM orders WHERE id = ?").get(order.id) as { totalPaise: number; walletPaidPaise: number } | undefined;
    if (fresh) {
      order.totalPaise = fresh.totalPaise;
      order.walletPaidPaise = fresh.walletPaidPaise;
    }
  } catch {
    /* waiver is best-effort on read; the minute scheduler still applies it */
  }
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const eta = etaFor(order, lang);
  const events = loadOrderEvents(order.id);
  const itemCount = card.items.reduce((sum, item) => sum + item.qty, 0);
  const allowCall = opts.allowRiderCall !== false;
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    deliveryStatus: order.deliveryStatus,
    step: customerStepKey(order.status, order.deliveryStatus),
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    cancelled: order.status.trim().toLowerCase() === "cancelled" || order.deliveryStatus.trim().toUpperCase() === "CANCELLED",
    etaMinutes: eta.etaMinutes,
    etaState: eta.etaState,
    etaText: eta.etaText,
    isLate: eta.isLate,
    itemCount,
    totalPaise: order.totalPaise,
    walletPaidPaise: order.walletPaidPaise || 0,
    paymentMethod: order.paymentMethod,
    paymentLabel: paymentLabel(order.paymentMethod, lang),
    itemsSummary: card.itemsSummary,
    items: card.items.map((item) => ({ name: item.name, qty: item.qty, price: item.price, imageUrl: item.imageUrl })),
    address: addressText(order, guest),
    addressMasked: guest,
    rider: riderFor(order, allowCall),
    steps: buildTimelineSteps(order.status, order.deliveryStatus, events, order.createdAt, lang),
    placedAt: order.createdAt,
    updatedAt: order.updatedAt,
    pollSeconds: POLL_SECONDS,
    canCancel: customerCanCancelSafe(order.id),
    ...cancelFlowFields(order.id, lang),
    onHold: order.status === "on_hold",
    holdReason: holdReasonFor(order.id),
    ...waiverFields(order.id, order.totalPaise, order.walletPaidPaise, order.paymentMethod),
  };
}

function waiverFields(orderId: number, totalPaise: number, walletPaidPaise: number, paymentMethod: string) {
  let deliveryPaise = 0;
  let deliveryFeeOriginalPaise = 0;
  let deliveryFeeWaivedPaise = 0;
  let deliveryFeeWaiverReason: string | null = null;
  let deliveryFeeWaivedAt: string | null = null;
  try {
    const row = getSqlite().prepare("SELECT delivery_paise as deliveryPaise FROM orders WHERE id = ?").get(orderId) as { deliveryPaise: number } | undefined;
    deliveryPaise = row?.deliveryPaise || 0;
    const { waiverView } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
    const view = waiverView(orderId);
    deliveryFeeOriginalPaise = view.deliveryFeeOriginalPaise || deliveryPaise;
    deliveryFeeWaivedPaise = view.deliveryFeeWaivedPaise;
    deliveryFeeWaiverReason = view.deliveryFeeWaiverReason;
    deliveryFeeWaivedAt = view.deliveryFeeWaivedAt;
    deliveryPaise = view.billedDeliveryPaise;
  } catch {
    deliveryFeeOriginalPaise = deliveryPaise;
  }
  const duePaise = paymentMethod === "cod" ? Math.max(0, totalPaise - (walletPaidPaise || 0)) : 0;
  return { deliveryPaise, deliveryFeeOriginalPaise, deliveryFeeWaivedPaise, deliveryFeeWaiverReason, deliveryFeeWaivedAt, duePaise };
}

function customerCanCancelSafe(orderId: number): boolean {
  try {
    const { customerCanCancel } = require("./customer-cancel") as typeof import("./customer-cancel");
    return customerCanCancel(orderId);
  } catch {
    return false;
  }
}

function cancelFlowFields(orderId: number, lang: UiLang) {
  try {
    const { cancelPreview } = require("./customer-cancel") as typeof import("./customer-cancel");
    const preview = cancelPreview(orderId, lang);
    return {
      canOpenCancelSheet: Boolean(preview?.canOpenCancelSheet),
      lateForCancel: Boolean(preview?.late),
      dispatchedOnTime: Boolean(preview?.dispatchedOnTime),
      lateApology: preview?.apology || "",
    };
  } catch {
    return { canOpenCancelSheet: false, lateForCancel: false, dispatchedOnTime: false, lateApology: "" };
  }
}

function holdReasonFor(orderId: number): string {
  try {
    const row = (require("./db") as typeof import("./db")).getSqlite().prepare(`SELECT COALESCE(hold_reason, '') as reason FROM orders WHERE id = ?`).get(orderId) as { reason: string } | undefined;
    return row?.reason || "";
  } catch {
    return "";
  }
}

export function facingStatusForOrderId(orderId: number, lang: UiLang = "en"): {
  statusLabel: string;
  etaText: string;
  etaState: EtaState;
  isLate: boolean;
  step: CustomerStepKey | "cancelled";
} | null {
  const order = loadOrder("o.id = ?", orderId);
  if (!order) return null;
  const eta = etaFor(order, lang);
  return {
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    etaText: eta.etaText,
    etaState: eta.etaState,
    isLate: eta.isLate,
    step: customerStepKey(order.status, order.deliveryStatus),
  };
}

export function trackDetailForCustomer(orderId: number, customerId: number, lang: UiLang = "en"): CustomerTrackDetail | null {
  const order = loadOrder("o.id = ?", orderId);
  if (!order || order.customerId !== customerId) return null;
  return customerTrackDetail(order, { lang, guest: false, allowRiderCall: true });
}

export function trackDetailForToken(orderId: number, token: string, customerId: number | null, lang: UiLang = "en", staff = false): CustomerTrackDetail | null {
  const order = loadOrder("o.id = ?", orderId);
  if (!order) return null;
  const owns = Boolean(customerId && order.customerId === customerId);
  const tokenOk = Boolean(token && token === order.publicToken);
  if (!owns && !tokenOk && !staff) return null;
  return customerTrackDetail(order, { lang, guest: !owns && !staff, allowRiderCall: owns || tokenOk || staff });
}

export function guestTrackLookup(orderNumber: string, phone: string, lang: UiLang = "en"): CustomerTrackDetail | null {
  const number = orderNumber.trim();
  if (!number || !normalizePhone(phone)) return null;
  const order = loadOrder("lower(o.number) = lower(?)", number);
  if (!order || !phonesMatch(order, phone)) return null;
  return customerTrackDetail(order, { lang, guest: true, allowRiderCall: true });
}

export function chatOrderStatusReply(customerId: number, lang: UiLang = "en"): { reply: string; href: string } {
  const active = listActiveOrders(customerId, lang);
  const tap =
    lang === "hi"
      ? "Track टैब दबाएँ, सारे लाइव ऑर्डर वहीं हैं। ऑर्डर नंबर लिखने की ज़रूरत नहीं।"
      : lang === "hinglish"
        ? "Track tab dabao, saare live orders wahin hain. Order number likhne ki zarurat nahi."
        : "Tap the Track tab. All live orders are there. No order number is needed.";
  if (!active.length) {
    const empty =
      lang === "hi"
        ? `इस नंबर पर अभी कोई लाइव ऑर्डर नहीं है। पुराने ऑर्डर Account → My orders में हैं। ${tap}`
        : lang === "hinglish"
          ? `Is number par abhi koi live order nahi hai. Purane orders Account → My orders mein hain. ${tap}`
          : `There is no live order on this account right now. Past orders are in Account → My orders. ${tap}`;
    return { reply: empty, href: "/track" };
  }
  const first = active[0];
  const eta = first.etaText ? ` ${first.etaText}.` : "";
  const late = first.etaState === "overdue" ? (lang === "hi" ? " डिलीवरी में देरी है।" : lang === "hinglish" ? " Delivery late hai." : " The delivery is running late.") : "";
  let waived = "";
  if (first.etaState === "overdue") {
    try {
      const { lateWaiverChatNote } = require("./late-fee-waiver") as typeof import("./late-fee-waiver");
      waived = lateWaiverChatNote(first.id, lang);
    } catch {
      waived = "";
    }
  }
  const more = active.length > 1 ? (lang === "hi" ? ` और ${active.length - 1} लाइव ऑर्डर हैं।` : lang === "hinglish" ? ` Aur ${active.length - 1} live order hain.` : ` ${active.length - 1} more live order${active.length === 2 ? "" : "s"}.`) : "";
  const reply =
    lang === "hi"
      ? `ऑर्डर ${first.number} अभी ${first.statusLabel} है।${eta}${late}${waived}${more} ${tap}`
      : lang === "hinglish"
        ? `Order ${first.number} abhi ${first.statusLabel} hai.${eta}${late}${waived}${more} ${tap}`
        : `Order ${first.number} is ${first.statusLabel}.${eta}${late}${waived}${more} ${tap}`;
  return { reply, href: active.length === 1 ? first.trackPath : "/track" };
}

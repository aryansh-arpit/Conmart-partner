import { customerCanCancel, customerCancelOrder, customerCanOpenCancelSheet, cancelPreview, keepLateOrder, orderIsLate } from "./customer-cancel";
import { waiverView } from "./late-fee-waiver";
import { getSqlite } from "./db";
import { formatChatWhen, formatInr, istDay } from "./money";
import { loadOrderCard, shortProductName } from "./order-display";
import { computeEtaState, customerFacingEta, isActiveCustomerOrder, isDeliveredCustomerOrder, pincodeEtaMinutes, statusChipLabel } from "./order-tracking";
import { imageContract } from "./image-renditions";
import { paidAmountPaise } from "./refunds";
import { getSetting } from "./settings";
import type { ChatTurn } from "./chat-paint";
import { detectChatLang, isAmbiguousFollowUp, isConfirmText, isDeclineText, type ChatLang } from "./chat-lang";
export type ChatAction = {
  type:
    | "prompt"
    | "category"
    | "view_all"
    | "select_order"
    | "confirm_cancel"
    | "decline_cancel"
    | "need_help"
    | "select_return_item"
    | "set_return_qty"
    | "select_return_reason"
    | "confirm_return"
    | "decline_return"
    | "select_cancel_reason"
    | "keep_late_order"
    | "cancel_late_order"
    | "skip_cancel_comment"
    | "confirm_exchange"
    | "confirm_address";
  label: string;
  href?: string;
  query?: string;
  categorySlug?: string | null;
  total?: number;
  orderId?: number;
  itemId?: number;
  qty?: number;
  reason?: string;
};

export type ChatOrderIntent = "cancel" | "track" | "live" | "status" | "return" | "refund";

export type ChatReturnItemPick = { itemId: number; qty: number };

export type ChatOrderState = {
  intent?: ChatOrderIntent | null;
  selectedOrderId?: number | null;
  pendingCancelOrderId?: number | null;
  lang?: ChatLang | null;
  apologizedOrderIds?: number[];
  returnStep?: "order" | "items" | "qty" | "more" | "reason" | "photo" | "confirm" | null;
  returnItems?: ChatReturnItemPick[];
  returnReason?: string | null;
  returnPhotoUrl?: string | null;
  pendingReturnItemId?: number | null;
  pendingReturnOrderId?: number | null;
  cancelStep?: "reason" | "late_choice" | "comment" | "confirm" | "address" | null;
  cancelReasonCode?: string | null;
  cancelReasonText?: string | null;
  cancelComment?: string | null;
};

export type ChatClientAction = {
  type?: string;
  orderId?: number;
  query?: string;
  itemId?: number;
  qty?: number;
  reason?: string;
};

export type ChatOrderChoice = {
  id: number;
  number: string;
  itemsSummary: string;
  firstItemName: string;
  moreCount: number;
  imageUrl: string | null;
  imageUrl320: string | null;
  placedAt: string;
  placedAtLabel: string;
  totalPaise: number;
  amountLabel: string;
  status: string;
  statusLabel: string;
  eligible: boolean;
  ineligibleReason: string;
};

export type ChatOrderCard = {
  id: number;
  number: string;
  itemsSummary: string;
  firstItemName: string;
  moreCount: number;
  imageUrl: string | null;
  imageUrl320: string | null;
  placedAt: string;
  placedAtLabel: string;
  totalPaise: number;
  amountLabel: string;
  status: string;
  deliveryStatus: string;
  statusLabel: string;
  etaText: string;
  etaState: string;
  isLate: boolean;
  pastAim: boolean;
  riderStatus: string;
  riderName: string;
  trackPath: string;
  canCancel: boolean;
  paymentMethod: string;
};

export type ChatReturnItem = {
  id: number;
  name: string;
  qty: number;
  imageUrl: string | null;
  imageUrl320: string | null;
};

export type ChatBlock =
  | { type: "text"; text: string }
  | { type: "order_choices"; orders: ChatOrderChoice[] }
  | { type: "order_card"; order: ChatOrderCard }
  | { type: "confirm_cancel"; orderId: number; number: string; confirmLabel: string; declineLabel: string }
  | { type: "need_help"; orderId: number; href: string; label: string }
  | { type: "return_items"; orderId: number; items: ChatReturnItem[] }
  | { type: "return_reason"; reasons: { id: string; label: string }[] }
  | { type: "confirm_return"; orderId: number; number: string; confirmLabel: string; declineLabel: string }
  | { type: "return_status"; orderId: number; caseId: number; status: string; subject: string }
  | { type: "cancel_reason"; reasons: { id: string; label: string }[]; orderId?: number }
  | { type: "late_options"; orderId: number; apology: string; cancelLabel: string; keepLabel: string }
  | { type: "cancel_comment"; orderId: number; skipLabel: string };

export type ChatOrderResult = {
  reply: string;
  displayText: string;
  blocks: ChatBlock[];
  actions: ChatAction[];
  state: ChatOrderState;
};

type OrderRow = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  createdAt: string;
  confirmedAt: string | null;
  pincode: string;
  cityId: number;
  totalPaise: number;
  paymentMethod: string;
  paymentStatus: string;
  riderId: number | null;
  customerId: number | null;
};

const CANCEL_ASK = /\bcancel\b|radd|रद्द|cancel kar|order cancel|cancel my order|cancel karo|cancel kar do/i;
const LIVE_ASK = /how many.{0,20}(live )?orders?|kitne orders?|live orders?|orders? live|kitne live|कितने.{0,12}ऑर्डर|लाइव ऑर्डर/i;
const TRACK_ASK =
  /\btrack\b|where is my order|order status|mera order|order kahan|kahan hai|ऑर्डर.{0,16}(कहाँ|कहां|स्टेटस)|मेरा ऑर्डर|status of (my )?order|my orders?/i;
const ETA_FOLLOW = /kab tak|kab aayega|when.{0,12}(arrive|deliver|come)|eta|kitni der|कितनी देर|कब आएगा|कब तक/i;

function copy(lang: ChatLang, en: string, hi: string, hinglish: string): string {
  if (lang === "hi") return hi;
  if (lang === "hinglish") return hinglish;
  return en;
}

function orderImages(raw: string | null | undefined): { imageUrl: string | null; imageUrl320: string | null } {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { imageUrl: null, imageUrl320: null };
  const contract = imageContract(trimmed);
  return {
    imageUrl: contract.imageRenditions["160"] || contract.imageUrl,
    imageUrl320: contract.imageRenditions["320"] || contract.imageUrl,
  };
}

function isClosedOrder(order: OrderRow): boolean {
  const status = order.status.trim().toLowerCase();
  const delivery = order.deliveryStatus.trim().toUpperCase();
  return status === "cancelled" || status === "delivered" || delivery === "CANCELLED" || delivery === "DELIVERED" || delivery === "FAILED";
}

function apologizedIds(state: ChatOrderState): number[] {
  return Array.isArray(state.apologizedOrderIds) ? state.apologizedOrderIds.filter((id) => Number.isFinite(id) && id > 0) : [];
}

function withApology(state: ChatOrderState, orderId: number): ChatOrderState {
  const ids = new Set(apologizedIds(state));
  ids.add(orderId);
  return { ...state, apologizedOrderIds: [...ids] };
}

function loadCustomerOrders(customerId: number): OrderRow[] {
  return getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, COALESCE(o.delivery_status, '') as deliveryStatus, o.created_at as createdAt,
              (SELECT e.created_at FROM order_events e WHERE e.order_id = o.id AND e.status = 'confirmed' ORDER BY e.id LIMIT 1) as confirmedAt,
              o.pincode, o.city_id as cityId, o.total_paise as totalPaise, o.payment_method as paymentMethod,
              o.payment_status as paymentStatus, o.delivery_rider_id as riderId, o.customer_id as customerId
       FROM orders o WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 30`,
    )
    .all(customerId) as OrderRow[];
}

function riderName(riderId: number | null): string {
  if (!riderId) return "";
  const row = getSqlite().prepare("SELECT name FROM riders WHERE id = ?").get(riderId) as { name: string } | undefined;
  return (row?.name || "").trim();
}

function riderStatusText(lang: ChatLang, order: OrderRow): { riderStatus: string; riderName: string } {
  const name = riderName(order.riderId);
  const ofd = order.status === "out_for_delivery" || order.deliveryStatus.toUpperCase() === "OUT_FOR_DELIVERY";
  if (ofd) {
    return {
      riderName: name,
      riderStatus: name
        ? copy(lang, `Out for delivery with ${name}`, `${name} के साथ डिलीवरी के लिए निकला`, `${name} ke saath delivery ke liye nikla`)
        : copy(lang, "Out for delivery", "डिलीवरी के लिए निकला", "Delivery ke liye nikla"),
    };
  }
  if (name) {
    return {
      riderName: name,
      riderStatus: copy(lang, `Rider assigned: ${name}`, `राइडर असाइन: ${name}`, `Rider assigned: ${name}`),
    };
  }
  return {
    riderName: "",
    riderStatus: "",
  };
}

function choiceFrom(order: OrderRow, lang: ChatLang, forCancel: boolean): ChatOrderChoice {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const first = card.items[0];
  const photos = orderImages(first?.imageUrl);
  const eligible = customerCanCancel(order.id);
  let ineligibleReason = "";
  if (forCancel && !eligible) {
    if (getSetting("customer_cancel_before_handover") !== "true") {
      ineligibleReason = copy(lang, "Customer cancel is switched off.", "ग्राहक द्वारा रद्द करना बंद है।", "Customer cancel band hai.");
    } else if (order.status === "cancelled") {
      ineligibleReason = copy(lang, "Already cancelled.", "पहले से रद्द है।", "Pehle se cancel hai.");
    } else if (order.status === "delivered" || order.deliveryStatus.toUpperCase() === "DELIVERED") {
      ineligibleReason = copy(lang, "Already delivered.", "पहले से डिलीवर हो चुका है।", "Pehle se deliver ho chuka hai.");
    } else {
      ineligibleReason = copy(
        lang,
        "Already handed to the rider, so it can no longer be cancelled.",
        "राइडर को सौंपा जा चुका है, इसलिए अब रद्द नहीं हो सकता।",
        "Rider ko handover ho chuka hai, isliye ab cancel nahi ho sakta.",
      );
    }
  }
  return {
    id: order.id,
    number: order.number,
    itemsSummary: card.itemsSummary,
    firstItemName: first ? shortProductName(first.name) : "",
    moreCount: Math.max(0, card.items.length - 1),
    imageUrl: photos.imageUrl,
    imageUrl320: photos.imageUrl320,
    placedAt: order.createdAt,
    placedAtLabel: formatChatWhen(order.createdAt, lang),
    totalPaise: order.totalPaise,
    amountLabel: formatInr(order.totalPaise),
    status: order.status,
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    eligible,
    ineligibleReason,
  };
}

function orderCard(order: OrderRow, lang: ChatLang): ChatOrderCard {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const first = card.items[0];
  const photos = orderImages(first?.imageUrl);
  const eta = customerFacingEta(order, lang);
  const rider = riderStatusText(lang, order);
  const expectedMinutes = pincodeEtaMinutes(order.pincode, order.cityId);
  const pastAim = computeEtaState(order).etaState === "overdue";
  const expectedText = eta.etaText
    ? eta.etaText
    : pastAim && isActiveCustomerOrder(order.status, order.deliveryStatus) && !eta.isLate
      ? rider.riderName
        ? rider.riderStatus
        : copy(lang, "Rider assignment pending", "राइडर असाइन होना बाकी है", "Rider jald assign hoga")
      : expectedMinutes && isActiveCustomerOrder(order.status, order.deliveryStatus) && !eta.isLate
        ? copy(lang, `Expected ${expectedMinutes} min`, `${expectedMinutes} मिनट अपेक्षित`, `Expected ${expectedMinutes} min`)
        : "";
  return {
    id: order.id,
    number: order.number,
    itemsSummary: card.itemsSummary,
    firstItemName: first ? shortProductName(first.name) : "",
    moreCount: Math.max(0, card.items.length - 1),
    imageUrl: photos.imageUrl,
    imageUrl320: photos.imageUrl320,
    placedAt: order.createdAt,
    placedAtLabel: formatChatWhen(order.createdAt, lang),
    totalPaise: order.totalPaise,
    amountLabel: formatInr(order.totalPaise),
    status: order.status,
    deliveryStatus: order.deliveryStatus,
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    etaText: expectedText,
    etaState: eta.etaState,
    isLate: eta.isLate,
    pastAim,
    riderStatus: rider.riderStatus,
    riderName: rider.riderName,
    trackPath: `/orders/${order.id}/track`,
    canCancel: customerCanCancel(order.id),
    paymentMethod: order.paymentMethod,
  };
}

function extractOrderToken(question: string): string | null {
  const named = question.toUpperCase().match(/\b(CM[A-Z0-9]{3,})\b/);
  if (named) return named[1] || null;
  const bare = question.match(/\b(\d{5,})\b/);
  if (bare) return `CM${bare[1]}`;
  return null;
}

function istHour(iso: string): number {
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return Number(hour);
}

function addIstDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00+05:30`);
  date.setUTCDate(date.getUTCDate() + amount);
  return istDay(date);
}

type TimeHint = { day?: string; morning?: boolean; afternoon?: boolean; evening?: boolean };

function parseTimeHint(question: string): TimeHint | null {
  const text = question.toLowerCase();
  const today = istDay();
  const yesterday = addIstDays(today, -1);
  const hint: TimeHint = {};
  if (/\b(kal|yesterday|kal wala|kal ka)\b/i.test(text) || /कल/.test(question)) hint.day = yesterday;
  else if (/\b(aaj|today|aaj ka|aaj wala)\b/i.test(text) || /आज/.test(question)) hint.day = today;
  if (/\b(subah|morning)\b/i.test(text) || /सुबह/.test(question)) hint.morning = true;
  if (/\b(dopahar|afternoon)\b/i.test(text) || /दोपहर/.test(question)) hint.afternoon = true;
  if (/\b(shaam|evening)\b/i.test(text) || /शाम/.test(question)) hint.evening = true;
  if (!hint.day && !hint.morning && !hint.afternoon && !hint.evening) return null;
  if (!hint.day) hint.day = today;
  return hint;
}

function matchesTime(order: OrderRow, hint: TimeHint): boolean {
  const day = istDay(new Date(order.createdAt));
  if (hint.day && day !== hint.day) return false;
  const hour = istHour(order.createdAt);
  if (hint.morning && hour >= 12) return false;
  if (hint.afternoon && (hour < 12 || hour >= 17)) return false;
  if (hint.evening && hour < 17) return false;
  return true;
}

export function detectOrderIntent(question: string): ChatOrderIntent | null {
  if (LIVE_ASK.test(question)) return "live";
  if (CANCEL_ASK.test(question)) return "cancel";
  if (TRACK_ASK.test(question)) return "track";
  return null;
}

export function isOrderAgentQuestion(question: string, history: ChatTurn[] = [], state?: ChatOrderState | null): boolean {
  if (detectOrderIntent(question)) return true;
  if (extractOrderToken(question) && (state?.intent || historyLooksLikeOrders(history))) return true;
  if (parseTimeHint(question) && (state?.intent || historyLooksLikeOrders(history))) return true;
  if ((isConfirmText(question) || isDeclineText(question)) && (state?.pendingCancelOrderId || historyLooksLikeCancelConfirm(history))) return true;
  if (isAmbiguousFollowUp(question) && (state?.intent || historyLooksLikeOrders(history) || history.length > 1)) return true;
  if (ETA_FOLLOW.test(question) && (state?.selectedOrderId || historyLooksLikeOrders(history))) return true;
  if (state?.cancelStep || state?.pendingCancelOrderId) return true;
  return false;
}

function historyLooksLikeOrders(history: ChatTurn[]): boolean {
  return history.some((turn) => detectOrderIntent(turn.text) || /\bCM\d{4,}\b/i.test(turn.text));
}

function historyLooksLikeCancelConfirm(history: ChatTurn[]): boolean {
  const lastBot = [...history].reverse().find((turn) => turn.role === "assistant");
  return Boolean(lastBot && /haan\/nahi|yes\/no|confirm|cancel kar doon|should i cancel|रद्द कर दूँ/i.test(lastBot.text));
}

function inferState(history: ChatTurn[], incoming?: ChatOrderState | null): ChatOrderState {
  const state: ChatOrderState = { ...(incoming || {}) };
  if (!state.selectedOrderId) {
    for (const turn of [...history].reverse()) {
      if (turn.role !== "user") continue;
      const token = extractOrderToken(turn.text);
      if (token) {
        const row = getSqlite().prepare("SELECT id FROM orders WHERE upper(number) = ?").get(token) as { id: number } | undefined;
        if (row) {
          state.selectedOrderId = row.id;
          break;
        }
      }
    }
  }
  if (!state.intent) {
    for (const turn of [...history].reverse()) {
      const intent = detectOrderIntent(turn.text);
      if (intent) {
        state.intent = intent;
        break;
      }
    }
  }
  if (!state.pendingCancelOrderId && historyLooksLikeCancelConfirm(history) && state.selectedOrderId) {
    state.pendingCancelOrderId = state.selectedOrderId;
  }
  if (!state.apologizedOrderIds) state.apologizedOrderIds = [];
  return state;
}

function loginAsk(lang: ChatLang): ChatOrderResult {
  const reply = copy(
    lang,
    "Please log in with OTP to see or cancel your orders.",
    "अपने ऑर्डर देखने या रद्द करने के लिए OTP से लॉगिन करें।",
    "Apne orders dekhne ya cancel karne ke liye OTP se login karo.",
  );
  return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: null } };
}

function helpAction(orderId: number, lang: ChatLang): ChatAction {
  return {
    type: "need_help",
    label: copy(lang, "Need help", "Need help", "Need help"),
    href: `/orders/${orderId}/track`,
    orderId,
  };
}

function selectAction(order: ChatOrderChoice): ChatAction {
  return {
    type: "select_order",
    label: `${order.number} · ${order.itemsSummary} · ${order.placedAtLabel} · ${order.amountLabel}`,
    query: order.number,
    orderId: order.id,
  };
}

function orderLooksLate(card: ChatOrderCard, orderId: number): boolean {
  return orderIsLate(orderId) || card.isLate || (card.pastAim && isActiveCustomerOrder(card.status, card.deliveryStatus));
}

function lateApology(lang: ChatLang, card: ChatOrderCard): string {
  if (card.isLate || (card.pastAim && isActiveCustomerOrder(card.status, card.deliveryStatus))) {
    return copy(
      lang,
      `Sorry for the delay on ${card.number}.`,
      `${card.number} में देरी के लिए माफ़ कीजिए।`,
      `${card.number} delay ke liye sorry.`,
    );
  }
  return "";
}

function cancelPrompt(lang: ChatLang, number: string, late: boolean): string {
  if (late) {
    return copy(
      lang,
      `Sorry for the delay on ${number}. Why would you like to cancel?`,
      `${number} में देरी के लिए माफ़ कीजिए। आप रद्द क्यों करना चाहेंगे?`,
      `${number} delay ke liye sorry. Cancel kyun karna chahoge?`,
    );
  }
  return copy(lang, `Why would you like to cancel ${number}?`, `${number} रद्द क्यों करना चाहेंगे?`, `${number} cancel kyun karna chahoge?`);
}

function lateChoiceApology(lang: ChatLang, number: string): string {
  return copy(
    lang,
    `Sorry for the delay on ${number}. You can keep the order and we will waive the delivery charge, or cancel for a full refund.`,
    `${number} में देरी के लिए माफ़ कीजिए। आप ऑर्डर रख सकते हैं और हम डिलीवरी चार्ज माफ़ कर देंगे, या पूरा पैसा वापस लेकर रद्द कर सकते हैं।`,
    `${number} delay ke liye sorry. Order rakh sakte ho aur hum delivery charge maaf kar denge, ya poora refund lekar cancel kar sakte ho.`,
  );
}

function keepLateLabel(lang: ChatLang): string {
  return copy(lang, "Keep order — waive delivery charge", "ऑर्डर रखें — डिलीवरी चार्ज माफ़", "Order rakhein — delivery charge maaf");
}

function cancelLateLabel(lang: ChatLang): string {
  return copy(lang, "Cancel — full refund", "रद्द करें — पूरा पैसा वापस", "Cancel karein — poora paisa refund");
}

function commentPrompt(lang: ChatLang): string {
  return copy(lang, "Want to add a quick note? (Optional)", "एक छोटी सी बात लिखना चाहेंगे? (वैकल्पिक)", "Koi chhoti si baat likhna chahoge? (Optional)");
}

function skipCommentLabel(lang: ChatLang): string {
  return copy(lang, "Skip", "स्किप करें", "Skip karein");
}

function isSkipComment(question: string): boolean {
  return /^(skip|skip karein|skip karo|no|nahi|स्किप करें|नहीं)$/i.test(question.trim());
}

function commentStepResult(lang: ChatLang, orderId: number, state: ChatOrderState, reasonCode: string, reasonText?: string | null): ChatOrderResult {
  const reply = commentPrompt(lang);
  return {
    reply,
    displayText: reply,
    blocks: [{ type: "text", text: reply }, { type: "cancel_comment", orderId, skipLabel: skipCommentLabel(lang) }],
    actions: [{ type: "skip_cancel_comment", label: skipCommentLabel(lang), query: "skip", orderId }],
    state: { ...state, intent: "cancel", pendingCancelOrderId: orderId, cancelStep: "comment", cancelReasonCode: reasonCode, cancelReasonText: reasonText ?? state.cancelReasonText ?? null, lang },
  };
}

function lateChoiceResult(lang: ChatLang, order: OrderRow, state: ChatOrderState): ChatOrderResult {
  const apology = lateChoiceApology(lang, order.number);
  const keepLabel = keepLateLabel(lang);
  const cancelLabel = cancelLateLabel(lang);
  return {
    reply: apology,
    displayText: apology,
    blocks: [
      { type: "text", text: apology },
      { type: "late_options", orderId: order.id, apology: "", cancelLabel, keepLabel },
    ],
    actions: [
      { type: "keep_late_order", label: keepLabel, orderId: order.id, query: keepLabel },
      { type: "cancel_late_order", label: cancelLabel, orderId: order.id, query: cancelLabel },
    ],
    state: { ...state, intent: "cancel", selectedOrderId: order.id, pendingCancelOrderId: order.id, cancelStep: "late_choice", cancelReasonCode: "late", lang },
  };
}

function cancelAsk(lang: ChatLang, number: string): string {
  return copy(lang, `Should I cancel ${number}?`, `क्या मैं ${number} रद्द कर दूँ?`, `${number} cancel kar doon?`);
}

function detailsText(lang: ChatLang, card: ChatOrderCard): string {
  const extra = card.moreCount > 0 ? ` +${card.moreCount} more` : "";
  const eta = card.etaText ? ` ${card.etaText}.` : "";
  const rider = card.riderStatus && card.riderStatus !== card.statusLabel ? ` ${card.riderStatus}.` : "";
  return copy(
    lang,
    `${card.number}: ${card.firstItemName}${extra}. Placed ${card.placedAtLabel}. Status: ${card.statusLabel}.${eta}${rider} Amount ${card.amountLabel}.`,
    `${card.number}: ${card.firstItemName}${extra}। ${card.placedAtLabel} को ऑर्डर हुआ। स्टेटस: ${card.statusLabel}।${eta}${rider} राशि ${card.amountLabel}।`,
    `${card.number}: ${card.firstItemName}${extra}. ${card.placedAtLabel} ko order hua. Status: ${card.statusLabel}.${eta}${rider} Amount ${card.amountLabel}.`,
  );
}

function refundNote(lang: ChatLang, order: OrderRow): string {
  const paid = paidAmountPaise({
    id: order.id,
    customerId: order.customerId,
    totalPaise: order.totalPaise,
    refundPaise: 0,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    collectedPaise: null,
    razorpayPaymentId: null,
    walletPaidPaise: 0,
    isTest: 0,
  });
  if (order.paymentMethod === "cod" && paid <= 0) {
    return copy(
      lang,
      "This was cash on delivery, so nothing was charged and there is nothing to pay.",
      "यह कैश ऑन डिलीवरी था, इसलिए कोई राशि नहीं कटी और कुछ देना नहीं है।",
      "Yeh cash on delivery tha, isliye koi amount nahi kata aur kuch dena nahi hai.",
    );
  }
  return copy(
    lang,
    "A refund is never more than what was paid. Online payments, when enabled, are refunded to the original method.",
    "रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता। ऑनलाइन भुगतान चालू होने पर मूल माध्यम पर वापस जाता है।",
    "Refund kabhi bhi paid amount se zyada nahi hota. Online payment on ho to original method par wapas jata hai.",
  );
}

function resolveOrders(
  orders: OrderRow[],
  question: string,
  action: ChatClientAction | null | undefined,
  state: ChatOrderState,
): { match: OrderRow | null; matches: OrderRow[]; foreign: boolean } {
  if (action?.orderId) {
    const owned = orders.find((order) => order.id === action.orderId);
    if (owned) return { match: owned, matches: [owned], foreign: false };
    const exists = getSqlite().prepare("SELECT id, customer_id as customerId FROM orders WHERE id = ?").get(action.orderId) as
      | { id: number; customerId: number | null }
      | undefined;
    if (exists) return { match: null, matches: [], foreign: true };
  }
  const token = extractOrderToken(question);
  if (token) {
    const owned = orders.filter((order) => order.number.toUpperCase() === token || order.number.toUpperCase() === `CM${token.replace(/^CM/, "")}`);
    if (owned.length === 1) return { match: owned[0] || null, matches: owned, foreign: false };
    if (owned.length > 1) return { match: null, matches: owned, foreign: false };
    const exists = getSqlite().prepare("SELECT id FROM orders WHERE upper(number) = ?").get(token) as { id: number } | undefined;
    if (exists) return { match: null, matches: [], foreign: true };
    return { match: null, matches: [], foreign: false };
  }
  const hint = parseTimeHint(question);
  if (hint) {
    const matches = orders.filter((order) => matchesTime(order, hint));
    if (matches.length === 1) return { match: matches[0] || null, matches, foreign: false };
    return { match: null, matches, foreign: false };
  }
  if (state.selectedOrderId && (isConfirmText(question) || isDeclineText(question) || isAmbiguousFollowUp(question) || ETA_FOLLOW.test(question) || detectOrderIntent(question))) {
    const selected = orders.find((order) => order.id === state.selectedOrderId) || null;
    if (selected && !extractOrderToken(question) && !parseTimeHint(question)) return { match: selected, matches: selected ? [selected] : [], foreign: false };
  }
  return { match: null, matches: [], foreign: false };
}

function choicePrompt(lang: ChatLang, intent: ChatOrderIntent, choices: ChatOrderChoice[], state: ChatOrderState = {}): ChatOrderResult {
  const eligible = choices.filter((choice) => choice.eligible);
  const lines = choices
    .map((choice) => {
      const mark = intent === "cancel" && !choice.eligible ? ` (${choice.ineligibleReason})` : "";
      return `${choice.number} · ${choice.itemsSummary} · ${choice.placedAtLabel} · ${choice.amountLabel} · ${choice.statusLabel}${mark}`;
    })
    .join("\n");
  let displayText: string;
  if (intent === "cancel") {
    if (!eligible.length) {
      displayText = copy(
        lang,
        "None of these orders can be cancelled now. Open Need help on the order if you want support.",
        "इनमें से कोई ऑर्डर अब रद्द नहीं हो सकता। मदद के लिए ऑर्डर पर Need help खोलें।",
        "Inmein se koi order ab cancel nahi ho sakta. Madad ke liye order par Need help kholo.",
      );
    } else {
      displayText = copy(
        lang,
        "Which order should I cancel? Tap an order, or type the order ID or when it was placed.",
        "कौन सा ऑर्डर रद्द करूँ? ऑर्डर टैप करें, या ऑर्डर ID या समय लिखें।",
        "Kaunsa order cancel karun? Order tap karo, ya order ID ya time likho.",
      );
    }
  } else {
    displayText = copy(
      lang,
      "Which order should I check? Tap an order, or type the order ID or when it was placed.",
      "कौन सा ऑर्डर देखूँ? ऑर्डर टैप करें, या ऑर्डर ID या समय लिखें।",
      "Kaunsa order dekhun? Order tap karo, ya order ID ya time likho.",
    );
  }
  const reply = lines ? `${displayText}\n${lines}` : displayText;
  return {
    reply,
    displayText,
    blocks: [{ type: "text", text: displayText }, { type: "order_choices", orders: choices }],
    actions: choices.filter((choice) => intent !== "cancel" || choice.eligible).map(selectAction),
    state: {
      ...state,
      intent,
      selectedOrderId: eligible.length === 1 && intent === "cancel" ? eligible[0]!.id : null,
      pendingCancelOrderId: eligible.length === 1 && intent === "cancel" ? eligible[0]!.id : null,
      lang,
    },
  };
}

function cancelChoiceOrders(orders: OrderRow[]): OrderRow[] {
  const live = orders.filter((order) => !isClosedOrder(order));
  const eligible = live.filter((order) => customerCanCancel(order.id));
  const blocked = live.filter((order) => !customerCanCancel(order.id));
  return [...eligible, ...blocked];
}

function trackChoiceOrders(orders: OrderRow[]): OrderRow[] {
  const live = orders.filter((order) => isActiveCustomerOrder(order.status, order.deliveryStatus));
  const delivered = orders.filter((order) => isDeliveredCustomerOrder(order.status, order.deliveryStatus)).slice(0, 3);
  return [...live, ...delivered];
}

function followUpPrompt(lang: ChatLang, state: ChatOrderState): ChatOrderResult {
  const displayText = copy(
    lang,
    "What should I do next with your orders?",
    "आपके ऑर्डर के साथ आगे क्या करूँ?",
    "Aapke orders ke saath aage kya karun?",
  );
  const actions: ChatAction[] = [
    { type: "prompt", label: copy(lang, "Details of an order", "ऑर्डर की डिटेल", "Order ki detail"), query: copy(lang, "track my order", "मेरा ऑर्डर कहाँ है", "mera order kahan hai") },
    { type: "prompt", label: copy(lang, "Cancel an order", "ऑर्डर रद्द करें", "Order cancel karo"), query: copy(lang, "cancel my order", "मेरा ऑर्डर रद्द करो", "mera order cancel kar do") },
    { type: "prompt", label: copy(lang, "Track an order", "ऑर्डर ट्रैक करें", "Order track karo"), query: copy(lang, "where is my order", "ऑर्डर स्टेटस बताओ", "order status batao") },
  ];
  return {
    reply: displayText,
    displayText,
    blocks: [{ type: "text", text: displayText }],
    actions,
    state: { ...state, lang },
  };
}

function showOrder(lang: ChatLang, order: OrderRow, intent: ChatOrderIntent, customerId: number, state: ChatOrderState = {}): ChatOrderResult {
  const card = orderCard(order, lang);
  const alreadyApologized = apologizedIds(state).includes(order.id);
  const apology = alreadyApologized ? "" : lateApology(lang, card);
  const detail = detailsText(lang, card);
  const blocks: ChatBlock[] = [{ type: "order_card", order: card }];
  const actions: ChatAction[] = [{ type: "view_all", label: copy(lang, "Open order", "ऑर्डर खोलें", "Order kholo"), href: card.trackPath }];
  let displayText = apology;
  let nextState: ChatOrderState = { ...state, intent: intent === "live" ? "track" : intent, selectedOrderId: order.id, pendingCancelOrderId: null, lang };
  if (apology) nextState = withApology(nextState, order.id);

  if (intent === "cancel") {
    if (!customerCanOpenCancelSheet(order.id) && !customerCanCancel(order.id)) {
      const why = copy(
        lang,
        `${order.number} can no longer be cancelled because it is already closed.`,
        `${order.number} अब रद्द नहीं हो सकता क्योंकि यह बंद है।`,
        `${order.number} ab cancel nahi ho sakta kyunki yeh band hai.`,
      );
      displayText = [apology, why, copy(lang, "Open Need help on the order for a support case.", "सपोर्ट के लिए ऑर्डर पर Need help खोलें।", "Support ke liye order par Need help kholo.")].filter(Boolean).join(" ");
      blocks.push({ type: "need_help", orderId: order.id, href: card.trackPath, label: copy(lang, "Need help", "Need help", "Need help") });
      actions.push(helpAction(order.id, lang));
      const reply = `${displayText}\n${detail}`;
      return { reply, displayText, blocks: [{ type: "text", text: displayText }, ...blocks], actions, state: { ...nextState, intent: "cancel" } };
    }
    const preview = cancelPreview(order.id, lang);
    displayText = cancelPrompt(lang, order.number, orderLooksLate(card, order.id));
    const reasons = (preview?.reasons || []).map((row) => ({ id: row.code, label: row.label }));
    blocks.push({ type: "cancel_reason", reasons, orderId: order.id } as ChatBlock);
    for (const reason of reasons) {
      actions.push({ type: "select_cancel_reason", label: reason.label, orderId: order.id, reason: reason.id, query: reason.label });
    }
    const reply = `${displayText}\n${detail}`;
    return { reply, displayText, blocks: [{ type: "text", text: displayText }, ...blocks], actions, state: { ...nextState, intent: "cancel", pendingCancelOrderId: order.id, cancelStep: "reason" } };
  }

  if (orderLooksLate(card, order.id) && customerCanCancel(order.id)) {
    displayText = lateApology(lang, card) || copy(lang, `Sorry for the delay on ${order.number}.`, `${order.number} में देरी के लिए माफ़ कीजिए।`, `${order.number} delay ke liye sorry.`);
    blocks.push({
      type: "late_options",
      orderId: order.id,
      apology: "",
      cancelLabel: cancelLateLabel(lang),
      keepLabel: keepLateLabel(lang),
    });
  }
  if (!displayText) {
    displayText = copy(lang, `Here is ${order.number}.`, `यह रहा ${order.number}।`, `Yeh raha ${order.number}.`);
  }
  if (card.isLate || apology || card.pastAim) {
    blocks.push({ type: "need_help", orderId: order.id, href: card.trackPath, label: "Need help" });
    actions.push(helpAction(order.id, lang));
  }
  void customerId;
  const reply = `${displayText}\n${detail}`;
  return { reply, displayText, blocks: [{ type: "text", text: displayText }, ...blocks], actions, state: nextState };
}

function liveCountReply(lang: ChatLang, orders: OrderRow[]): ChatOrderResult {
  const live = orders.filter((order) => isActiveCustomerOrder(order.status, order.deliveryStatus));
  if (!live.length) {
    const reply = copy(lang, "You have 0 live orders.", "आपके 0 ऑर्डर लाइव हैं।", "Aapke 0 orders live hain.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "live", lang } };
  }
  const head =
    live.length === 1
      ? copy(lang, "You have 1 live order.", "आपका 1 ऑर्डर लाइव है।", "Aapka 1 order live hai.")
      : copy(lang, `You have ${live.length} live orders.`, `आपके ${live.length} ऑर्डर लाइव हैं।`, `Aapke ${live.length} orders live hain.`);
  const lines = live.map((order) => {
    const card = orderCard(order, lang);
    const late = card.isLate ? ` · ${card.etaText}` : "";
    return `${card.number} · ${card.firstItemName}${card.moreCount > 0 ? ` +${card.moreCount} more` : ""} · ${card.statusLabel}${late}`;
  });
  const reply = `${head}\n${lines.join("\n")}`;
  return {
    reply,
    displayText: reply,
    blocks: [{ type: "text", text: reply }, { type: "order_choices", orders: live.map((order) => choiceFrom(order, lang, false)) }],
    actions: live.map((order) => selectAction(choiceFrom(order, lang, false))),
    state: { intent: "live", lang },
  };
}

export function answerOrderChat(input: {
  question: string;
  lang?: string;
  history?: ChatTurn[];
  customerId?: number | null;
  state?: ChatOrderState | null;
  action?: ChatClientAction | null;
}): ChatOrderResult | null {
  const history = input.history || [];
  const siteLang = input.lang;
  const priorLang = input.state?.lang || null;
  const detectedLang = detectChatLang(input.question, siteLang, priorLang);
  const lang = input.action?.type && priorLang && detectedLang !== "hi" ? priorLang : detectedLang;
  const state = inferState(history, input.state);
  const intentNow = detectOrderIntent(input.question);
  const action = input.action || null;
  if (/delivery time|how long.{0,20}deliver|kitni der|delivery kab|डिलीवरी.{0,12}(कब|कितनी)/i.test(input.question) && !/\border\b|ऑर्डर|mera order/i.test(input.question) && !state.selectedOrderId) {
    return null;
  }

  if (!isOrderAgentQuestion(input.question, history, state) && !action?.type) return null;

  if (!input.customerId) {
    if (intentNow || isAmbiguousFollowUp(input.question) || action?.type) return loginAsk(lang);
    return null;
  }

  const orders = loadCustomerOrders(input.customerId);
  const intent: ChatOrderIntent = intentNow || state.intent || "track";

  if (isAmbiguousFollowUp(input.question) && !intentNow) {
    if (state.intent || historyLooksLikeOrders(history) || state.selectedOrderId) {
      return followUpPrompt(lang, state);
    }
    const clarify = copy(lang, "What should I help with — an order, delivery, or a product?", "किसमें मदद चाहिए — ऑर्डर, डिलीवरी, या प्रोडक्ट?", "Kis mein madad chahiye — order, delivery, ya product?");
    return { reply: clarify, displayText: clarify, blocks: [{ type: "text", text: clarify }], actions: [], state: { ...state, lang } };
  }

  if (intentNow === "live") return liveCountReply(lang, orders);

  if (action?.type === "keep_late_order" && (action.orderId || state.selectedOrderId)) {
    const orderId = action.orderId || state.selectedOrderId!;
    const kept = keepLateOrder(orderId);
    const reply = kept.ok
      ? copy(lang, "Done. Delivery charge is waived on this late order.", "हो गया। इस लेट ऑर्डर पर डिलीवरी चार्ज माफ़ है।", "Ho gaya. Is late order par delivery charge maaf hai.")
      : kept.messages[lang] || kept.messages.en;
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { ...state, intent: "track", selectedOrderId: orderId, pendingCancelOrderId: null, cancelStep: null, cancelReasonCode: null, lang } };
  }

  if ((action?.type === "cancel_late_order" || (state.cancelStep === "late_choice" && /cancel/i.test(input.question))) && (state.pendingCancelOrderId || action?.orderId || state.selectedOrderId)) {
    const orderId = action?.orderId || state.pendingCancelOrderId || state.selectedOrderId!;
    const order = orders.find((row) => row.id === orderId);
    if (!order || isClosedOrder(order)) {
      const reply = copy(lang, "This order is already cancelled.", "यह ऑर्डर पहले से रद्द है।", "Yeh order pehle se cancel hai.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", selectedOrderId: orderId, lang } };
    }
    return commentStepResult(lang, orderId, state, "late");
  }

  if ((action?.type === "select_cancel_reason" || state.cancelStep === "reason") && (state.pendingCancelOrderId || action?.orderId) && (action?.reason || action?.type === "select_cancel_reason")) {
    const orderId = action?.orderId || state.pendingCancelOrderId!;
    const order = orders.find((row) => row.id === orderId);
    if (!order || isClosedOrder(order)) {
      const reply = copy(lang, "This order is already cancelled.", "यह ऑर्डर पहले से रद्द है।", "Yeh order pehle se cancel hai.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", selectedOrderId: orderId, lang } };
    }
    const reasonCode = action?.reason || "";
    if (reasonCode === "other") {
      const reply = copy(lang, "Write the other reason.", "दूसरा कारण लिखें।", "Other reason likho.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { ...state, intent: "cancel", pendingCancelOrderId: orderId, cancelStep: "reason", cancelReasonCode: "other", lang } };
    }
    if (reasonCode === "late" && orderIsLate(orderId) && waiverView(orderId).deliveryFeeWaivedPaise <= 0) {
      return lateChoiceResult(lang, order, state);
    }
    return commentStepResult(lang, orderId, state, reasonCode);
  }

  if (state.cancelReasonCode === "other" && !state.cancelReasonText && state.pendingCancelOrderId && state.cancelStep === "reason") {
    return commentStepResult(lang, state.pendingCancelOrderId, { ...state, cancelReasonText: input.question.trim().slice(0, 300) }, "other", input.question.trim().slice(0, 300));
  }

  if ((state.cancelStep === "comment" || action?.type === "skip_cancel_comment") && (state.pendingCancelOrderId || action?.orderId) && !isConfirmText(input.question)) {
    const orderId = action?.orderId || state.pendingCancelOrderId!;
    const comment = action?.type === "skip_cancel_comment" || isSkipComment(input.question) ? "" : input.question.trim().slice(0, 300);
    const preview = cancelPreview(orderId, lang);
    const reply = preview?.confirmNote || copy(lang, "Confirm cancel?", "रद्द करना पक्का?", "Cancel confirm?");
    return {
      reply,
      displayText: reply,
      blocks: [{ type: "text", text: reply }, { type: "confirm_cancel", orderId, number: "", confirmLabel: copy(lang, "Yes", "हाँ", "Haan"), declineLabel: copy(lang, "No", "नहीं", "Nahi") }],
      actions: [
        { type: "confirm_cancel", label: copy(lang, "Yes", "हाँ", "Haan"), query: lang === "hi" ? "हाँ" : "haan", orderId },
        { type: "decline_cancel", label: copy(lang, "No", "नहीं", "Nahi"), query: lang === "hi" ? "नहीं" : "nahi", orderId },
      ],
      state: { ...state, pendingCancelOrderId: orderId, cancelStep: "confirm", cancelComment: comment, lang },
    };
  }

  if ((isConfirmText(input.question) || action?.type === "confirm_cancel") && (state.pendingCancelOrderId || action?.orderId)) {
    const orderId = action?.orderId || state.pendingCancelOrderId;
    const order = orders.find((row) => row.id === orderId);
    if (!order) {
      const reply = copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", lang } };
    }
    if (!state.cancelReasonCode) return showOrder(lang, order, "cancel", input.customerId, state);
    const cancelled = customerCancelOrder(order.id, `customer:${input.customerId}`, {
      reasonCode: state.cancelReasonCode,
      reasonText: state.cancelReasonText || "",
      comment: state.cancelComment || "",
      confirmExchange: state.cancelReasonCode === "wrong_material" || state.cancelReasonCode === "wrong_item",
      confirmAddress: false,
    });
    if (!cancelled.ok) {
      const reply = cancelled.messages[lang] || cancelled.messages.en;
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [helpAction(order.id, lang)], state: { intent: "cancel", selectedOrderId: order.id, lang } };
    }
    if (cancelled.cancelled === false) {
      const reply = cancelled.guidance?.[lang] || cancelled.guidance?.en || copy(lang, "This order was not cancelled.", "यह ऑर्डर रद्द नहीं हुआ।", "Yeh order cancel nahi hua.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }, { type: "need_help", orderId: order.id, href: `/orders/${order.id}/track`, label: "Need help" }], actions: [helpAction(order.id, lang)], state: { intent: "cancel", selectedOrderId: order.id, pendingCancelOrderId: null, cancelStep: null, lang } };
    }
    const reply = copy(
      lang,
      `${order.number} is cancelled. ${refundNote(lang, order)}`,
      `${order.number} रद्द हो गया। ${refundNote(lang, order)}`,
      `${order.number} cancel ho gaya. ${refundNote(lang, order)}`,
    );
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", selectedOrderId: order.id, pendingCancelOrderId: null, lang, apologizedOrderIds: apologizedIds(state) } };
  }

  if ((isDeclineText(input.question) || action?.type === "decline_cancel") && (state.pendingCancelOrderId || action?.orderId)) {
    const reply = copy(lang, "Okay, I did not cancel the order.", "ठीक है, ऑर्डर रद्द नहीं किया।", "Theek hai, order cancel nahi kiya.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", selectedOrderId: state.pendingCancelOrderId || action?.orderId || null, pendingCancelOrderId: null, lang, apologizedOrderIds: apologizedIds(state) } };
  }

  const resolved = resolveOrders(orders, input.question, action, state);
  if (resolved.foreign) {
    const reply = copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent, lang } };
  }
  if (resolved.matches.length > 1) {
    const intentForChoices = intent === "cancel" ? "cancel" : "track";
    const matched = intentForChoices === "cancel" ? cancelChoiceOrders(resolved.matches) : resolved.matches;
    return choicePrompt(
      lang,
      intentForChoices,
      matched.map((order) => choiceFrom(order, lang, intentForChoices === "cancel")),
      state,
    );
  }
  if (resolved.match) return showOrder(lang, resolved.match, intent === "cancel" || state.intent === "cancel" ? "cancel" : "track", input.customerId, state);

  if (intent === "cancel") {
    const recent = cancelChoiceOrders(orders);
    if (!recent.length) {
      const reply = copy(lang, "There are no orders on this account to cancel.", "इस अकाउंट पर रद्द करने के लिए कोई ऑर्डर नहीं है।", "Is account par cancel karne ke liye koi order nahi hai.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", lang } };
    }
    const eligible = recent.filter((order) => customerCanCancel(order.id));
    if (!eligible.length) {
      const first = recent[0]!;
      const prompt = choicePrompt(lang, "cancel", recent.map((order) => choiceFrom(order, lang, true)), state);
      return {
        ...prompt,
        blocks: [...prompt.blocks, { type: "need_help", orderId: first.id, href: `/orders/${first.id}/track`, label: "Need help" }],
        actions: [helpAction(first.id, lang)],
      };
    }
    return choicePrompt(lang, "cancel", recent.map((order) => choiceFrom(order, lang, true)), state);
  }

  if (!orders.length) {
    const reply = copy(lang, "There are no orders on this account yet.", "इस अकाउंट पर अभी कोई ऑर्डर नहीं है।", "Is account par abhi koi order nahi hai.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "track", lang } };
  }
  return choicePrompt(lang, "track", trackChoiceOrders(orders).map((order) => choiceFrom(order, lang, false)), state);
}

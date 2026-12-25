import { customerCanCancel, customerCancelOrder } from "./customer-cancel";
import { getSqlite } from "./db";
import { formatInr, formatWhen, istDay } from "./money";
import { loadOrderCard, shortProductName } from "./order-display";
import { computeEtaState, customerFacingEta, isActiveCustomerOrder, statusChipLabel } from "./order-tracking";
import { paidAmountPaise } from "./refunds";
import { getSetting } from "./settings";
import type { ChatTurn } from "./chat-paint";
import { detectChatLang, isAmbiguousFollowUp, isConfirmText, isDeclineText, type ChatLang } from "./chat-lang";
export type ChatAction = {
  type: "prompt" | "category" | "view_all" | "select_order" | "confirm_cancel" | "decline_cancel" | "need_help";
  label: string;
  href?: string;
  query?: string;
  categorySlug?: string | null;
  total?: number;
  orderId?: number;
};

export type ChatOrderIntent = "cancel" | "track" | "live" | "status";

export type ChatOrderState = {
  intent?: ChatOrderIntent | null;
  selectedOrderId?: number | null;
  pendingCancelOrderId?: number | null;
  lang?: ChatLang | null;
};

export type ChatClientAction = {
  type?: string;
  orderId?: number;
  query?: string;
};

export type ChatOrderChoice = {
  id: number;
  number: string;
  itemsSummary: string;
  firstItemName: string;
  moreCount: number;
  imageUrl: string | null;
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

export type ChatBlock =
  | { type: "text"; text: string }
  | { type: "order_choices"; orders: ChatOrderChoice[] }
  | { type: "order_card"; order: ChatOrderCard }
  | { type: "confirm_cancel"; orderId: number; number: string; confirmLabel: string; declineLabel: string }
  | { type: "need_help"; orderId: number; href: string; label: string };

export type ChatOrderResult = {
  reply: string;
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
    riderStatus: copy(lang, "Rider not assigned yet", "राइडर अभी असाइन नहीं हुआ", "Rider abhi assign nahi hua"),
  };
}

function choiceFrom(order: OrderRow, lang: ChatLang, forCancel: boolean): ChatOrderChoice {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const first = card.items[0];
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
    imageUrl: first?.imageUrl || null,
    placedAt: order.createdAt,
    placedAtLabel: formatWhen(order.createdAt),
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
  const eta = customerFacingEta(order, lang);
  const rider = riderStatusText(lang, order);
  return {
    id: order.id,
    number: order.number,
    itemsSummary: card.itemsSummary,
    firstItemName: first ? shortProductName(first.name) : "",
    moreCount: Math.max(0, card.items.length - 1),
    imageUrl: first?.imageUrl || null,
    placedAt: order.createdAt,
    placedAtLabel: formatWhen(order.createdAt),
    totalPaise: order.totalPaise,
    amountLabel: formatInr(order.totalPaise),
    status: order.status,
    deliveryStatus: order.deliveryStatus,
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    etaText: eta.etaText,
    etaState: eta.etaState,
    isLate: eta.isLate,
    pastAim: computeEtaState(order).etaState === "overdue",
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
  return state;
}

function loginAsk(lang: ChatLang): ChatOrderResult {
  const reply = copy(
    lang,
    "Please log in with OTP to see or cancel your orders.",
    "अपने ऑर्डर देखने या रद्द करने के लिए OTP से लॉगिन करें।",
    "Apne orders dekhne ya cancel karne ke liye OTP se login karo.",
  );
  return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: null } };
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

function lateApology(lang: ChatLang, card: ChatOrderCard): string {
  if (card.isLate) {
    return copy(
      lang,
      `Sorry, ${card.number} is running late. The rider is already out for delivery and should arrive soon. You can open Need help if you want us to check.`,
      `माफ़ कीजिए, ${card.number} में देरी हो रही है। राइडर डिलीवरी के लिए निकल चुका है और जल्द पहुँचना चाहिए। जाँच के लिए Need help खोल सकते हैं।`,
      `Maaf kijiye, ${card.number} late chal raha hai. Rider delivery ke liye nikal chuka hai aur jaldi pahunchna chahiye. Check ke liye Need help khol sakte ho.`,
    );
  }
  if (card.pastAim && isActiveCustomerOrder(card.status, card.deliveryStatus)) {
    const next = card.riderName
      ? card.riderStatus
      : copy(lang, "A rider will be assigned as soon as the warehouse hands the order over.", "वेयरहाउस हैंडओवर के बाद राइडर असाइन होगा।", "Warehouse handover ke baad rider assign hoga.");
    return copy(
      lang,
      `Sorry, ${card.number} is taking longer than the delivery aim. Current status is ${card.statusLabel}. ${next} You can open Need help if you want us to check.`,
      `माफ़ कीजिए, ${card.number} डिलीवरी लक्ष्य से अधिक समय ले रहा है। अभी स्टेटस ${card.statusLabel} है। ${next} जाँच के लिए Need help खोल सकते हैं।`,
      `Maaf kijiye, ${card.number} delivery aim se zyada time le raha hai. Abhi status ${card.statusLabel} hai. ${next} Check ke liye Need help khol sakte ho.`,
    );
  }
  return "";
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
    totalPaise: order.totalPaise,
    refundPaise: 0,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    collectedPaise: null,
    razorpayPaymentId: null,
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

function choicePrompt(lang: ChatLang, intent: ChatOrderIntent, choices: ChatOrderChoice[]): ChatOrderResult {
  const eligible = choices.filter((choice) => choice.eligible);
  const lines = choices
    .map((choice) => {
      const mark = intent === "cancel" && !choice.eligible ? ` (${choice.ineligibleReason})` : "";
      return `${choice.number} · ${choice.itemsSummary} · ${choice.placedAtLabel} · ${choice.amountLabel} · ${choice.statusLabel}${mark}`;
    })
    .join("\n");
  let reply: string;
  if (intent === "cancel") {
    if (!eligible.length) {
      reply = copy(
        lang,
        `None of these orders can be cancelled now. ${choices[0]?.ineligibleReason || "They are already handed over, delivered, or cancelled."} Open Need help on the order if you want support.`,
        `इनमें से कोई ऑर्डर अब रद्द नहीं हो सकता। ${choices[0]?.ineligibleReason || ""} मदद के लिए ऑर्डर पर Need help खोलें।`,
        `Inmein se koi order ab cancel nahi ho sakta. ${choices[0]?.ineligibleReason || ""} Madad ke liye order par Need help kholo.`,
      );
    } else if (eligible.length === 1) {
      const only = eligible[0]!;
      reply = copy(
        lang,
        `Which order should I cancel? You can tap an order, or type the order ID or when it was placed.\n${lines}\n${only.number} cancel kar doon? Yes/No`,
        `कौन सा ऑर्डर रद्द करूँ? ऑर्डर टैप करें, या ऑर्डर ID या समय लिखें।\n${lines}\n${only.number} रद्द कर दूँ? हाँ/नहीं`,
        `Kaunsa order cancel karun? Order tap karo, ya order ID ya time likho.\n${lines}\n${only.number} cancel kar doon? Haan/Nahi`,
      );
    } else {
      reply = copy(
        lang,
        `Which order should I cancel? Tap an order, or type the order ID or when it was placed.\n${lines}`,
        `कौन सा ऑर्डर रद्द करूँ? ऑर्डर टैप करें, या ऑर्डर ID या समय लिखें।\n${lines}`,
        `Kaunsa order cancel karun? Order tap karo, ya order ID ya time likho.\n${lines}`,
      );
    }
  } else {
    reply = copy(
      lang,
      `Which order should I check? Tap an order, or type the order ID or when it was placed.\n${lines}`,
      `कौन सा ऑर्डर देखूँ? ऑर्डर टैप करें, या ऑर्डर ID या समय लिखें।\n${lines}`,
      `Kaunsa order dekhun? Order tap karo, ya order ID ya time likho.\n${lines}`,
    );
  }
  const shown = intent === "cancel" ? choices : choices;
  return {
    reply,
    blocks: [{ type: "text", text: reply }, { type: "order_choices", orders: shown }],
    actions: shown.filter((choice) => intent !== "cancel" || choice.eligible).map(selectAction),
    state: { intent, selectedOrderId: eligible.length === 1 && intent === "cancel" ? eligible[0]!.id : null, pendingCancelOrderId: eligible.length === 1 && intent === "cancel" ? eligible[0]!.id : null, lang },
  };
}

function showOrder(lang: ChatLang, order: OrderRow, intent: ChatOrderIntent, customerId: number): ChatOrderResult {
  const card = orderCard(order, lang);
  const apology = lateApology(lang, card);
  const detail = detailsText(lang, card);
  const blocks: ChatBlock[] = [{ type: "order_card", order: card }];
  const actions: ChatAction[] = [{ type: "view_all", label: copy(lang, "Open order", "ऑर्डर खोलें", "Order kholo"), href: card.trackPath }];
  let reply = apology ? `${apology}\n${detail}` : detail;

  if (intent === "cancel") {
    if (!customerCanCancel(order.id)) {
      const why =
        getSetting("customer_cancel_before_handover") !== "true"
          ? copy(lang, "Customer cancel is switched off.", "ग्राहक द्वारा रद्द करना बंद है।", "Customer cancel band hai.")
          : copy(
              lang,
              `${order.number} can no longer be cancelled because it is already handed to the rider or closed.`,
              `${order.number} अब रद्द नहीं हो सकता क्योंकि यह राइडर को सौंपा जा चुका है या बंद है।`,
              `${order.number} ab cancel nahi ho sakta kyunki yeh rider ko handover ho chuka hai ya band hai.`,
            );
      reply = `${reply}\n${why} ${copy(lang, "Open Need help on the order for a support case.", "सपोर्ट के लिए ऑर्डर पर Need help खोलें।", "Support ke liye order par Need help kholo.")}`;
      blocks.push({ type: "need_help", orderId: order.id, href: card.trackPath, label: "Need help" });
      actions.push(helpAction(order.id, lang));
      return { reply, blocks: [{ type: "text", text: reply }, ...blocks], actions, state: { intent, selectedOrderId: order.id, pendingCancelOrderId: null, lang } };
    }
    const ask = copy(
      lang,
      `${order.number} cancel kar doon? Yes/No`,
      `${order.number} रद्द कर दूँ? हाँ/नहीं`,
      `${order.number} cancel kar doon? Haan/Nahi`,
    );
    reply = `${reply}\n${ask}`;
    blocks.push({
      type: "confirm_cancel",
      orderId: order.id,
      number: order.number,
      confirmLabel: copy(lang, "Yes", "हाँ", "Haan"),
      declineLabel: copy(lang, "No", "नहीं", "Nahi"),
    });
    actions.push(
      { type: "confirm_cancel", label: copy(lang, "Yes", "हाँ", "Haan"), query: lang === "hi" ? "हाँ" : lang === "hinglish" ? "haan" : "yes", orderId: order.id },
      { type: "decline_cancel", label: copy(lang, "No", "नहीं", "Nahi"), query: lang === "hi" ? "नहीं" : lang === "hinglish" ? "nahi" : "no", orderId: order.id },
    );
    return { reply, blocks: [{ type: "text", text: reply }, ...blocks], actions, state: { intent: "cancel", selectedOrderId: order.id, pendingCancelOrderId: order.id, lang } };
  }

  if (card.isLate || apology) {
    blocks.push({ type: "need_help", orderId: order.id, href: card.trackPath, label: "Need help" });
    actions.push(helpAction(order.id, lang));
  }
  void customerId;
  return { reply, blocks: [{ type: "text", text: reply }, ...blocks], actions, state: { intent: intent === "live" ? "track" : intent, selectedOrderId: order.id, pendingCancelOrderId: null, lang } };
}

function liveCountReply(lang: ChatLang, orders: OrderRow[]): ChatOrderResult {
  const live = orders.filter((order) => isActiveCustomerOrder(order.status, order.deliveryStatus));
  if (!live.length) {
    const reply = copy(lang, "You have 0 live orders.", "आपके 0 ऑर्डर लाइव हैं।", "Aapke 0 orders live hain.");
    return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "live", lang } };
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
  const lang = detectChatLang(input.question, siteLang, priorLang);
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
    const lastUser = [...history].reverse().find((turn) => turn.role === "user");
    if (state.intent === "live" || (lastUser && LIVE_ASK.test(lastUser.text))) {
      const live = liveCountReply(lang, orders);
      const clarify = copy(lang, "Do you want the live order count again, or details of one order?", "क्या फिर से लाइव ऑर्डर गिनती चाहिए, या किसी एक ऑर्डर की डिटेल?", "Kya phir se live order count chahiye, ya kisi ek order ki detail?");
      return { ...live, reply: `${clarify}\n${live.reply}` };
    }
    if (state.selectedOrderId) {
      const selected = orders.find((order) => order.id === state.selectedOrderId);
      if (selected) {
        const follow = showOrder(lang, selected, state.intent === "cancel" ? "cancel" : "track", input.customerId);
        const clarify = copy(
          lang,
          `Do you want the latest status of ${selected.number}, or should I cancel it?`,
          `क्या आप ${selected.number} का ताज़ा स्टेटस चाहते हैं, या उसे रद्द करूँ?`,
          `Kya aap ${selected.number} ka latest status chahte ho, ya use cancel karun?`,
        );
        return { ...follow, reply: `${clarify}\n${follow.reply}`, blocks: [{ type: "text", text: clarify }, ...follow.blocks] };
      }
    }
    if (state.intent || historyLooksLikeOrders(history)) {
      return choicePrompt(lang, state.intent === "cancel" ? "cancel" : "track", orders.slice(0, 8).map((order) => choiceFrom(order, lang, state.intent === "cancel")));
    }
    const clarify = copy(lang, "What should I help with — an order, delivery, or a product?", "किसमें मदद चाहिए — ऑर्डर, डिलीवरी, या प्रोडक्ट?", "Kis mein madad chahiye — order, delivery, ya product?");
    return { reply: clarify, blocks: [{ type: "text", text: clarify }], actions: [], state: { ...state, lang } };
  }

  if (intentNow === "live") return liveCountReply(lang, orders);

  if ((isConfirmText(input.question) || action?.type === "confirm_cancel") && (state.pendingCancelOrderId || action?.orderId)) {
    const orderId = action?.orderId || state.pendingCancelOrderId;
    const order = orders.find((row) => row.id === orderId);
    if (!order) {
      const reply = copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.");
      return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", lang } };
    }
    if (!customerCanCancel(order.id)) return showOrder(lang, order, "cancel", input.customerId);
    const cancelled = customerCancelOrder(order.id, `customer:${input.customerId}`, "Customer cancelled from Ask Conmart AI");
    if (!cancelled.ok) {
      const reply = cancelled.messages[lang] || cancelled.messages.en;
      return { reply, blocks: [{ type: "text", text: reply }], actions: [helpAction(order.id, lang)], state: { intent: "cancel", selectedOrderId: order.id, lang } };
    }
    const reply = copy(
      lang,
      `${order.number} is cancelled. ${refundNote(lang, order)}`,
      `${order.number} रद्द हो गया। ${refundNote(lang, order)}`,
      `${order.number} cancel ho gaya. ${refundNote(lang, order)}`,
    );
    return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", selectedOrderId: order.id, pendingCancelOrderId: null, lang } };
  }

  if ((isDeclineText(input.question) || action?.type === "decline_cancel") && (state.pendingCancelOrderId || action?.orderId)) {
    const reply = copy(lang, "Okay, I did not cancel the order.", "ठीक है, ऑर्डर रद्द नहीं किया।", "Theek hai, order cancel nahi kiya.");
    return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", selectedOrderId: state.pendingCancelOrderId || action?.orderId || null, pendingCancelOrderId: null, lang } };
  }

  const resolved = resolveOrders(orders, input.question, action, state);
  if (resolved.foreign) {
    const reply = copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.");
    return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent, lang } };
  }
  if (resolved.matches.length > 1) {
    return choicePrompt(
      lang,
      intent === "cancel" ? "cancel" : "track",
      resolved.matches.map((order) => choiceFrom(order, lang, intent === "cancel")),
    );
  }
  if (resolved.match) return showOrder(lang, resolved.match, intent === "cancel" || state.intent === "cancel" ? "cancel" : "track", input.customerId);

  if (intent === "cancel") {
    const recent = orders.slice(0, 8);
    if (!recent.length) {
      const reply = copy(lang, "There are no orders on this account to cancel.", "इस अकाउंट पर रद्द करने के लिए कोई ऑर्डर नहीं है।", "Is account par cancel karne ke liye koi order nahi hai.");
      return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "cancel", lang } };
    }
    const eligible = recent.filter((order) => customerCanCancel(order.id));
    if (!eligible.length) {
      const reasons = recent
        .slice(0, 4)
        .map((order) => `${order.number}: ${choiceFrom(order, lang, true).ineligibleReason}`)
        .join(" ");
      const reply = copy(
        lang,
        `None of your orders can be cancelled now. ${reasons} Open Need help on the order for a support case.`,
        `आपका कोई ऑर्डर अब रद्द नहीं हो सकता। ${reasons} सपोर्ट के लिए ऑर्डर पर Need help खोलें।`,
        `Aapka koi order ab cancel nahi ho sakta. ${reasons} Support ke liye order par Need help kholo.`,
      );
      const first = recent[0]!;
      return {
        reply,
        blocks: [
          { type: "text", text: reply },
          { type: "order_choices", orders: recent.map((order) => choiceFrom(order, lang, true)) },
          { type: "need_help", orderId: first.id, href: `/orders/${first.id}/track`, label: "Need help" },
        ],
        actions: [helpAction(first.id, lang)],
        state: { intent: "cancel", lang },
      };
    }
    return choicePrompt(lang, "cancel", recent.map((order) => choiceFrom(order, lang, true)));
  }

  if (!orders.length) {
    const reply = copy(lang, "There are no orders on this account yet.", "इस अकाउंट पर अभी कोई ऑर्डर नहीं है।", "Is account par abhi koi order nahi hai.");
    return { reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "track", lang } };
  }
  return choicePrompt(lang, "track", orders.slice(0, 8).map((order) => choiceFrom(order, lang, false)));
}

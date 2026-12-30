import { getSqlite } from "./db";
import { formatChatWhen, formatInr } from "./money";
import { loadOrderCard } from "./order-display";
import { isDeliveredCustomerOrder, statusChipLabel } from "./order-tracking";
import { listSupportCasesForOrder } from "./support-cases";
import { getSetting } from "./settings";
import { paidAmountPaise } from "./refunds";
import type { ChatTurn } from "./chat-paint";
import { detectChatLang, type ChatLang } from "./chat-lang";
import type { ChatAction, ChatClientAction, ChatOrderChoice, ChatOrderResult, ChatOrderState } from "./chat-orders";
import { returnWindowCopy, walletEnabled } from "./return-policy";
import { isReturnPolicyQuestion } from "./chat-return-policy";

const REFUND_ASK =
  /\brefund\b|paisa wapas|paise wapas|paise kab|refund kaise|refund kab|procedure|kab milega|रिफंड|पैसे वापस|वापसी|refund milega|refund kaise milega/i;
const FOLLOW_UP = /^(ok|okay|theek|haan|yes)?[\s,.-]*(but )?(what is the |the )?procedure|procedure kya|kaise hoga|phir kya|aage kya|steps?\b|kaise milega/i;
const RETURN_START = /return shuru|start return|return start|wapas karna|return karna/i;

type OrderRow = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  createdAt: string;
  totalPaise: number;
  paymentMethod: string;
  paymentStatus: string;
  walletPaidPaise: number;
  refundPaise: number;
  customerId: number | null;
};

function copy(lang: ChatLang, en: string, hi: string, hinglish: string): string {
  if (lang === "hi") return hi;
  if (lang === "hinglish") return hinglish;
  return en;
}

export function refundMethodCopy(lang: ChatLang): string {
  const key = lang === "hi" ? "refund_method_hi" : lang === "hinglish" ? "refund_method_hinglish" : "refund_method_en";
  const stored = (getSetting(key) || "").trim();
  if (stored) return stored;
  if (walletEnabled()) {
    return copy(
      lang,
      "The refund is credited to your Conmart Wallet. It is not sent to a bank, card, or UPI.",
      "रिफंड आपके Conmart Wallet में जुड़ता है। बैंक, कार्ड या UPI में नहीं जाता।",
      "Refund aapke Conmart Wallet mein credit hota hai. Bank, card ya UPI mein nahi jata.",
    );
  }
  return copy(
    lang,
    "The store will confirm the refund method with you. A refund is never more than what was paid.",
    "स्टोर रिफंड का तरीका आपसे तय करेगा। रिफंड कभी भी भुगतान की गई राशि से अधिक नहीं होता।",
    "Store refund ka tareeka aapse confirm karega. Refund kabhi bhi paid amount se zyada nahi hota.",
  );
}

function historyLooksLikeRefund(history: ChatTurn[]): boolean {
  return history.some((turn) => REFUND_ASK.test(turn.text) || /refund|paisa wapas|रिफंड/i.test(turn.text));
}

export function isRefundAgentQuestion(question: string, history: ChatTurn[] = [], state?: ChatOrderState | null): boolean {
  if (state?.intent === "return" || state?.intent === "cancel" || state?.cancelStep || state?.pendingCancelOrderId) return false;
  if (isReturnPolicyQuestion(question)) return false;
  if (REFUND_ASK.test(question)) return true;
  if ((state?.intent === "refund" || historyLooksLikeRefund(history)) && (FOLLOW_UP.test(question) || /\bCM[A-Z0-9]{3,}\b/i.test(question) || RETURN_START.test(question))) {
    return true;
  }
  return false;
}

function loadOrders(customerId: number): OrderRow[] {
  return getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, COALESCE(o.delivery_status, '') as deliveryStatus, o.created_at as createdAt,
              o.total_paise as totalPaise, o.payment_method as paymentMethod, o.payment_status as paymentStatus,
              COALESCE(o.wallet_paid_paise, 0) as walletPaidPaise, COALESCE(o.refund_paise, 0) as refundPaise, o.customer_id as customerId
       FROM orders o WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 30`,
    )
    .all(customerId) as OrderRow[];
}

function choiceFrom(order: OrderRow, lang: ChatLang): ChatOrderChoice {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  return {
    id: order.id,
    number: order.number,
    itemsSummary: card.itemsSummary,
    firstItemName: card.items[0]?.name || "",
    moreCount: Math.max(0, card.items.length - 1),
    imageUrl: card.items[0]?.imageUrl || null,
    imageUrl320: card.items[0]?.imageUrl || null,
    placedAt: order.createdAt,
    placedAtLabel: formatChatWhen(order.createdAt, lang),
    totalPaise: order.totalPaise,
    amountLabel: formatInr(order.totalPaise),
    status: order.status,
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    eligible: true,
    ineligibleReason: "",
  };
}

function ranked(orders: OrderRow[]): OrderRow[] {
  const delivered = orders.filter((order) => isDeliveredCustomerOrder(order.status, order.deliveryStatus));
  const cancelled = orders.filter((order) => order.status === "cancelled" || order.deliveryStatus.toUpperCase() === "CANCELLED");
  const rest = orders.filter((order) => !delivered.includes(order) && !cancelled.includes(order));
  return [...delivered, ...cancelled, ...rest].slice(0, 8);
}

function loginAsk(lang: ChatLang): ChatOrderResult {
  const reply = copy(lang, "Please log in with OTP to check a refund.", "रिफंड देखने के लिए OTP से लॉगिन करें।", "Refund dekhne ke liye OTP se login karo.");
  return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "refund", lang } };
}

function paidPaise(order: OrderRow): number {
  return paidAmountPaise({
    id: order.id,
    customerId: order.customerId,
    totalPaise: order.totalPaise,
    refundPaise: order.refundPaise,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    collectedPaise: null,
    razorpayPaymentId: null,
    walletPaidPaise: order.walletPaidPaise,
    isTest: 0,
  });
}

function explain(lang: ChatLang, order: OrderRow): ChatOrderResult {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const delivered = isDeliveredCustomerOrder(order.status, order.deliveryStatus);
  const cancelled = order.status === "cancelled" || order.deliveryStatus.toUpperCase() === "CANCELLED";
  const paid = paidPaise(order);
  const cases = order.customerId ? listSupportCasesForOrder(order.id, order.customerId) : [];
  const latest = cases[0];
  const method = refundMethodCopy(lang);
  let displayText = "";
  const actions: ChatAction[] = [];
  const blocks: ChatOrderResult["blocks"] = [{ type: "order_card", order: {
    id: order.id,
    number: order.number,
    itemsSummary: card.itemsSummary,
    firstItemName: card.items[0]?.name || "",
    moreCount: Math.max(0, card.items.length - 1),
    imageUrl: card.items[0]?.imageUrl || null,
    imageUrl320: card.items[0]?.imageUrl || null,
    placedAt: order.createdAt,
    placedAtLabel: formatChatWhen(order.createdAt, lang),
    totalPaise: order.totalPaise,
    amountLabel: formatInr(order.totalPaise),
    status: order.status,
    deliveryStatus: order.deliveryStatus,
    statusLabel: statusChipLabel(lang, order.status, order.deliveryStatus),
    etaText: "",
    etaState: "none",
    isLate: false,
    pastAim: false,
    riderStatus: "",
    riderName: "",
    trackPath: `/orders/${order.id}/track`,
    canCancel: false,
    paymentMethod: order.paymentMethod,
  } }];

  if (!delivered && !cancelled) {
    displayText = copy(
      lang,
      `${order.number} is not delivered yet. This is cash on delivery, so nothing has been paid and no refund is needed. You can cancel with a reason, or track the order.`,
      `${order.number} अभी डिलीवर नहीं हुआ। यह कैश ऑन डिलीवरी है, इसलिए कुछ भुगतान नहीं हुआ और रिफंड की ज़रूरत नहीं। कारण बताकर रद्द कर सकते हैं, या ऑर्डर ट्रैक करें।`,
      `${order.number} abhi deliver nahi hua. Yeh cash on delivery hai, isliye kuch pay nahi hua aur refund ki zarurat nahi. Reason bata kar cancel kar sakte ho, ya order track karo.`,
    );
    actions.push(
      { type: "prompt", label: copy(lang, "Cancel this order", "यह ऑर्डर रद्द करें", "Yeh order cancel karo"), query: `cancel ${order.number}`, orderId: order.id },
      { type: "prompt", label: copy(lang, "Track this order", "यह ऑर्डर ट्रैक करें", "Yeh order track karo"), query: `track ${order.number}`, orderId: order.id },
    );
  } else if (cancelled) {
    if (paid > 0 || order.walletPaidPaise > 0) {
      const amount = formatInr(Math.max(paid, order.walletPaidPaise));
      displayText = copy(
        lang,
        `${order.number} was cancelled before delivery. ${amount} that was prepaid or paid from the wallet is credited back to the Conmart Wallet. Status: ${order.refundPaise > 0 || order.walletPaidPaise > 0 ? "credited or pending wallet credit" : "pending"}. ${method}`,
        `${order.number} डिलीवरी से पहले रद्द हुआ। प्रीपेड या वॉलेट से दी गई ${amount} राशि Conmart Wallet में वापस जाती है। ${method}`,
        `${order.number} delivery se pehle cancel hua. Prepaid ya wallet se di gayi ${amount} amount Conmart Wallet mein wapas jati hai. ${method}`,
      );
    } else {
      displayText = copy(
        lang,
        `${order.number} was cancelled before delivery. This was cash on delivery, so nothing was paid and no refund is due.`,
        `${order.number} डिलीवरी से पहले रद्द हुआ। यह कैश ऑन डिलीवरी था, इसलिए कुछ भुगतान नहीं हुआ और कोई रिफंड बाकी नहीं।`,
        `${order.number} delivery se pehle cancel hua. Yeh cash on delivery tha, isliye kuch pay nahi hua aur koi refund due nahi.`,
      );
    }
  } else {
    const statusLine = latest
      ? copy(lang, `Return/refund status: ${latest.status}.`, `रिटर्न/रिफंड स्टेटस: ${latest.status}।`, `Return/refund status: ${latest.status}.`)
      : copy(lang, "There is no return request on this order yet.", "इस ऑर्डर पर अभी कोई रिटर्न अनुरोध नहीं है।", "Is order par abhi koi return request nahi hai.");
    displayText = copy(
      lang,
      `${order.number} was delivered and paid in cash. Step 1: raise a return with reason and quantity. Step 2: pickup with a QC check. Step 3: the refund.\n${returnWindowCopy("en")}\n${method} ${statusLine}`,
      `${order.number} डिलीवर हो चुका है और नकद भुगतान हुआ। स्टेप 1: वजह और मात्रा के साथ रिटर्न। स्टेप 2: QC जाँच के साथ पिकअप। स्टेप 3: रिफंड।\n${returnWindowCopy("hi")}\n${method} ${statusLine}`,
      `${order.number} deliver ho chuka hai aur cash pay hua. Step 1: reason aur qty ke saath return. Step 2: QC check ke saath pickup. Step 3: refund.\n${returnWindowCopy("hinglish")}\n${method} ${statusLine}`,
    );
    actions.push({ type: "prompt", label: copy(lang, "Return shuru karo", "रिटर्न शुरू करें", "Return shuru karo"), query: `return ${order.number}`, orderId: order.id });
    blocks.push({ type: "need_help", orderId: order.id, href: `/orders/${order.id}/track`, label: "Need help" });
  }

  const reply = displayText;
  return {
    reply,
    displayText,
    blocks: [{ type: "text", text: displayText }, ...blocks],
    actions,
    state: { intent: "refund", selectedOrderId: order.id, lang },
  };
}

export function answerRefundChat(input: {
  question: string;
  lang?: string;
  history?: ChatTurn[];
  customerId?: number | null;
  state?: ChatOrderState | null;
  action?: ChatClientAction | null;
}): ChatOrderResult | null {
  const history = input.history || [];
  const state = input.state || {};
  if (input.action?.type && /cancel|late_order|skip_cancel/.test(input.action.type)) return null;
  if (!isRefundAgentQuestion(input.question, history, state) && input.action?.type !== "select_order") return null;
  if (input.action?.type === "select_order" && state.intent !== "refund" && !historyLooksLikeRefund(history)) return null;
  if (/\bcancel\b|radd|रद्द/i.test(input.question) && !REFUND_ASK.test(input.question)) return null;
  if (RETURN_START.test(input.question) || (/^\s*return\b/i.test(input.question) && !REFUND_ASK.test(input.question))) return null;

  const detected = detectChatLang(input.question, input.lang, state.lang || null);
  const lang = FOLLOW_UP.test(input.question) && state.lang ? state.lang : detected;
  if (!input.customerId) return loginAsk(lang);
  const orders = loadOrders(input.customerId);
  const token = input.question.toUpperCase().match(/\b(CM[A-Z0-9]{3,})\b/)?.[1] || "";
  const named = token ? orders.find((order) => order.number.toUpperCase() === token) : null;
  const selected =
    (input.action?.orderId ? orders.find((order) => order.id === input.action?.orderId) : null) ||
    named ||
    (state.intent === "refund" && state.selectedOrderId ? orders.find((order) => order.id === state.selectedOrderId) : null) ||
    null;

  if (selected) return explain(lang, selected);

  const choices = ranked(orders).map((order) => choiceFrom(order, lang));
  if (!choices.length) {
    const reply = copy(lang, "There are no orders on this account yet.", "इस अकाउंट पर अभी कोई ऑर्डर नहीं है।", "Is account par abhi koi order nahi hai.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "refund", lang } };
  }
  const displayText = copy(
    lang,
    "Which order is the refund for? Tap a recent order.",
    "रिफंड किस ऑर्डर का है? हाल का ऑर्डर टैप करें।",
    "Refund kis order ka hai? Recent order tap karo.",
  );
  return {
    reply: `${displayText}\n${choices.map((choice) => `${choice.number} · ${choice.itemsSummary} · ${choice.statusLabel}`).join("\n")}`,
    displayText,
    blocks: [{ type: "text", text: displayText }, { type: "order_choices", orders: choices }],
    actions: choices.map((choice) => ({ type: "select_order", label: `${choice.number} · ${choice.itemsSummary}`, query: choice.number, orderId: choice.id })),
    state: { intent: "refund", lang },
  };
}

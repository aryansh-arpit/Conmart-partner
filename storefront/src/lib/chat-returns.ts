import { customerCanCancel } from "./customer-cancel";
import { getSqlite } from "./db";
import { formatChatWhen, formatInr } from "./money";
import { loadOrderCard, resolveOrderItemImage, shortProductName } from "./order-display";
import { isActiveCustomerOrder, isDeliveredCustomerOrder, statusChipLabel } from "./order-tracking";
import { imageContract } from "./image-renditions";
import { createSupportCase, listSupportCasesForOrder } from "./support-cases";
import { logReturnAttempt, openGuidedReturn } from "./guided-return";
import { returnWindowCopy } from "./return-policy";
import type { ChatTurn } from "./chat-paint";
import { detectChatLang, isAmbiguousFollowUp, isConfirmText, isDeclineText, type ChatLang } from "./chat-lang";
import type { ChatAction, ChatClientAction, ChatOrderChoice, ChatOrderResult, ChatOrderState, ChatReturnItem, ChatReturnItemPick } from "./chat-orders";
import {
  itemChangeOfMindBlocked,
  liveReturnPolicy,
  reasonAllowedForItem,
  refundDestinationCopy,
  returnWindowHours,
  withinReturnWindow,
  type ReturnReasonId,
} from "./return-policy";
import { answerReturnPolicyChat, isReturnPolicyQuestion } from "./chat-return-policy";

export { answerReturnPolicyChat, isActionableReturnRequest, isReturnPolicyQuestion, returnPolicyChatReply } from "./chat-return-policy";

const RETURN_ASK =
  /\breturn\b|returns?\s*&\s*refunds?|wapas|वापस|रिटर्न|galat maal|गलत माल|wrong item|damaged|damage|quality issue|extra.?not needed|not needed|refund kab|रिफंड कब|return status|return ka status|mera return|exchange karna|want to exchange|exchange my/i;
const RETURN_STATUS_ASK = /return status|return ka status|mera return|refund kab|रिफंड कब|status of (my )?return/i;
const REASON_IDS: ReturnReasonId[] = ["damaged", "quality_issue", "extra_not_needed", "other"];

type OrderRow = {
  id: number;
  number: string;
  status: string;
  deliveryStatus: string;
  createdAt: string;
  totalPaise: number;
  paymentMethod: string;
  customerId: number | null;
};

type ItemRow = { id: number; name: string; qty: number; imageUrl: string | null };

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

function loadCustomerOrders(customerId: number): OrderRow[] {
  return getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, COALESCE(o.delivery_status, '') as deliveryStatus, o.created_at as createdAt,
              o.total_paise as totalPaise, o.payment_method as paymentMethod, o.customer_id as customerId
       FROM orders o WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 30`,
    )
    .all(customerId) as OrderRow[];
}

function loadItems(orderId: number): ItemRow[] {
  const rows = getSqlite()
    .prepare(
      `SELECT oi.id, oi.name, oi.qty, oi.variant_id as variantId
       FROM order_items oi
       WHERE oi.order_id = ?
       ORDER BY oi.id`,
    )
    .all(orderId) as { id: number; name: string; qty: number; variantId: number | null }[];
  return rows.map((row) => ({ id: row.id, name: row.name, qty: row.qty, imageUrl: resolveOrderItemImage(row.variantId, row.name) }));
}

function extractOrderToken(question: string): string | null {
  const named = question.toUpperCase().match(/\b(CM[A-Z0-9]{3,})\b/);
  if (named) return named[1] || null;
  const bare = question.match(/\b(\d{5,})\b/);
  if (bare) return `CM${bare[1]}`;
  return null;
}

function isDelivered(order: OrderRow): boolean {
  return isDeliveredCustomerOrder(order.status, order.deliveryStatus);
}

function helpAction(orderId: number): ChatAction {
  return { type: "need_help", label: "Need help", href: `/orders/${orderId}/track`, orderId };
}

function reasonLabel(lang: ChatLang, id: ReturnReasonId): string {
  if (id === "damaged") return copy(lang, "Damaged/toota-phoota", "डैमेज / टूटा-फूटा", "Damaged/toota-phoota");
  if (id === "wrong_item") return copy(lang, "Wrong item", "गलत आइटम", "Galat item");
  if (id === "quality_issue") return copy(lang, "Defective/kaam nahi kar raha", "खराब / काम नहीं कर रहा", "Defective/kaam nahi kar raha");
  if (id === "extra_not_needed") return copy(lang, "Pasand nahi aaya / kuch aur chahiye", "पसंद नहीं आया / कुछ और चाहिए", "Pasand nahi aaya / kuch aur chahiye");
  return copy(lang, "Other (write)", "अन्य (लिखें)", "Other (likho)");
}

function parseReason(question: string, action?: ChatClientAction | null): ReturnReasonId | null {
  const raw = `${action?.reason || ""} ${action?.query || ""} ${question}`.toLowerCase();
  if (/\bdamaged?\b|खराब|damage|kharab|toota/.test(raw)) return "damaged";
  if (/wrong item|galat (item|maal)|गलत/.test(raw)) return "wrong_item";
  if (/quality|defect|kaam nahi/.test(raw)) return "quality_issue";
  if (/extra|not needed|zarurat nahi|ज़रूरत नहीं|pasand nahi|kuch aur chahiye|change of mind/.test(raw)) return "extra_not_needed";
  if (/\bother\b|अन्य|likho/.test(raw)) return "other";
  if (REASON_IDS.includes(action?.reason as ReturnReasonId)) return action!.reason as ReturnReasonId;
  return null;
}

function returnCases(orderId: number, customerId: number) {
  return listSupportCasesForOrder(orderId, customerId).filter((row) => /^return\b/i.test(row.subject) || /return request/i.test(row.messages[0]?.body || ""));
}

function choiceFrom(order: OrderRow, lang: ChatLang): ChatOrderChoice {
  const card = loadOrderCard(order.id, { absoluteImages: true });
  const first = card.items[0];
  const photos = orderImages(first?.imageUrl);
  const delivered = isDelivered(order);
  const inWindow = delivered && withinReturnWindow(order.id);
  let ineligibleReason = "";
  if (!delivered) {
    ineligibleReason = copy(lang, "Not delivered yet.", "अभी डिलीवर नहीं हुआ।", "Abhi deliver nahi hua.");
  } else if (!inWindow) {
    ineligibleReason = copy(lang, "Outside the return window.", "रिटर्न विंडो खत्म हो चुकी है।", "Return window khatam ho chuki hai.");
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
    eligible: delivered && inWindow,
    ineligibleReason,
  };
}

function returnChoices(orders: OrderRow[]): OrderRow[] {
  const delivered = orders.filter(isDelivered);
  const eligible = delivered.filter((order) => withinReturnWindow(order.id));
  const late = delivered.filter((order) => !withinReturnWindow(order.id));
  return [...eligible, ...late];
}

function loginAsk(lang: ChatLang): ChatOrderResult {
  const reply = copy(
    lang,
    "Please log in with OTP to start a return.",
    "रिटर्न शुरू करने के लिए OTP से लॉगिन करें।",
    "Return start karne ke liye OTP se login karo.",
  );
  return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", lang } };
}

function choicePrompt(lang: ChatLang, orders: OrderRow[], state: ChatOrderState): ChatOrderResult {
  const choices = returnChoices(orders).map((order) => choiceFrom(order, lang));
  const displayText = copy(
    lang,
    "Which order should I return? Tap a delivered order, or type the order ID.",
    "कौन सा ऑर्डर रिटर्न करूँ? डिलीवर ऑर्डर टैप करें, या ऑर्डर ID लिखें।",
    "Kaunsa order return karun? Delivered order tap karo, ya order ID likho.",
  );
  const lines = choices
    .map((choice) => `${choice.number} · ${choice.itemsSummary} · ${choice.statusLabel}${choice.eligible ? "" : ` (${choice.ineligibleReason})`}`)
    .join("\n");
  return {
    reply: lines ? `${displayText}\n${lines}` : displayText,
    displayText,
    blocks: [{ type: "text", text: displayText }, { type: "order_choices", orders: choices }],
    actions: choices.filter((choice) => choice.eligible).map((choice) => ({
      type: "select_order" as const,
      label: `${choice.number} · ${choice.itemsSummary}`,
      query: choice.number,
      orderId: choice.id,
    })),
    state: { ...state, intent: "return", selectedOrderId: null, returnStep: "order", lang },
  };
}

function itemsBlock(orderId: number): ChatReturnItem[] {
  return loadItems(orderId).map((item) => {
    const photos = orderImages(item.imageUrl);
    return { id: item.id, name: shortProductName(item.name), qty: item.qty, imageUrl: photos.imageUrl, imageUrl320: photos.imageUrl320 };
  });
}

function askItems(lang: ChatLang, order: OrderRow, state: ChatOrderState): ChatOrderResult {
  const picked = new Set((state.returnItems || []).map((pick) => pick.itemId));
  const items = itemsBlock(order.id).filter((item) => !picked.has(item.id));
  const displayText = copy(
    lang,
    `Which item from ${order.number} should I return?`,
    `${order.number} का कौन सा आइटम रिटर्न करूँ?`,
    `${order.number} ka kaunsa item return karun?`,
  );
  const lines = items.map((item) => `${item.name} × ${item.qty}`).join("\n");
  const actions: ChatAction[] = items.map((item) => ({
    type: "select_return_item",
    label: `${item.name} × ${item.qty}`,
    query: item.name,
    orderId: order.id,
    itemId: item.id,
  }));
  if (items.length > 1) {
    actions.push({
      type: "select_return_item",
      label: copy(lang, "All items", "सभी आइटम", "Saare items"),
      query: copy(lang, "all items", "सभी आइटम", "saare items"),
      orderId: order.id,
    });
  }
  return {
    reply: `${displayText}\n${lines}`,
    displayText,
    blocks: [{ type: "text", text: displayText }, { type: "return_items", orderId: order.id, items }],
    actions,
    state: { ...state, intent: "return", selectedOrderId: order.id, returnStep: "items", returnItems: [], pendingReturnItemId: null, lang },
  };
}

function askQty(lang: ChatLang, order: OrderRow, item: ItemRow, state: ChatOrderState): ChatOrderResult {
  const displayText = copy(
    lang,
    `How many of ${shortProductName(item.name)} should I return? You ordered ${item.qty}.`,
    `${shortProductName(item.name)} की कितनी मात्रा रिटर्न करूँ? आपने ${item.qty} ऑर्डर किए थे।`,
    `${shortProductName(item.name)} ki kitni qty return karun? Aapne ${item.qty} order kiye the.`,
  );
  const actions: ChatAction[] = Array.from({ length: item.qty }, (_, index) => {
    const qty = index + 1;
    return { type: "set_return_qty", label: String(qty), query: String(qty), orderId: order.id, itemId: item.id, qty };
  });
  return {
    reply: displayText,
    displayText,
    blocks: [{ type: "text", text: displayText }],
    actions,
    state: { ...state, intent: "return", selectedOrderId: order.id, returnStep: "qty", pendingReturnItemId: item.id, lang },
  };
}

function askMore(lang: ChatLang, order: OrderRow, state: ChatOrderState): ChatOrderResult {
  const displayText = copy(lang, "Return another item from this order?", "इस ऑर्डर का कोई और आइटम रिटर्न करना है?", "Is order ka koi aur item return karna hai?");
  return {
    reply: displayText,
    displayText,
    blocks: [{ type: "text", text: displayText }],
    actions: [
      { type: "prompt", label: copy(lang, "Yes", "हाँ", "Haan"), query: lang === "hi" ? "हाँ" : lang === "hinglish" ? "haan" : "yes", orderId: order.id },
      { type: "prompt", label: copy(lang, "No", "नहीं", "Nahi"), query: lang === "hi" ? "नहीं" : lang === "hinglish" ? "nahi" : "no", orderId: order.id },
    ],
    state: { ...state, intent: "return", selectedOrderId: order.id, returnStep: "more", lang },
  };
}

function askReason(lang: ChatLang, order: OrderRow, state: ChatOrderState): ChatOrderResult {
  const reasons = REASON_IDS.map((id) => ({ id, label: reasonLabel(lang, id) }));
  const displayText = `${copy(lang, "What is the reason for the return?", "रिटर्न की वजह क्या है?", "Return ki wajah kya hai?")}\n${returnWindowCopy(lang)}`;
  return {
    reply: `${displayText}\n${reasons.map((reason) => reason.label).join(" · ")}`,
    displayText,
    blocks: [{ type: "text", text: displayText }, { type: "return_reason", reasons }],
    actions: reasons.map((reason) => ({
      type: "select_return_reason",
      label: reason.label,
      query: reason.label,
      orderId: order.id,
      reason: reason.id,
    })),
    state: { ...state, intent: "return", selectedOrderId: order.id, returnStep: "reason", lang },
  };
}

function pickedItems(orderId: number, picks: ChatReturnItemPick[]): { item: ItemRow; qty: number }[] {
  const items = loadItems(orderId);
  return picks
    .map((pick) => {
      const item = items.find((row) => row.id === pick.itemId);
      if (!item) return null;
      return { item, qty: Math.min(item.qty, Math.max(1, pick.qty)) };
    })
    .filter((row): row is { item: ItemRow; qty: number } => Boolean(row));
}

function summaryText(lang: ChatLang, order: OrderRow, state: ChatOrderState): string {
  const picks = pickedItems(order.id, state.returnItems || []);
  const items = picks.map((row) => `${shortProductName(row.item.name)} × ${row.qty}`).join(", ");
  const reason = reasonLabel(lang, (state.returnReason as ReturnReasonId) || "other");
  const refund = refundDestinationCopy(lang, order.paymentMethod);
  const photos = liveReturnPolicy().photosMentioned
    ? copy(lang, "The store may ask for photos.", "स्टोर फ़ोटो माँग सकता है।", "Store photo maang sakta hai.")
    : "";
  return copy(
    lang,
    `Return ${order.number}: ${items}. Reason: ${reason}. ${refund} ${photos}`.trim(),
    `रिटर्न ${order.number}: ${items}। वजह: ${reason}। ${refund} ${photos}`.trim(),
    `Return ${order.number}: ${items}. Wajah: ${reason}. ${refund} ${photos}`.trim(),
  );
}

function askConfirm(lang: ChatLang, order: OrderRow, state: ChatOrderState): ChatOrderResult {
  const summary = summaryText(lang, order, state);
  const ask = copy(lang, `Should I send this return request for ${order.number}?`, `क्या मैं ${order.number} का रिटर्न अनुरोध भेजूँ?`, `${order.number} ka return request bhejun?`);
  const displayText = `${summary} ${ask}`;
  return {
    reply: displayText,
    displayText,
    blocks: [
      { type: "text", text: displayText },
      {
        type: "confirm_return",
        orderId: order.id,
        number: order.number,
        confirmLabel: copy(lang, "Yes", "हाँ", "Haan"),
        declineLabel: copy(lang, "No", "नहीं", "Nahi"),
      },
    ],
    actions: [
      { type: "confirm_return", label: copy(lang, "Yes", "हाँ", "Haan"), query: lang === "hi" ? "हाँ" : lang === "hinglish" ? "haan" : "yes", orderId: order.id },
      { type: "decline_return", label: copy(lang, "No", "नहीं", "Nahi"), query: lang === "hi" ? "नहीं" : lang === "hinglish" ? "nahi" : "no", orderId: order.id },
    ],
    state: { ...state, intent: "return", selectedOrderId: order.id, returnStep: "confirm", pendingReturnOrderId: order.id, lang },
  };
}

function ineligible(lang: ChatLang, order: OrderRow, reason: string, offerCancel: boolean): ChatOrderResult {
  const help = copy(lang, "Open Need help on the order if you want the team to review it.", "टीम से जाँच करवानी हो तो ऑर्डर पर Need help खोलें।", "Team se check karwana ho to order par Need help kholo.");
  const cancel = offerCancel
    ? copy(lang, ` ${order.number} can still be cancelled before handover.`, ` ${order.number} हैंडओवर से पहले अभी रद्द हो सकता है।`, ` ${order.number} handover se pehle abhi cancel ho sakta hai.`)
    : "";
  const punct = /[.।!?]$/.test(reason.trim()) ? "" : ".";
  const displayText = `${reason}${cancel}${punct} ${help}`;
  const actions: ChatAction[] = [helpAction(order.id)];
  if (offerCancel) {
    actions.unshift({
      type: "prompt",
      label: copy(lang, "Cancel this order", "यह ऑर्डर रद्द करें", "Yeh order cancel karo"),
      query: copy(lang, `cancel ${order.number}`, `${order.number} रद्द करो`, `${order.number} cancel kar do`),
      orderId: order.id,
    });
  }
  return {
    reply: displayText,
    displayText,
    blocks: [{ type: "text", text: displayText }, { type: "need_help", orderId: order.id, href: `/orders/${order.id}/track`, label: "Need help" }],
    actions,
    state: { intent: "return", selectedOrderId: order.id, lang },
  };
}

function statusReply(lang: ChatLang, order: OrderRow, customerId: number): ChatOrderResult {
  const cases = returnCases(order.id, customerId);
  if (!cases.length) {
    const displayText = copy(
      lang,
      `There is no return request on ${order.number} yet. ${refundDestinationCopy(lang, order.paymentMethod)}`,
      `${order.number} पर अभी कोई रिटर्न अनुरोध नहीं है। ${refundDestinationCopy(lang, order.paymentMethod)}`,
      `${order.number} par abhi koi return request nahi hai. ${refundDestinationCopy(lang, order.paymentMethod)}`,
    );
    return {
      reply: displayText,
      displayText,
      blocks: [{ type: "text", text: displayText }],
      actions: [helpAction(order.id)],
      state: { intent: "return", selectedOrderId: order.id, lang },
    };
  }
  const latest = cases[0]!;
  const displayText = copy(
    lang,
    `Return request for ${order.number} is ${latest.status}. ${refundDestinationCopy(lang, order.paymentMethod)}`,
    `${order.number} का रिटर्न अनुरोध ${latest.status} है। ${refundDestinationCopy(lang, order.paymentMethod)}`,
    `${order.number} ka return request ${latest.status} hai. ${refundDestinationCopy(lang, order.paymentMethod)}`,
  );
  return {
    reply: displayText,
    displayText,
    blocks: [
      { type: "text", text: displayText },
      { type: "return_status", orderId: order.id, caseId: latest.id, status: latest.status, subject: latest.subject },
    ],
    actions: [],
    state: { intent: "return", selectedOrderId: order.id, lang },
  };
}

function startOrder(lang: ChatLang, order: OrderRow, customerId: number, question: string, state: ChatOrderState): ChatOrderResult {
  if (RETURN_STATUS_ASK.test(question) && !/\breturn\b|wapas|वापस/i.test(question.replace(/return status|return ka status|mera return/gi, ""))) {
    return statusReply(lang, order, customerId);
  }
  if (!isDelivered(order)) {
    const live = isActiveCustomerOrder(order.status, order.deliveryStatus);
    const reason = copy(
      lang,
      `${order.number} is not delivered yet, so a return cannot start.`,
      `${order.number} अभी डिलीवर नहीं हुआ, इसलिए रिटर्न शुरू नहीं हो सकता।`,
      `${order.number} abhi deliver nahi hua, isliye return start nahi ho sakta.`,
    );
    return ineligible(lang, order, reason, live && customerCanCancel(order.id));
  }
  if (!withinReturnWindow(order.id)) {
    logReturnAttempt({ orderId: order.id, customerId, reason: "return", note: "outside window" });
    const reason = copy(
      lang,
      `${order.number} is outside the return window after delivery.\n${returnWindowCopy(lang)}`,
      `${order.number} डिलीवरी के बाद की रिटर्न विंडो से बाहर है।\n${returnWindowCopy(lang)}`,
      `${order.number} delivery ke baad ki return window ke bahar hai.\n${returnWindowCopy(lang)}`,
    );
    return ineligible(lang, order, reason, false);
  }
  const existing = returnCases(order.id, customerId);
  if (existing.length && RETURN_STATUS_ASK.test(question)) return statusReply(lang, order, customerId);
  const items = loadItems(order.id);
  if (items.length === 1) {
    const only = items[0]!;
    const next = { ...state, returnItems: only.qty === 1 ? [{ itemId: only.id, qty: 1 }] : [], pendingReturnItemId: only.id };
    if (only.qty > 1) return askQty(lang, order, only, next);
    const hinted = parseReason(question) || (state.returnReason as ReturnReasonId | null);
    if (hinted && (REASON_IDS.includes(hinted) || hinted === "wrong_item")) return afterReason(lang, order, hinted, { ...next, returnItems: [{ itemId: only.id, qty: 1 }] });
    return askReason(lang, order, { ...next, returnItems: [{ itemId: only.id, qty: 1 }] });
  }
  return askItems(lang, order, state);
}

function afterReason(lang: ChatLang, order: OrderRow, reason: ReturnReasonId, state: ChatOrderState): ChatOrderResult {
  const windowKind = reason === "extra_not_needed" ? "change_of_mind" : "damage";
  if (!withinReturnWindow(order.id, new Date(), windowKind)) {
    const hours = returnWindowHours(windowKind);
    const closed = copy(
      lang,
      `${order.number} is outside the ${hours}-hour window after delivery, so this request is not eligible.\n${returnWindowCopy(lang)}`,
      `${order.number} डिलीवरी के ${hours} घंटे की विंडो से बाहर है, इसलिए यह अनुरोध पात्र नहीं है।\n${returnWindowCopy(lang)}`,
      `${order.number} delivery ke ${hours} ghante ki window ke bahar hai, isliye yeh request eligible nahi.\n${returnWindowCopy(lang)}`,
    );
    logReturnAttempt({ orderId: order.id, itemId: state.returnItems?.[0]?.itemId, customerId: order.customerId, reason, note: "outside window" });
    return ineligible(lang, order, closed, false);
  }
  const picks = pickedItems(order.id, state.returnItems || []);
  const blocked = picks.filter((row) => !reasonAllowedForItem(reason, row.item.name));
  if (blocked.length) {
    const names = blocked.map((row) => shortProductName(row.item.name)).join(", ");
    const why = itemChangeOfMindBlocked(blocked[0]!.item.name)
      ? copy(
          lang,
          `${names} cannot be returned for a change of mind under the refund policy.`,
          `${names} रिफंड नीति के अनुसार मन बदलने पर रिटर्न नहीं हो सकता।`,
          `${names} refund policy ke hisaab se change of mind par return nahi ho sakta.`,
        )
      : copy(lang, `${names} cannot be returned for that reason.`, `${names} उस वजह से रिटर्न नहीं हो सकता।`, `${names} us wajah se return nahi ho sakta.`);
    return ineligible(lang, order, why, false);
  }
  if ((reason === "damaged" || reason === "quality_issue") && !state.returnPhotoUrl) {
    return askPhoto(lang, order, { ...state, returnReason: reason });
  }
  return askConfirm(lang, order, { ...state, returnReason: reason });
}

function askPhoto(lang: ChatLang, order: OrderRow, state: ChatOrderState): ChatOrderResult {
  const displayText = copy(
    lang,
    `Please send a photo of the damaged or defective item for ${order.number}. You can also type skip.`,
    `${order.number} के डैमेज या खराब आइटम की फ़ोटो भेजें। skip भी लिख सकते हैं।`,
    `${order.number} ke damaged ya defective item ki photo bhejo. skip bhi likh sakte ho.`,
  );
  return {
    reply: displayText,
    displayText,
    blocks: [{ type: "text", text: displayText }],
    actions: [{ type: "prompt", label: copy(lang, "Skip photo", "फ़ोटो छोड़ें", "Photo skip karo"), query: "skip", orderId: order.id }],
    state: { ...state, intent: "return", selectedOrderId: order.id, returnStep: "photo", lang },
  };
}

function remainingItems(orderId: number, picks: ChatReturnItemPick[]): ItemRow[] {
  const taken = new Set(picks.map((pick) => pick.itemId));
  return loadItems(orderId).filter((item) => !taken.has(item.id));
}

function addPick(state: ChatOrderState, itemId: number, qty: number): ChatOrderState {
  const current = [...(state.returnItems || [])].filter((pick) => pick.itemId !== itemId);
  current.push({ itemId, qty });
  return { ...state, returnItems: current, pendingReturnItemId: null };
}

function matchItem(orderId: number, question: string, action?: ChatClientAction | null): ItemRow | "all" | null {
  const items = loadItems(orderId);
  if (action?.itemId) return items.find((item) => item.id === action.itemId) || null;
  const text = `${action?.query || ""} ${question}`.trim().toLowerCase();
  if (/^(all items|saare items|सभी आइटम)$/i.test(text) || /\ball items\b|saare items|सभी आइटम/.test(text)) return "all";
  const hit = items.find((item) => text.includes(shortProductName(item.name).toLowerCase()) || text.includes(item.name.toLowerCase()));
  return hit || null;
}

export function detectReturnIntent(question: string): boolean {
  if (isReturnPolicyQuestion(question)) return false;
  return RETURN_ASK.test(question);
}

export function isReturnAgentQuestion(question: string, history: ChatTurn[] = [], state?: ChatOrderState | null, action?: ChatClientAction | null): boolean {
  if (isReturnPolicyQuestion(question) && !(action?.type && /return/.test(action.type))) return false;
  if (detectReturnIntent(question)) return true;
  if (state?.intent === "return") return true;
  if (action?.type && /return/.test(action.type)) return true;
  if (history.some((turn) => detectReturnIntent(turn.text)) && (extractOrderToken(question) || isConfirmText(question) || isDeclineText(question) || parseReason(question) || /^\d+$/.test(question.trim()))) {
    return true;
  }
  return false;
}

export function answerReturnChat(input: {
  question: string;
  lang?: string;
  history?: ChatTurn[];
  customerId?: number | null;
  state?: ChatOrderState | null;
  action?: ChatClientAction | null;
}): ChatOrderResult | null {
  const history = input.history || [];
  const state: ChatOrderState = { ...(input.state || {}) };
  const action = input.action || null;
  const policy = answerReturnPolicyChat({ question: input.question, lang: input.lang, customerId: input.customerId, action });
  if (policy) return policy;
  if (!isReturnAgentQuestion(input.question, history, state, action)) return null;
  if (/\bcancel\b|radd|रद्द/i.test(input.question)) return null;

  const lang = detectChatLang(input.question, input.lang, state.lang || null);
  const hintedReason = parseReason(input.question);
  if (hintedReason && !state.returnReason) state.returnReason = hintedReason;
  if (!input.customerId) return loginAsk(lang);

  const orders = loadCustomerOrders(input.customerId);
  const token = extractOrderToken(input.question);
  const named = token ? orders.find((order) => order.number.toUpperCase() === token) : null;
  if (token && !named) {
    const exists = getSqlite().prepare("SELECT id FROM orders WHERE upper(number) = ?").get(token) as { id: number } | undefined;
    const reply = exists
      ? copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.")
      : copy(lang, "That order was not found.", "वह ऑर्डर नहीं मिला।", "Woh order nahi mila.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", lang } };
  }

  if (action?.orderId && !orders.some((order) => order.id === action.orderId) && action.type !== "need_help") {
    const reply = copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", lang } };
  }

  const selected =
    (action?.orderId ? orders.find((order) => order.id === action.orderId) : null) ||
    named ||
    (state.selectedOrderId ? orders.find((order) => order.id === state.selectedOrderId) : null) ||
    null;

  if (RETURN_STATUS_ASK.test(input.question) && !selected) {
    const delivered = orders.filter(isDelivered);
    if (delivered.length === 1) return statusReply(lang, delivered[0]!, input.customerId);
    if (!delivered.length) {
      const reply = copy(lang, "There is no delivered order on this account to check a return.", "इस अकाउंट पर रिटर्न जाँचने के लिए कोई डिलीवर ऑर्डर नहीं है।", "Is account par return check karne ke liye koi delivered order nahi hai.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", lang } };
    }
    return choicePrompt(lang, orders, state);
  }

  if ((isConfirmText(input.question) || action?.type === "confirm_return") && (state.returnStep === "confirm" || state.pendingReturnOrderId || action?.type === "confirm_return")) {
    const order = selected || orders.find((row) => row.id === state.pendingReturnOrderId);
    if (!order) {
      const reply = copy(lang, "That order is not on this account.", "यह ऑर्डर इस अकाउंट पर नहीं है।", "Yeh order is account par nahi hai.");
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", lang } };
    }
    if (!isDelivered(order)) return startOrder(lang, order, input.customerId, input.question, state);
    const picks = pickedItems(order.id, state.returnItems || []);
    const reason = (state.returnReason as ReturnReasonId) || "other";
    if (!picks.length) return askItems(lang, order, state);
    const existing = returnCases(order.id, input.customerId).find((row) => row.status === "open" || row.status === "pending");
    if (existing) return statusReply(lang, order, input.customerId);
    const guided = reason === "extra_not_needed" ? "change_of_mind" : reason === "quality_issue" ? "defective" : reason === "damaged" ? "damaged" : "other";
    const opened = openGuidedReturn({
      orderId: order.id,
      customerId: input.customerId,
      itemId: picks[0]!.item.id,
      qty: picks[0]!.qty,
      reason: guided,
      reasonText: reason,
      photoUrl: state.returnPhotoUrl || "",
    });
    if (!opened.ok) {
      const reply = opened.messages[lang] || opened.messages.en;
      return { reply, displayText: reply, blocks: [{ type: "text", text: reply }, { type: "need_help", orderId: order.id, href: `/orders/${order.id}/track`, label: "Need help" }], actions: [helpAction(order.id)], state: { intent: "return", selectedOrderId: order.id, lang } };
    }
    const created = { case: { id: opened.caseId, status: "open", subject: opened.kind === "exchange" ? "exchange" : "return" } };
    const reply = opened.guidance[lang] || opened.guidance.en;
    return {
      reply,
      displayText: reply,
      blocks: [
        { type: "text", text: reply },
        { type: "return_status", orderId: order.id, caseId: created.case.id, status: created.case.status, subject: created.case.subject },
      ],
      actions: [],
      state: { intent: "return", selectedOrderId: order.id, returnStep: null, pendingReturnOrderId: null, lang },
    };
  }

  if ((isDeclineText(input.question) || action?.type === "decline_return") && (state.returnStep === "confirm" || action?.type === "decline_return")) {
    const reply = copy(lang, "Okay, I did not send a return request.", "ठीक है, रिटर्न अनुरोध नहीं भेजा।", "Theek hai, return request nahi bheja.");
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", selectedOrderId: state.selectedOrderId || null, returnStep: null, pendingReturnOrderId: null, lang } };
  }

  if (state.returnStep === "more" && selected) {
    if (isConfirmText(input.question)) return askItems(lang, selected, state);
    if (isDeclineText(input.question)) {
      const hinted = parseReason(input.question) || (state.returnReason as ReturnReasonId | null);
      if (hinted && REASON_IDS.includes(hinted)) return afterReason(lang, selected, hinted, state);
      return askReason(lang, selected, state);
    }
  }

  if (state.returnStep === "qty" && selected && state.pendingReturnItemId) {
    const item = loadItems(selected.id).find((row) => row.id === state.pendingReturnItemId);
    const qty = action?.qty || Number((input.question.match(/\b(\d+)\b/) || [])[1] || 0);
    if (item && qty >= 1 && qty <= item.qty) {
      const next = addPick(state, item.id, qty);
      if (remainingItems(selected.id, next.returnItems || []).length) return askMore(lang, selected, next);
      const hinted = parseReason(input.question) || (state.returnReason as ReturnReasonId | null);
      if (hinted && REASON_IDS.includes(hinted) && !/^\d+$/.test(input.question.trim())) return afterReason(lang, selected, hinted, next);
      if (state.returnReason && REASON_IDS.includes(state.returnReason as ReturnReasonId)) return afterReason(lang, selected, state.returnReason as ReturnReasonId, next);
      return askReason(lang, selected, next);
    }
    if (item) return askQty(lang, selected, item, state);
  }

  if ((state.returnStep === "items" || action?.type === "select_return_item") && selected) {
    const matched = matchItem(selected.id, input.question, action);
    if (matched === "all") {
      const picks = loadItems(selected.id).map((item) => ({ itemId: item.id, qty: item.qty }));
      return askReason(lang, selected, { ...state, returnItems: picks, returnStep: "reason" });
    }
    if (matched) {
      if (matched.qty > 1) return askQty(lang, selected, matched, state);
      const next = addPick(state, matched.id, 1);
      if (remainingItems(selected.id, next.returnItems || []).length) return askMore(lang, selected, next);
      if (state.returnReason && REASON_IDS.includes(state.returnReason as ReturnReasonId)) return afterReason(lang, selected, state.returnReason as ReturnReasonId, next);
      return askReason(lang, selected, next);
    }
  }

  if ((state.returnStep === "reason" || action?.type === "select_return_reason") && selected) {
    const reason = parseReason(input.question, action);
    if (reason) return afterReason(lang, selected, reason, state);
    return askReason(lang, selected, state);
  }

  if (state.returnStep === "photo" && selected) {
    const skip = /^(skip|photo skip|photo nahi|no photo|bina photo)$/i.test(input.question.trim());
    const url = (input.question.match(/\/api\/v1\/returns\/photos\/[a-zA-Z0-9._-]+|https:\/\/\S+/) || [])[0] || "";
    if (!skip && !url) return askPhoto(lang, selected, state);
    return askConfirm(lang, selected, { ...state, returnPhotoUrl: skip ? "" : url, returnStep: "confirm" });
  }

  if (selected && (state.intent === "return" || detectReturnIntent(input.question) || action?.type === "select_order" || named)) {
    const statusFollow = history.some((turn) => turn.role === "user" && RETURN_STATUS_ASK.test(turn.text));
    if (statusFollow && (named || action?.type === "select_order")) return statusReply(lang, selected, input.customerId);
    return startOrder(lang, selected, input.customerId, input.question, state);
  }

  if (isAmbiguousFollowUp(input.question) && state.intent === "return") {
    const displayText = copy(lang, "Should I continue the return, check return status, or cancel an order?", "रिटर्न जारी रखूँ, रिटर्न स्टेटस देखूँ, या ऑर्डर रद्द करूँ?", "Return continue karun, return status dekhun, ya order cancel karun?");
    return {
      reply: displayText,
      displayText,
      blocks: [{ type: "text", text: displayText }],
      actions: [
        { type: "prompt", label: copy(lang, "Continue return", "रिटर्न जारी रखें", "Return continue karo"), query: copy(lang, "I want to return", "रिटर्न करना है", "return karna hai") },
        { type: "prompt", label: copy(lang, "Return status", "रिटर्न स्टेटस", "Return status"), query: copy(lang, "return status", "रिटर्न स्टेटस", "return status") },
        { type: "prompt", label: copy(lang, "Cancel an order", "ऑर्डर रद्द करें", "Order cancel karo"), query: copy(lang, "cancel my order", "मेरा ऑर्डर रद्द करो", "mera order cancel kar do") },
      ],
      state: { ...state, lang },
    };
  }

  const delivered = returnChoices(orders);
  if (!delivered.length) {
    const live = orders.filter((order) => isActiveCustomerOrder(order.status, order.deliveryStatus));
    if (live.length === 1) {
      return startOrder(lang, live[0]!, input.customerId, input.question, state);
    }
    const reply = copy(
      lang,
      "There is no delivered order on this account to return. If an order is still on the way, you can cancel it before handover.",
      "इस अकाउंट पर रिटर्न के लिए कोई डिलीवर ऑर्डर नहीं है। अगर ऑर्डर अभी रास्ते में है, तो हैंडओवर से पहले रद्द कर सकते हैं।",
      "Is account par return ke liye koi delivered order nahi hai. Agar order abhi raaste mein hai, to handover se pehle cancel kar sakte ho.",
    );
    return { reply, displayText: reply, blocks: [{ type: "text", text: reply }], actions: [], state: { intent: "return", lang } };
  }
  return choicePrompt(lang, orders, state);
}

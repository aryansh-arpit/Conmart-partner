import { conmartEmailReply, looksLikeConmartEmailQuestion } from "./contact-emails";
import { searchProjectGuideForChat } from "./chat-projects";
import { catalogSearchPrompt, stripFillerWords } from "./search-synonyms";
import { suggestCatalog, type SuggestProduct } from "./search-suggest";
import { chatProductImages } from "./product-image";
import { consistentComparePaise } from "./mrp-display";
import {
  countTintableFinishPaints,
  isPaintShadeQuestion,
  listTintableFinishPaints,
  matchPaintShades,
  paintContextBlock,
  paintShadeReply,
  parsePaintQuery,
  sanitizeChatReply,
  type ChatPaintProduct,
  type ChatShadeHit,
  type ChatTurn,
} from "./chat-paint";
import { isOpsSupportQuestion, opsKnowledgeForPrompt, opsSupportReply } from "./chat-ops-knowledge";
import { isKaarigarQuestion, kaarigarChatReply } from "./chat-kaarigar";
import { detectChatLang, type ChatLang } from "./chat-lang";
import { answerOrderChat, isOrderAgentQuestion, type ChatBlock, type ChatClientAction, type ChatOrderState } from "./chat-orders";
import { answerReturnChat, isReturnAgentQuestion } from "./chat-returns";
import { answerReturnPolicyChat, isReturnPolicyQuestion } from "./chat-return-policy";
import { answerRefundChat, isRefundAgentQuestion } from "./chat-refunds";
import { chatWelcomeAll } from "./chat-welcome";

export function chatSystemPrompt(citySlug = "lucknow"): string {
  return `${catalogSearchPrompt()} ${opsKnowledgeForPrompt(citySlug)}`;
}

export const CHAT_SYSTEM_PROMPT = catalogSearchPrompt();
export const CHAT_PRODUCT_LIMIT = 10;

const SUPPORT_REPLIES: { test: RegExp; answer: string }[] = [
  { test: /saved address|save[d]? address|address save|save multiple|multiple address|change address|add (a |new )?address|delivery address|mera address|pata badlo|naya pata|pata save|kai pate|कई पते|पता सेव/i, answer: "Yes. Logged-in customers can save more than one delivery address, up to 10. At checkout, tap Change to pick another saved address, or Add a new address. Use current location to fill a Lucknow pincode we deliver to. You can save an address we do not deliver to yet, such as 110001. Checkout keeps your current serviceable address selected and tells you the new address is saved. Edit or delete addresses from Account, and a deleted address stays deleted. A phone number typed without OTP login never fills anyone's saved details." },
  { test: /all over|anywhere|poore|पूरे|kahin bhi|कहीं भी|deliver all over/i, answer: "Yes. Delivery across Lucknow, anywhere." },
  { test: /photo|picture|image|no photo|bina photo|फ़ोटो|फोटो/i, answer: "Some products may not have a photo yet; the details and price are correct." },
  { test: /need help|help with (an |my |this )?order|order help|madad|मदद/i, answer: "For help with an order, open the order and tap Need help." },
  { test: /gst invoice|tax invoice|invoice|bill copy|gstin/i, answer: "GST invoice will be available once billing details are finalised." },
  { test: /pincode|pin code|deliver|kitni der|delivery time|\bkab\b|eta/i, answer: "Enter your pincode in the checker at the top, or type it on the add-address sheet. The pincode is checked while you type, and the same delivery aim is shown on the cart, address, and place-order screens. A pincode we do not deliver to cannot be used for the order. Choosing a saved address we deliver to still works if the header pincode is not serviceable." },
  { test: /order placed|order confirmation|order confirm|order ho gaya|ऑर्डर हो गया/i, answer: "After you place an order, the confirmation says Order placed and shows the delivery aim, the items, the delivery address, the bill total, and cash on delivery. Track order and Continue shopping are on that page. The order ID is a small line for support." },
  { test: /track|order|status/i, answer: "Tap the Track icon at the top, the Track tab, or open /track. Logged-in customers see every live order and its status right away. No order number is needed. Logged-out customers can log in with OTP, or enter the order number and the mobile used on the order. When the order is out for delivery, Track shows the 4-digit delivery OTP. Share that OTP with the rider only at the door." },
  { test: /return|refund|wapas|wallet/i, answer: "A refund is never more than what was paid. Refunds are added to your Conmart Wallet, not sent to a bank, card, or UPI. 3 din ke andar exchange; damage 12 ghante ke andar report karein. Exchange within 3 days; report damage within 12 hours. For help, open the order and tap Need help." },
  { test: /pay|paisa|cod|upi|card/i, answer: "Payment is cash on delivery for now." },
  { test: /cancel/i, answer: "You can cancel your order from Track until it is handed to the rider." },
  { test: /bulk|contractor|bada order/i, answer: "Tell us the site, the material and the quantity. We will price a contractor order." },
];

export type ChatProductHit = Pick<SuggestProduct, "id" | "slug" | "title" | "brand" | "pricePaise"> & {
  comparePaise?: number | null;
  image: string | null;
  imageUrl: string | null;
  inStock: boolean;
  qty: number;
  shadePicker?: string;
  shadeRequired?: boolean;
};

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

export type ChatSearchResult = {
  reply: string;
  products: ChatProductHit[];
  cleanedQuery: string;
  expandedTerms: string[];
  prompt: string;
  shades?: ChatShadeHit[];
  paintContext?: string;
  actions: ChatAction[];
  projectContext?: string;
  projectMarkers?: string[];
  projectMinNumbered?: number;
  blocks?: ChatBlock[];
  state?: ChatOrderState;
  displayText?: string;
};

export type ChatAnswerOptions = {
  citySlug?: string;
  cityName?: string;
  etaTiming?: string;
  etaPin?: string;
  lang?: string;
  rain?: boolean;
  history?: ChatTurn[];
  messages?: ChatTurn[];
  customerId?: number | null;
  state?: ChatOrderState | null;
  action?: ChatClientAction | null;
};

const ORDER_TRACK_QUESTION = /\btrack\b|order status|where is my order|mera order|order kahan|ऑर्डर.{0,12}(कहाँ|कहां|स्टेटस)|live orders?|\bmy orders?\b/i;

export function isOrderTrackQuestion(question: string): boolean {
  return ORDER_TRACK_QUESTION.test(question);
}

const DELIVERY_TIME_QUESTION = /delivery time|how long.{0,20}deliver|deliver.{0,20}how long|kitni der|delivery kab|kab tak|डिलीवरी.{0,12}(कब|कितनी)|कितनी देर|delivery kitni/i;

export function isDeliveryTimeQuestion(question: string): boolean {
  return DELIVERY_TIME_QUESTION.test(question);
}

function chatReplyLang(question: string, lang?: string, historyLang?: ChatLang | null): ChatLang {
  return detectChatLang(question, lang, historyLang);
}

function liveDeliveryTiming(): string {
  try {
    const { getSetting } = require("./settings") as typeof import("./settings");
    return getSetting("delivery_timing") || "Fast delivery";
  } catch {
    return "Fast delivery";
  }
}

function deliveryTimeReply(cityName: string, lang: "en" | "hi" | "hinglish", etaTiming: string, etaPin: string): string {
  const cityHi = cityName === "Lucknow" ? "लखनऊ" : cityName;
  const timing = etaTiming || liveDeliveryTiming();
  if (lang === "hi") {
    const aim = etaPin ? ` ${etaPin} के लिए ${timing.replace(/minutes?/i, "मिनट")}।` : ` समय: ${timing}।`;
    return `हम पूरे ${cityHi} में, सर्विस वाले पिनकोड पर डिलीवरी करते हैं। समय पिनकोड पर निर्भर करता है।${aim}`;
  }
  if (lang === "hinglish") {
    const aim = etaPin ? ` ${etaPin} ke liye ${timing}.` : ` Time: ${timing}.`;
    return `Hum poore ${cityName} mein, service wale pincode par delivery karte hain. Time pincode par depend karta hai.${aim}`;
  }
  const aim = etaPin ? ` ${timing} for ${etaPin}.` : ` ${timing}.`;
  return `We deliver across ${cityName}, anywhere, at the pincodes we serve. The time depends on the pincode.${aim}`;
}

function looksLikeSupportQuestion(question: string): boolean {
  return isDeliveryTimeQuestion(question) || isOpsSupportQuestion(question) || SUPPORT_REPLIES.some((row) => row.test.test(question));
}

function supportAnswer(question: string, rain: boolean, cityName: string, etaTiming = "", lang: "en" | "hi" | "hinglish" = "en", citySlug = "lucknow", customerId?: number | null): string | null {
  const ops = opsSupportReply(question, lang, citySlug, customerId);
  if (ops) return ops;
  const hit = SUPPORT_REPLIES.find((row) => row.test.test(question));
  if (!hit) return null;
  if (/gst invoice|tax invoice|invoice|bill copy|gstin/i.test(question)) {
    let gstin = "";
    try {
      const { getSetting } = require("./settings") as typeof import("./settings");
      gstin = (getSetting("gstin") || "").trim();
    } catch {
      gstin = "";
    }
    if (!gstin) return "GST invoice will be available once billing details are finalised.";
    return "A GST invoice is issued after billing details are finalised for that order.";
  }
  if (rain && /deliver|time|eta|kab/i.test(question)) return `Rain can add 15–30 minutes in ${cityName}. Aim for 75–90 minutes.`;
  if (/all over|anywhere|poore|पूरे|kahin bhi|कहीं भी|deliver all over/i.test(question)) {
    const aim = etaTiming ? ` For your pincode the aim is ${etaTiming}.` : " Check your pincode to see the delivery aim for that pin.";
    return `Yes. Delivery across ${cityName}, anywhere.${aim}`;
  }
  return hit.answer;
}

function shadeQuestionWins(question: string, history: ChatTurn[]): boolean {
  const intent = parsePaintQuery(question, history);
  if (intent.wantsPrimer) return false;
  if (intent.followUpPaint) return true;
  return Boolean(intent.colour && intent.wantsFinishPaint);
}

function historyFrom(options?: ChatAnswerOptions): ChatTurn[] {
  const rows = options?.history || options?.messages || [];
  return rows
    .filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.text === "string" && turn.text.trim())
    .map((turn) => ({ role: turn.role, text: turn.text.trim().slice(0, 800) }))
    .slice(-16);
}

function rankChatProducts(products: ChatProductHit[]): ChatProductHit[] {
  return [...products].sort((a, b) => Number(b.inStock) - Number(a.inStock));
}

function viewAllAction(query: string, total: number, shown: number, categorySlug?: string | null): ChatAction[] {
  if (total <= shown) return [];
  const href = categorySlug ? `/c/${categorySlug}` : `/search?q=${encodeURIComponent(query)}`;
  return [{ type: "view_all", label: "View all", href, query, categorySlug: categorySlug || null, total }];
}

function chatHitFromSuggest(product: SuggestProduct): ChatProductHit {
  const photos = chatProductImages(product.id, product.image, product.image);
  const qty = Number(product.qty ?? 0) || 0;
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    pricePaise: product.pricePaise,
    comparePaise: consistentComparePaise(product.pricePaise, product.comparePaise),
    image: photos.image,
    imageUrl: photos.imageUrl,
    inStock: qty > 0,
    qty,
    shadeRequired: product.shadeRequired,
  };
}

function paintHits(products: ChatPaintProduct[]): ChatProductHit[] {
  return products.map((product) => {
    const photos = chatProductImages(product.id, product.image, product.imageUrl);
    const qty = Number(product.qty ?? 0) || 0;
    return {
      id: product.id,
      slug: product.slug,
      title: product.title,
      brand: product.brand,
      pricePaise: product.pricePaise,
      comparePaise: consistentComparePaise(product.pricePaise, product.comparePaise),
      image: photos.image,
      imageUrl: photos.imageUrl,
      inStock: product.inStock ?? qty > 0,
      qty,
      shadePicker: product.shadePicker,
      shadeRequired: product.shadeRequired,
    };
  });
}

function withCleanReply(result: ChatSearchResult): ChatSearchResult {
  return { ...result, reply: sanitizeChatReply(result.reply) };
}

export function searchPaintShadesForChat(query: string, citySlug = "lucknow", history: ChatTurn[] = [], limit = CHAT_PRODUCT_LIMIT): ChatSearchResult | null {
  if (!isPaintShadeQuestion(query, history)) return null;
  const intent = parsePaintQuery(query, history);
  const shades = matchPaintShades(intent.colour, intent.finish);
  const products = listTintableFinishPaints(citySlug, intent.finish, limit);
  if (!products.length) return null;
  const cleaned = stripFillerWords(query) || query.trim();
  const total = countTintableFinishPaints(citySlug, intent.finish);
  return {
    reply: paintShadeReply(intent, shades, products),
    products: rankChatProducts(paintHits(products)),
    cleanedQuery: cleaned,
    expandedTerms: [intent.colour?.label, intent.finish, "shade card", "tintable paint"].filter((item): item is string => Boolean(item)),
    prompt: chatSystemPrompt(citySlug),
    shades,
    paintContext: paintContextBlock(intent, shades, products),
    actions: viewAllAction(cleaned, total, products.length, "paints-and-finishes"),
  };
}

export function searchProductsForChat(query: string, citySlug = "lucknow", limit = CHAT_PRODUCT_LIMIT, history: ChatTurn[] = []): ChatSearchResult {
  if (!shadeQuestionWins(query, history)) {
    const project = searchProjectGuideForChat(query, citySlug, limit);
    if (project) return project;
  }
  const painted = searchPaintShadesForChat(query, citySlug, history, limit);
  if (painted) return painted;
  const found = suggestCatalog(query, citySlug, { limit, offset: 0 });
  const products = rankChatProducts(found.products.map(chatHitFromSuggest));
  const cleaned = found.cleanedQuery || stripFillerWords(query);
  const categorySlug = found.categories[0]?.slug || null;
  if (products.length) {
    const names = products.map((product) => product.title).join("; ");
    return {
      reply: `Yes, matching catalog products are available: ${names}. Search expanded “${cleaned}” to ${found.expandedTerms.slice(0, 8).join(", ")}.`,
      products,
      cleanedQuery: cleaned,
      expandedTerms: found.expandedTerms,
      prompt: chatSystemPrompt(citySlug),
      actions: viewAllAction(cleaned || query, found.total, products.length, categorySlug),
    };
  }
  return {
    reply: cleaned
      ? `No catalog match for “${cleaned}” after checking Lucknow trade names such as WC, faucet, hinge, and TMT. Call the store if you want us to confirm a special order.`
      : "Ask about a product, delivery, pincode, order, or payment.",
    products,
    cleanedQuery: cleaned,
    expandedTerms: found.expandedTerms,
    prompt: chatSystemPrompt(citySlug),
    actions: [],
  };
}

export function answerChatQuestion(question: string, options?: ChatAnswerOptions): ChatSearchResult {
  const citySlug = options?.citySlug || "lucknow";
  const cityName = options?.cityName || "Lucknow";
  const rain = Boolean(options?.rain);
  const history = historyFrom(options);
  const trimmed = question.trim();
  const cleaned = stripFillerWords(trimmed);
  if (looksLikeConmartEmailQuestion(trimmed)) {
    return { reply: conmartEmailReply(), products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: chatSystemPrompt(citySlug), actions: [] };
  }
  const policy = answerReturnPolicyChat({
    question: trimmed,
    lang: options?.lang,
    customerId: options?.customerId,
    action: options?.action,
  });
  if (policy) {
    return {
      reply: policy.reply,
      products: [],
      cleanedQuery: cleaned,
      expandedTerms: [],
      prompt: chatSystemPrompt(citySlug),
      actions: policy.actions,
      blocks: policy.blocks,
      state: policy.state,
      displayText: policy.displayText,
    };
  }
  const refunded = answerRefundChat({
    question: trimmed,
    lang: options?.lang,
    history,
    customerId: options?.customerId,
    state: options?.state,
    action: options?.action,
  });
  if (refunded) {
    return {
      reply: refunded.reply,
      products: [],
      cleanedQuery: cleaned,
      expandedTerms: [],
      prompt: chatSystemPrompt(citySlug),
      actions: refunded.actions,
      blocks: refunded.blocks,
      state: refunded.state,
      displayText: refunded.displayText,
    };
  }
  const returned = answerReturnChat({
    question: trimmed,
    lang: options?.lang,
    history,
    customerId: options?.customerId,
    state: options?.state,
    action: options?.action,
  });
  if (returned) {
    return {
      reply: returned.reply,
      products: [],
      cleanedQuery: cleaned,
      expandedTerms: [],
      prompt: chatSystemPrompt(citySlug),
      actions: returned.actions,
      blocks: returned.blocks,
      state: returned.state,
      displayText: returned.displayText,
    };
  }
  const order = answerOrderChat({
    question: trimmed,
    lang: options?.lang,
    history,
    customerId: options?.customerId,
    state: options?.state,
    action: options?.action,
  });
  if (order) {
    return {
      reply: order.reply,
      products: [],
      cleanedQuery: cleaned,
      expandedTerms: [],
      prompt: chatSystemPrompt(citySlug),
      actions: order.actions,
      blocks: order.blocks,
      state: order.state,
      displayText: order.displayText,
    };
  }
  if (isKaarigarQuestion(trimmed)) {
    const reply = kaarigarChatReply(trimmed, chatReplyLang(trimmed, options?.lang));
    if (reply) return { reply, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: chatSystemPrompt(citySlug), actions: [{ type: "view_all", label: "Kaarigar portal", href: "/kaarigar" }] };
  }
  if (!shadeQuestionWins(trimmed, history)) {
    const project = searchProjectGuideForChat(trimmed, citySlug);
    if (project) return withCleanReply(project);
  }
  const painted = searchPaintShadesForChat(trimmed, citySlug, history);
  if (painted) return withCleanReply(painted);
  if (isDeliveryTimeQuestion(trimmed)) {
    return {
      reply: deliveryTimeReply(cityName, chatReplyLang(trimmed, options?.lang), options?.etaTiming || "", options?.etaPin || ""),
      products: [],
      cleanedQuery: cleaned,
      expandedTerms: [],
      prompt: chatSystemPrompt(citySlug),
      actions: [],
    };
  }
  if (isOpsSupportQuestion(trimmed)) {
    const lang = chatReplyLang(trimmed, options?.lang);
    const reply = opsSupportReply(trimmed, lang, citySlug, options?.customerId);
    if (reply) {
      return { reply, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: chatSystemPrompt(citySlug), actions: [] };
    }
  }
  if (isOrderTrackQuestion(trimmed)) {
    const lang = chatReplyLang(trimmed, options?.lang);
    return {
      reply:
        lang === "hi"
          ? "अपने ऑर्डर देखने के लिए OTP से लॉगिन करें।"
          : lang === "hinglish"
            ? "Apne orders dekhne ke liye OTP se login karo."
            : "Please log in with OTP to see your orders.",
      products: [],
      cleanedQuery: cleaned,
      expandedTerms: [],
      prompt: chatSystemPrompt(citySlug),
      actions: [],
    };
  }
  const productish = Boolean(cleaned) && !/^(delivery|pincode|order|payment|refund|return)s?$/.test(cleaned);
  if (productish) {
    const searched = searchProductsForChat(trimmed, citySlug, CHAT_PRODUCT_LIMIT, history);
    if (searched.products.length) return withCleanReply(searched);
    if (!looksLikeSupportQuestion(trimmed)) return withCleanReply(searched);
  }
  const support = supportAnswer(trimmed, rain, cityName, options?.etaTiming || "", chatReplyLang(trimmed, options?.lang), citySlug, options?.customerId);
  if (support) {
    return { reply: support, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: chatSystemPrompt(citySlug), actions: [] };
  }
  if (productish) return withCleanReply(searchProductsForChat(trimmed, citySlug, CHAT_PRODUCT_LIMIT, history));
  const lang = chatReplyLang(trimmed, options?.lang);
  if (history.length > 1) {
    const clarify =
      lang === "hi"
        ? "पिछली बात के बारे में थोड़ा और बताएँ — ऑर्डर, डिलीवरी, या प्रोडक्ट?"
        : lang === "hinglish"
          ? "Pichhli baat ke baare mein thoda aur batao — order, delivery, ya product?"
          : "Tell me a bit more about the last question — an order, delivery, or a product?";
    return { reply: clarify, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: chatSystemPrompt(citySlug), actions: [] };
  }
  return {
    reply:
      lang === "hi"
        ? "प्रोडक्ट, डिलीवरी, पिनकोड, ऑर्डर या पेमेंट के बारे में पूछें। मदद के लिए ऑर्डर खोलकर Need help दबाएँ।"
        : lang === "hinglish"
          ? "Product, delivery, pincode, order ya payment ke baare mein poochho. Madad ke liye order kholo aur Need help dabao."
          : "Ask about a product, delivery, pincode, order, or payment. For help, open the order and tap Need help.",
    products: [],
    cleanedQuery: cleaned,
    expandedTerms: [],
    prompt: chatSystemPrompt(citySlug),
    actions: [],
  };
}

export async function answerChatQuestionLive(question: string, options?: ChatAnswerOptions): Promise<ChatSearchResult> {
  const result = answerChatQuestion(question, options);
  if (
    looksLikeConmartEmailQuestion(question.trim()) ||
    isDeliveryTimeQuestion(question.trim()) ||
    isOrderTrackQuestion(question.trim()) ||
    isOpsSupportQuestion(question.trim()) ||
    isKaarigarQuestion(question.trim()) ||
    isOrderAgentQuestion(question.trim(), historyFrom(options), options?.state) ||
    isReturnPolicyQuestion(question.trim()) ||
    isReturnAgentQuestion(question.trim(), historyFrom(options), options?.state, options?.action) ||
    isRefundAgentQuestion(question.trim(), historyFrom(options), options?.state) ||
    result.blocks?.length
  ) {
    return result;
  }
  const { synthesizeChatReply } = await import("./chat-gemini");
  const synthesized = await synthesizeChatReply(question, result, historyFrom(options));
  if (!synthesized) return result;
  return { ...result, reply: sanitizeChatReply(synthesized) };
}

export function readChatTurns(value: unknown): ChatTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: ChatTurn[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const item = row as { role?: unknown; text?: unknown; from?: unknown };
    const role = item.role === "assistant" || item.from === "bot" ? "assistant" : item.role === "user" || item.from === "me" ? "user" : null;
    const text = String(item.text || "").trim();
    if (!role || !text) continue;
    turns.push({ role, text: text.slice(0, 800) });
  }
  return turns.slice(-16);
}

export function readChatState(value: unknown): ChatOrderState | null {
  if (!value || typeof value !== "object") return null;
  const row = value as ChatOrderState;
    const intent = row.intent === "cancel" || row.intent === "track" || row.intent === "live" || row.intent === "status" || row.intent === "return" || row.intent === "refund" ? row.intent : null;
  const selectedOrderId = Number(row.selectedOrderId);
  const pendingCancelOrderId = Number(row.pendingCancelOrderId);
  const pendingReturnOrderId = Number(row.pendingReturnOrderId);
  const pendingReturnItemId = Number(row.pendingReturnItemId);
  const returnStep =
    row.returnStep === "order" || row.returnStep === "items" || row.returnStep === "qty" || row.returnStep === "more" || row.returnStep === "reason" || row.returnStep === "photo" || row.returnStep === "confirm"
      ? row.returnStep
      : null;
  return {
    intent,
    selectedOrderId: Number.isFinite(selectedOrderId) && selectedOrderId > 0 ? selectedOrderId : null,
    pendingCancelOrderId: Number.isFinite(pendingCancelOrderId) && pendingCancelOrderId > 0 ? pendingCancelOrderId : null,
    lang: row.lang === "en" || row.lang === "hi" || row.lang === "hinglish" ? row.lang : null,
    apologizedOrderIds: Array.isArray(row.apologizedOrderIds) ? row.apologizedOrderIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0) : [],
    returnStep,
    returnItems: Array.isArray(row.returnItems)
      ? row.returnItems
          .map((pick) => ({ itemId: Number(pick.itemId), qty: Number(pick.qty) }))
          .filter((pick) => Number.isFinite(pick.itemId) && pick.itemId > 0 && Number.isFinite(pick.qty) && pick.qty > 0)
      : [],
    returnReason: typeof row.returnReason === "string" ? row.returnReason : null,
    returnPhotoUrl: typeof row.returnPhotoUrl === "string" ? row.returnPhotoUrl.slice(0, 500) : null,
    pendingReturnItemId: Number.isFinite(pendingReturnItemId) && pendingReturnItemId > 0 ? pendingReturnItemId : null,
    pendingReturnOrderId: Number.isFinite(pendingReturnOrderId) && pendingReturnOrderId > 0 ? pendingReturnOrderId : null,
    cancelStep: row.cancelStep === "reason" || row.cancelStep === "late_choice" || row.cancelStep === "comment" || row.cancelStep === "confirm" || row.cancelStep === "address" ? row.cancelStep : null,
    cancelReasonCode: typeof row.cancelReasonCode === "string" ? row.cancelReasonCode : null,
    cancelReasonText: typeof row.cancelReasonText === "string" ? row.cancelReasonText : null,
    cancelComment: typeof row.cancelComment === "string" ? row.cancelComment : null,
  };
}

export function readChatAction(value: unknown): ChatClientAction | null {
  if (!value || typeof value !== "object") return null;
  const row = value as ChatClientAction;
  const type = String(row.type || "").trim();
  if (!type) return null;
  const orderId = Number(row.orderId);
  const itemId = Number(row.itemId);
  const qty = Number(row.qty);
  return {
    type,
    orderId: Number.isFinite(orderId) && orderId > 0 ? orderId : undefined,
    query: typeof row.query === "string" ? row.query.slice(0, 800) : undefined,
    itemId: Number.isFinite(itemId) && itemId > 0 ? itemId : undefined,
    qty: Number.isFinite(qty) && qty > 0 ? qty : undefined,
    reason: typeof row.reason === "string" ? row.reason.slice(0, 40) : undefined,
  };
}

export function latestChatQuestion(body: Record<string, unknown>): string {
  const direct = String(body.q || body.question || body.text || "").trim();
  if (direct) return direct.slice(0, 800);
  const turns = readChatTurns(body.messages || body.history);
  const lastUser = [...turns].reverse().find((turn) => turn.role === "user");
  return (lastUser?.text || "").slice(0, 800);
}

export { sanitizeChatReply };

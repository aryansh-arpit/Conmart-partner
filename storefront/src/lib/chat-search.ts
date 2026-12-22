import { conmartEmailReply, looksLikeConmartEmailQuestion } from "./contact-emails";
import { detectGuideLanguage } from "./chat-projects";
import { t } from "./i18n";
import { searchProjectGuideForChat } from "./chat-projects";
import { catalogSearchPrompt, stripFillerWords } from "./search-synonyms";
import { suggestCatalog, type SuggestProduct } from "./search-suggest";
import { chatProductImages } from "./product-image";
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

export const CHAT_SYSTEM_PROMPT = catalogSearchPrompt();
export const CHAT_PRODUCT_LIMIT = 10;

const SUPPORT_REPLIES: { test: RegExp; answer: string }[] = [
  { test: /pincode|pin code|deliver|kitni der|delivery time|\bkab\b|eta/i, answer: "Enter your pincode in the checker at the top. The time shown there is the aim for that pin." },
  { test: /track|order|status/i, answer: "Open Account to see your orders." },
  { test: /return|refund|wapas/i, answer: "Damaged or wrong material can be reported the same day. The refund note is on the Refunds page." },
  { test: /pay|paisa|cod|upi|card/i, answer: "Cash on delivery is available. Online payment shows only when it is switched on." },
  { test: /cancel/i, answer: "Open the order from Account, or call the store number in the footer." },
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
  type: "prompt" | "category" | "view_all";
  label: string;
  href?: string;
  query?: string;
  categorySlug?: string | null;
  total?: number;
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
};

export type ChatAnswerOptions = {
  citySlug?: string;
  cityName?: string;
  rain?: boolean;
  history?: ChatTurn[];
  messages?: ChatTurn[];
};

export function looksLikeLanguageQuestionForTest(question: string): boolean {
  return looksLikeLanguageQuestion(question);
}

function languageQuestionLang(question: string): "en" | "hi" | "hinglish" {
  if (/[\u0900-\u097f]/.test(question)) return "hi";
  const folded = question.toLowerCase();
  if (/\b(bhasha|kaise|badle|badlo|karein|karo|mein)\b/.test(folded)) return "hinglish";
  return detectGuideLanguage(question);
}

function looksLikeLanguageQuestion(question: string): boolean {
  const raw = question.trim();
  if (!raw) return false;
  if (/भाषा|लैंग्वेज|language/.test(raw) && /बदल|change|switch|कैसे|kaise|how/.test(raw.toLowerCase() + raw)) return true;
  const folded = raw.toLowerCase();
  if (/\b(change|switch|set)\b.*\b(language|lang|bhasha)\b/.test(folded)) return true;
  if (/\b(language|lang|bhasha)\b.*\b(change|switch|kaise|how)\b/.test(folded)) return true;
  if (/\bhow (do i|to|can i) (change|switch) (the )?(language|lang)\b/.test(folded)) return true;
  if (/\bbhasha (kaise|badle|change)\b/.test(folded)) return true;
  if (/भाषा\s*(कैसे|बदल)/.test(raw)) return true;
  return false;
}

function looksLikeSupportQuestion(question: string): boolean {
  return SUPPORT_REPLIES.some((row) => row.test.test(question));
}

function supportAnswer(question: string, rain: boolean, cityName: string): string | null {
  const hit = SUPPORT_REPLIES.find((row) => row.test.test(question));
  if (!hit) return null;
  if (rain && /deliver|time|eta|kab/i.test(question)) return `Rain can add 15–30 minutes in ${cityName}. Aim for 75–90 minutes.`;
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
    comparePaise: product.comparePaise,
    image: photos.image,
    imageUrl: photos.imageUrl,
    inStock: qty > 0,
    qty,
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
      comparePaise: product.comparePaise,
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
    prompt: CHAT_SYSTEM_PROMPT,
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
      prompt: CHAT_SYSTEM_PROMPT,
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
    prompt: CHAT_SYSTEM_PROMPT,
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
    return { reply: conmartEmailReply(), products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: CHAT_SYSTEM_PROMPT, actions: [] };
  }
  if (looksLikeLanguageQuestion(trimmed)) {
    return { reply: t(languageQuestionLang(trimmed), "chat_language_help"), products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: CHAT_SYSTEM_PROMPT, actions: [] };
  }
  if (!shadeQuestionWins(trimmed, history)) {
    const project = searchProjectGuideForChat(trimmed, citySlug);
    if (project) return withCleanReply(project);
  }
  const painted = searchPaintShadesForChat(trimmed, citySlug, history);
  if (painted) return withCleanReply(painted);
  const productish = Boolean(cleaned) && !/^(delivery|pincode|order|payment|refund|return)s?$/.test(cleaned);
  if (productish) {
    const searched = searchProductsForChat(trimmed, citySlug, CHAT_PRODUCT_LIMIT, history);
    if (searched.products.length) return withCleanReply(searched);
    if (!looksLikeSupportQuestion(trimmed)) return withCleanReply(searched);
  }
  const support = supportAnswer(trimmed, rain, cityName);
  if (support) {
    return { reply: support, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: CHAT_SYSTEM_PROMPT, actions: [] };
  }
  if (productish) return withCleanReply(searchProductsForChat(trimmed, citySlug, CHAT_PRODUCT_LIMIT, history));
  return {
    reply: "I'll connect you to our team. Call the store number in the footer.",
    products: [],
    cleanedQuery: cleaned,
    expandedTerms: [],
    prompt: CHAT_SYSTEM_PROMPT,
    actions: [],
  };
}

export async function answerChatQuestionLive(question: string, options?: ChatAnswerOptions): Promise<ChatSearchResult> {
  const result = answerChatQuestion(question, options);
  if (looksLikeConmartEmailQuestion(question.trim()) || looksLikeLanguageQuestion(question.trim())) return result;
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

export function latestChatQuestion(body: Record<string, unknown>): string {
  const direct = String(body.q || body.question || body.text || "").trim();
  if (direct) return direct.slice(0, 800);
  const turns = readChatTurns(body.messages || body.history);
  const lastUser = [...turns].reverse().find((turn) => turn.role === "user");
  return (lastUser?.text || "").slice(0, 800);
}

export { sanitizeChatReply };

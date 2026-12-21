import { catalogSearchPrompt, stripFillerWords } from "./search-synonyms";
import { suggestCatalog, type SuggestProduct } from "./search-suggest";
import {
  isPaintShadeQuestion,
  listTintableFinishPaints,
  matchPaintShades,
  paintContextBlock,
  paintShadeReply,
  parsePaintQuery,
  type ChatPaintProduct,
  type ChatShadeHit,
  type ChatTurn,
} from "./chat-paint";

export const CHAT_SYSTEM_PROMPT = catalogSearchPrompt();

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
  image?: string | null;
  imageUrl?: string | null;
  shadePicker?: string;
  shadeRequired?: boolean;
};

export type ChatSearchResult = {
  reply: string;
  products: ChatProductHit[];
  cleanedQuery: string;
  expandedTerms: string[];
  prompt: string;
  shades?: ChatShadeHit[];
  paintContext?: string;
};

export type ChatAnswerOptions = {
  citySlug?: string;
  cityName?: string;
  rain?: boolean;
  history?: ChatTurn[];
  messages?: ChatTurn[];
};

function looksLikeSupportQuestion(question: string): boolean {
  return SUPPORT_REPLIES.some((row) => row.test.test(question));
}

function supportAnswer(question: string, rain: boolean, cityName: string): string | null {
  const hit = SUPPORT_REPLIES.find((row) => row.test.test(question));
  if (!hit) return null;
  if (rain && /deliver|time|eta|kab/i.test(question)) return `Rain can add 15–30 minutes in ${cityName}. Aim for 75–90 minutes.`;
  return hit.answer;
}

function historyFrom(options?: ChatAnswerOptions): ChatTurn[] {
  const rows = options?.history || options?.messages || [];
  return rows
    .filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.text === "string" && turn.text.trim())
    .map((turn) => ({ role: turn.role, text: turn.text.trim().slice(0, 800) }))
    .slice(-16);
}

function paintHits(products: ChatPaintProduct[]): ChatProductHit[] {
  return products.map((product) => ({
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    pricePaise: product.pricePaise,
    comparePaise: product.comparePaise,
    image: product.image,
    imageUrl: product.imageUrl,
    shadePicker: product.shadePicker,
    shadeRequired: product.shadeRequired,
  }));
}

export function searchPaintShadesForChat(query: string, citySlug = "lucknow", history: ChatTurn[] = [], limit = 5): ChatSearchResult | null {
  if (!isPaintShadeQuestion(query, history)) return null;
  const intent = parsePaintQuery(query, history);
  const shades = matchPaintShades(intent.colour, intent.finish);
  const products = listTintableFinishPaints(citySlug, intent.finish, limit);
  if (!products.length) return null;
  const cleaned = stripFillerWords(query) || query.trim();
  return {
    reply: paintShadeReply(intent, shades, products),
    products: paintHits(products),
    cleanedQuery: cleaned,
    expandedTerms: [intent.colour?.label, intent.finish, "shade card", "tintable paint"].filter((item): item is string => Boolean(item)),
    prompt: CHAT_SYSTEM_PROMPT,
    shades,
    paintContext: paintContextBlock(intent, shades, products),
  };
}

export function searchProductsForChat(query: string, citySlug = "lucknow", limit = 5, history: ChatTurn[] = []): ChatSearchResult {
  const painted = searchPaintShadesForChat(query, citySlug, history, limit);
  if (painted) return painted;
  const found = suggestCatalog(query, citySlug, { limit, offset: 0 });
  const products = found.products.map((product) => ({
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    pricePaise: product.pricePaise,
  }));
  const cleaned = found.cleanedQuery || stripFillerWords(query);
  if (products.length) {
    const names = products.map((product) => product.title).join("; ");
    return {
      reply: `Yes, matching catalog products are available: ${names}. Search expanded “${cleaned}” to ${found.expandedTerms.slice(0, 8).join(", ")}.`,
      products,
      cleanedQuery: cleaned,
      expandedTerms: found.expandedTerms,
      prompt: CHAT_SYSTEM_PROMPT,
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
  };
}

export function answerChatQuestion(question: string, options?: ChatAnswerOptions): ChatSearchResult {
  const citySlug = options?.citySlug || "lucknow";
  const cityName = options?.cityName || "Lucknow";
  const rain = Boolean(options?.rain);
  const history = historyFrom(options);
  const trimmed = question.trim();
  const cleaned = stripFillerWords(trimmed);
  const painted = searchPaintShadesForChat(trimmed, citySlug, history);
  if (painted) return painted;
  const productish = Boolean(cleaned) && !/^(delivery|pincode|order|payment|refund|return)s?$/.test(cleaned);
  if (productish) {
    const searched = searchProductsForChat(trimmed, citySlug, 5, history);
    if (searched.products.length) return searched;
    if (!looksLikeSupportQuestion(trimmed)) return searched;
  }
  const support = supportAnswer(trimmed, rain, cityName);
  if (support) {
    return { reply: support, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: CHAT_SYSTEM_PROMPT };
  }
  if (productish) return searchProductsForChat(trimmed, citySlug, 5, history);
  return {
    reply: "I'll connect you to our team. Call the store number in the footer.",
    products: [],
    cleanedQuery: cleaned,
    expandedTerms: [],
    prompt: CHAT_SYSTEM_PROMPT,
  };
}

export async function answerChatQuestionLive(question: string, options?: ChatAnswerOptions): Promise<ChatSearchResult> {
  const result = answerChatQuestion(question, options);
  const { synthesizeChatReply } = await import("./chat-gemini");
  const synthesized = await synthesizeChatReply(question, result, historyFrom(options));
  if (!synthesized) return result;
  return { ...result, reply: synthesized };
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

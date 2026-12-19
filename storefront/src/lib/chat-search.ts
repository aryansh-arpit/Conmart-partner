import { catalogSearchPrompt, stripFillerWords } from "./search-synonyms";
import { suggestCatalog, type SuggestProduct } from "./search-suggest";

export const CHAT_SYSTEM_PROMPT = catalogSearchPrompt();

const SUPPORT_REPLIES: { test: RegExp; answer: string }[] = [
  { test: /pincode|pin code|deliver|kitni der|delivery time|\bkab\b|eta/i, answer: "Enter your pincode in the checker at the top. The time shown there is the aim for that pin." },
  { test: /track|order|status/i, answer: "Open Account to see your orders." },
  { test: /return|refund|wapas/i, answer: "Damaged or wrong material can be reported the same day. The refund note is on the Refunds page." },
  { test: /pay|paisa|cod|upi|card/i, answer: "Cash on delivery is available. Online payment shows only when it is switched on." },
  { test: /cancel/i, answer: "Open the order from Account, or call the store number in the footer." },
  { test: /bulk|contractor|bada order/i, answer: "Tell us the site, the material and the quantity. We will price a contractor order." },
];

export type ChatProductHit = Pick<SuggestProduct, "id" | "slug" | "title" | "brand" | "pricePaise">;

export type ChatSearchResult = {
  reply: string;
  products: ChatProductHit[];
  cleanedQuery: string;
  expandedTerms: string[];
  prompt: string;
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

export function searchProductsForChat(query: string, citySlug = "lucknow", limit = 5): ChatSearchResult {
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

export function answerChatQuestion(
  question: string,
  options?: { citySlug?: string; cityName?: string; rain?: boolean },
): ChatSearchResult {
  const citySlug = options?.citySlug || "lucknow";
  const cityName = options?.cityName || "Lucknow";
  const rain = Boolean(options?.rain);
  const trimmed = question.trim();
  const cleaned = stripFillerWords(trimmed);
  const productish = Boolean(cleaned) && !/^(delivery|pincode|order|payment|refund|return)s?$/.test(cleaned);
  if (productish) {
    const searched = searchProductsForChat(trimmed, citySlug);
    if (searched.products.length) return searched;
    if (!looksLikeSupportQuestion(trimmed)) return searched;
  }
  const support = supportAnswer(trimmed, rain, cityName);
  if (support) {
    return { reply: support, products: [], cleanedQuery: cleaned, expandedTerms: [], prompt: CHAT_SYSTEM_PROMPT };
  }
  if (productish) return searchProductsForChat(trimmed, citySlug);
  return {
    reply: "I'll connect you to our team. Call the store number in the footer.",
    products: [],
    cleanedQuery: cleaned,
    expandedTerms: [],
    prompt: CHAT_SYSTEM_PROMPT,
  };
}

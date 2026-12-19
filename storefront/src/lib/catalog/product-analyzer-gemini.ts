import {
  analyzeProductRules,
  loadAnalyzerCatalog,
  loadProductById,
  type AnalyzerInput,
  type AnalyzerSource,
  type ProductAnalysis,
} from "./product-analyzer";

const GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const GEMINI_TIMEOUT_MS = 20_000;

type GeminiPart = { text?: string };
type GeminiChunk = { web?: { uri?: string; title?: string } };
type GeminiResponse = {
  candidates?: {
    content?: { parts?: GeminiPart[] };
    groundingMetadata?: { groundingChunks?: GeminiChunk[] };
  }[];
};

function geminiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function geminiConfigured(): boolean {
  return Boolean(geminiKey());
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function parseGroundingSources(payload: unknown): AnalyzerSource[] {
  const body = payload as GeminiResponse;
  const chunks = body?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sources: AnalyzerSource[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const url = (chunk.web?.uri || "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    sources.push({ title: (chunk.web?.title || url).trim(), url });
  }
  return sources;
}

export function parseGeminiAnalysisText(payload: unknown): Record<string, unknown> | null {
  const body = payload as GeminiResponse;
  const text = (body?.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("\n");
  return extractJsonObject(text);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string" && item.trim()) out[key] = item.trim();
    else if (typeof item === "number") out[key] = String(item);
  }
  return out;
}

function mergeGemini(base: ProductAnalysis, parsed: Record<string, unknown>, sources: AnalyzerSource[]): ProductAnalysis {
  const verdict = asString(parsed.verdict);
  const confidence = asString(parsed.confidence);
  const attributes = { ...base.attributes, ...asRecord(parsed.attributes) };
  const missingRaw = Array.isArray(parsed.missingMarketVariants) ? parsed.missingMarketVariants : [];
  const missing = missingRaw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      const name = asString(row.name);
      if (!name) return null;
      return { name, attributes: asRecord(row.attributes), reason: asString(row.reason) || "Sold in India and not yet in the Conmart catalog." };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  return {
    ...base,
    verdict: (["ALREADY_GROUPED", "CAN_GROUP_EXISTING", "EXPANDABLE_MISSING_VARIANTS", "STANDALONE"] as const).includes(verdict as ProductAnalysis["verdict"])
      ? (verdict as ProductAnalysis["verdict"])
      : base.verdict,
    confidence: (["high", "medium", "review"] as const).includes(confidence as ProductAnalysis["confidence"])
      ? (confidence as ProductAnalysis["confidence"])
      : base.confidence,
    reason: asString(parsed.reason) || base.reason,
    attributes,
    missingMarketVariants: missing.length ? missing : base.missingMarketVariants,
    sources,
    researchMode: "gemini",
  };
}

function researchPrompt(product: AnalyzerInput, base: ProductAnalysis): string {
  return [
    "You are researching construction and electrical products sold in India for Conmart, a Lucknow hardware store.",
    "Use Google Search to find real variant axes and missing SKUs. Reply with JSON only, no markdown.",
    "JSON shape:",
    JSON.stringify({
      verdict: "ALREADY_GROUPED | CAN_GROUP_EXISTING | EXPANDABLE_MISSING_VARIANTS | STANDALONE",
      confidence: "high | medium | review",
      reason: "short explanation",
      suggestedCategory: base.suggestedCategory?.name || "",
      suggestedSubCategory: base.suggestedSubCategory?.name || "",
      attributes: base.attributes,
      missingMarketVariants: [{ name: "variant name", attributes: { shelfCount: "3 Shelf" }, reason: "why" }],
    }),
    "Product:",
    JSON.stringify({
      name: product.name,
      brand: product.brand || "",
      description: product.description || product.summary || product.detailsHtml || "",
      category: product.category || product.categoryName || "",
      sku: product.sku || "",
    }),
    "Current deterministic analysis:",
    JSON.stringify({
      verdict: base.verdict,
      attributes: base.attributes,
      matching: base.matchingExistingProducts,
      missingMarketVariants: base.missingMarketVariants.slice(0, 8),
    }),
  ].join("\n");
}

async function callGemini(prompt: string): Promise<unknown> {
  const key = geminiKey();
  if (!key) throw new Error("missing-key");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const response = await fetch(GEMINI_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`gemini-http-${response.status}`);
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeProductLive(input: AnalyzerInput): Promise<ProductAnalysis> {
  const catalog = loadAnalyzerCatalog();
  const product = input.id ? loadProductById(input.id) : null;
  const mergedInput: AnalyzerInput = product
    ? { ...product, description: product.summary, category: product.categoryName }
    : input;
  const base = analyzeProductRules(product || mergedInput, catalog);
  if (!geminiConfigured()) return { ...base, researchMode: "rules_fallback", sources: [] };
  try {
    const payload = await callGemini(researchPrompt(mergedInput, base));
    const parsed = parseGeminiAnalysisText(payload);
    const sources = parseGroundingSources(payload);
    if (!parsed) return { ...base, researchMode: "rules_fallback", sources };
    return mergeGemini(base, parsed, sources);
  } catch {
    return { ...base, researchMode: "rules_fallback", sources: [] };
  }
}

export async function analyzeProductBatch(inputs: AnalyzerInput[]): Promise<ProductAnalysis[]> {
  const limited = inputs.slice(0, 10);
  const results: ProductAnalysis[] = [];
  for (const input of limited) results.push(await analyzeProductLive(input));
  return results;
}

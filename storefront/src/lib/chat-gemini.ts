import { CHAT_SYSTEM_PROMPT, chatSystemPrompt, type ChatSearchResult } from "./chat-search";
import { looksLikeFalsePaintDenial, type ChatTurn } from "./chat-paint";

const GEMINI_TIMEOUT_MS = 12_000;
const PRIMARY_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-2.5-flash";

function geminiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function chatGeminiConfigured(): boolean {
  return Boolean(geminiKey());
}

function geminiUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

function replyKeepsProjectGuide(reply: string, markers: string[], minNumbered: number): boolean {
  const numbered = reply.split(/\n/).filter((line) => /^\d+\.\s+\S/.test(line.trim())).length;
  if (minNumbered > 0 && numbered >= minNumbered) return true;
  const hay = reply.toLowerCase();
  const hits = markers.filter((marker) => marker && hay.includes(marker.toLowerCase())).length;
  if (minNumbered <= 0) return hits > 0;
  return hits >= minNumbered;
}

function extractText(payload: unknown): string {
  const body = payload as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (body?.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("\n").trim();
}

async function generate(model: string, prompt: string): Promise<string> {
  const key = geminiKey();
  if (!key) throw new Error("missing-key");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const response = await fetch(geminiUrl(model), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`gemini-http-${response.status}`);
    return extractText(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeChatReply(
  question: string,
  result: ChatSearchResult,
  history: ChatTurn[] = [],
): Promise<string | null> {
  if (!chatGeminiConfigured()) return null;
  const historyText = history
    .slice(-8)
    .map((turn) => `${turn.role}: ${turn.text}`)
    .join("\n");
  const prompt = [
    result.prompt || chatSystemPrompt(),
    result.projectContext
      ? "Rewrite the project checklist in the customer's language (English, Hindi, or Hinglish). Keep every numbered stage. Do not invent products, shades, stock, or prices."
      : "Write a short customer reply in the customer's language: English, Hindi, or Hinglish. Do not invent products, shades, stock, or prices.",
    "If SHADE CARD context is present, you must use it. Never say we only have primer in a colour, and never say finish paint is unavailable just because the colour is missing from a product name.",
    result.projectContext || "",
    historyText ? `Conversation:\n${historyText}` : "",
    `Customer: ${question}`,
    `Deterministic catalog reply: ${result.reply}`,
    `Catalog products: ${result.products.map((product) => product.title).join("; ") || "none"}`,
    result.paintContext || "",
  ]
    .filter(Boolean)
    .join("\n\n");
  try {
    let text = "";
    try {
      text = await generate(PRIMARY_MODEL, prompt);
    } catch {
      text = await generate(FALLBACK_MODEL, prompt);
    }
    if (!text) return null;
    const clipped = text.slice(0, 1200);
    if ((result.paintContext || result.projectContext) && looksLikeFalsePaintDenial(clipped)) return null;
    if (result.projectContext && !replyKeepsProjectGuide(clipped, result.projectMarkers || [], result.projectMinNumbered ?? 1)) return null;
    return clipped;
  } catch {
    return null;
  }
}

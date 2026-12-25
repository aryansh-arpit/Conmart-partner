import { NextResponse } from "next/server";
import { bootstrap } from "@/lib/bootstrap";
import { answerChatQuestionLive, chatSystemPrompt, latestChatQuestion, readChatAction, readChatState, readChatTurns } from "@/lib/chat-search";
import { clientIp, rateLimit } from "@/lib/security";
import { lookupPin } from "@/lib/read";
import { requestLang } from "@/lib/api-lang";
import { customerFromToken } from "@/lib/customer-api";
import { chatWelcomeAll } from "@/lib/chat-welcome";

function customerIdFromRequest(request: Request): number | null {
  const header = request.headers.get("authorization") || "";
  const bearer = header.match(/^Bearer\s+(\S+)/i)?.[1] || "";
  const cookie = (request.headers.get("cookie") || "").match(/(?:^|;\s*)cm_customer=([^;]+)/);
  const token = bearer || (cookie ? decodeURIComponent(cookie[1]) : "");
  return customerFromToken(token)?.id ?? null;
}

function pinEta(request: Request): { etaTiming: string; etaPin: string } {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\s*)cm_pin=([^;]+)/);
  const raw = match ? decodeURIComponent(match[1]) : "";
  if (!raw) return { etaTiming: "", etaPin: "" };
  const pin = lookupPin(raw);
  return pin.status === "ok" ? { etaTiming: pin.timing, etaPin: pin.code } : { etaTiming: "", etaPin: "" };
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  bootstrap();
  if (!rateLimit(`chat:${await clientIp()}`, 40, 10 * 60 * 1000)) {
    return NextResponse.json({ ok: false, error: "Too many questions. Try again later." }, { status: 429 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Send a JSON question." }, { status: 400 });
  }
  const q = latestChatQuestion(body);
  const city = String(body.city || body.citySlug || "lucknow").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "lucknow";
  const cityName = String(body.cityName || "Lucknow").slice(0, 40);
  const rain = body.rain === true;
  const history = readChatTurns(body.messages || body.history);
  const bodyLang = String(body.lang || "").trim().toLowerCase();
  const lang = bodyLang === "en" || bodyLang === "hi" || bodyLang === "hinglish" ? bodyLang : await requestLang(request);
  const result = await answerChatQuestionLive(q, {
    citySlug: city,
    cityName,
    rain,
    history,
    lang,
    customerId: customerIdFromRequest(request),
    state: readChatState(body.state),
    action: readChatAction(body.action),
    ...pinEta(request),
  });
  return NextResponse.json({
    ok: true,
    reply: result.reply,
    products: result.products,
    cleanedQuery: result.cleanedQuery,
    expandedTerms: result.expandedTerms,
    shades: result.shades || [],
    actions: result.actions || [],
    blocks: result.blocks || [],
    state: result.state || null,
    displayText: result.displayText || result.reply,
    prompt: chatSystemPrompt(city),
    welcome: chatWelcomeAll(),
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") || "";
  const city = (url.searchParams.get("city") || "lucknow").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "lucknow";
  bootstrap();
  const result = await answerChatQuestionLive(q, { citySlug: city, lang: await requestLang(request), customerId: customerIdFromRequest(request), ...pinEta(request) });
  return NextResponse.json({
    ok: true,
    reply: result.reply,
    products: result.products,
    cleanedQuery: result.cleanedQuery,
    expandedTerms: result.expandedTerms,
    shades: result.shades || [],
    actions: result.actions || [],
    blocks: result.blocks || [],
    state: result.state || null,
    displayText: result.displayText || result.reply,
    welcome: chatWelcomeAll(),
  });
}

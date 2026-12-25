import { NextResponse } from "next/server";
import type { CheckoutLang } from "./checkout-copy";

export type LangMessages = { en: string; hi: string; hinglish: string };

export function langMessage(messages: LangMessages, lang: CheckoutLang): string {
  return messages[lang] || messages.en;
}

export function apiLangError(code: string, messages: LangMessages, status: number, lang: CheckoutLang, extra?: Record<string, unknown>) {
  return NextResponse.json(
    { ok: false, error: { code, message: langMessage(messages, lang), messages, ...(extra || {}) } },
    { status },
  );
}

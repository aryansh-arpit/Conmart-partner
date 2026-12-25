import { cookies } from "next/headers";
import type { CheckoutLang } from "./checkout-copy";
import { asCheckoutLang } from "./checkout-validate";

function cookieLang(request: Request): string {
  const match = (request.headers.get("cookie") || "").match(/(?:^|;\s*)cm_lang=([^;]+)/);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : "";
}

function langFromAccept(header: string): CheckoutLang | null {
  for (const part of header.split(",")) {
    const tag = part.trim().split(";")[0]?.trim().toLowerCase() || "";
    if (!tag) continue;
    if (tag === "hinglish" || tag.startsWith("hi-latn")) return "hinglish";
    if (tag === "hi" || tag.startsWith("hi-")) return "hi";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return null;
}

/** X-Conmart-Lang, then cm_lang, then Accept-Language, else English. */
export async function requestLang(request: Request): Promise<CheckoutLang> {
  const header = (request.headers.get("x-conmart-lang") || "").trim().toLowerCase();
  if (header === "en" || header === "hi" || header === "hinglish") return header;
  const fromRequest = cookieLang(request);
  if (fromRequest === "en" || fromRequest === "hi" || fromRequest === "hinglish") return fromRequest;
  try {
    const jar = await cookies();
    const fromCookie = asCheckoutLang(jar.get("cm_lang")?.value);
    if (fromCookie !== "en" || jar.get("cm_lang")?.value) return fromCookie;
  } catch {
    /* cookies() is unavailable outside a Next request */
  }
  return langFromAccept(request.headers.get("accept-language") || "") || "en";
}

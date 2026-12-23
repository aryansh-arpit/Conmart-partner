import { cookies } from "next/headers";
import type { CheckoutLang } from "./checkout-copy";
import { asCheckoutLang } from "./checkout-validate";

function cookieLang(request: Request): string {
  const match = (request.headers.get("cookie") || "").match(/(?:^|;\s*)cm_lang=([^;]+)/);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : "";
}

export async function requestLang(request: Request): Promise<CheckoutLang> {
  const header = (request.headers.get("x-conmart-lang") || "").trim().toLowerCase();
  if (header === "en" || header === "hi" || header === "hinglish") return header;
  const fromRequest = cookieLang(request);
  if (fromRequest === "en" || fromRequest === "hi" || fromRequest === "hinglish") return fromRequest;
  try {
    const jar = await cookies();
    return asCheckoutLang(jar.get("cm_lang")?.value);
  } catch {
    return "en";
  }
}

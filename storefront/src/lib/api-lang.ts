import { cookies } from "next/headers";
import type { CheckoutLang } from "./checkout-copy";
import { asCheckoutLang } from "./checkout-validate";

export async function requestLang(request: Request): Promise<CheckoutLang> {
  const header = (request.headers.get("x-conmart-lang") || "").trim().toLowerCase();
  if (header === "en" || header === "hi" || header === "hinglish") return header;
  try {
    const jar = await cookies();
    return asCheckoutLang(jar.get("cm_lang")?.value);
  } catch {
    return "en";
  }
}

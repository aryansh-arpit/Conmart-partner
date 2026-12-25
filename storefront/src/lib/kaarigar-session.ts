import { currentCustomer, readCheckoutLang } from "./auth";
import { findActivePartnerByPhone, type KaarigarPartner } from "./kaarigar";
import type { KaarigarLang } from "./kaarigar-copy";

export async function kaarigarLang(): Promise<KaarigarLang> {
  const lang = await readCheckoutLang();
  return lang === "hi" || lang === "hinglish" ? lang : "en";
}

export async function currentKaarigar(): Promise<{ customer: NonNullable<Awaited<ReturnType<typeof currentCustomer>>>; partner: KaarigarPartner } | { customer: Awaited<ReturnType<typeof currentCustomer>>; partner: null }> {
  const customer = await currentCustomer();
  if (!customer) return { customer: null, partner: null };
  const partner = findActivePartnerByPhone(customer.phone);
  return { customer, partner };
}

import { cookies } from "next/headers";
import { defaultStaffLang, parseLang, SHOP_LANG_COOKIE, STAFF_LANG_COOKIE, type Lang, type StaffArea } from "./i18n/langs";

export async function readShopLang(): Promise<Lang> {
  const jar = await cookies();
  return parseLang(jar.get(SHOP_LANG_COOKIE)?.value, "en");
}

export async function readStaffLang(area: StaffArea): Promise<Lang> {
  const jar = await cookies();
  return parseLang(jar.get(STAFF_LANG_COOKIE)?.value, defaultStaffLang(area));
}

export function langCookieHeader(name: string, lang: Lang): string {
  return `${name}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

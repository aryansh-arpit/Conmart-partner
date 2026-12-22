import { en, type MessageKey } from "./en";
import { hi } from "./hi";
import { hinglish } from "./hinglish";
import { htmlLang, isLang, parseLang, type Lang } from "./langs";

export type { Lang, MessageKey };
export { LANGS, LANG_LABELS, LANG_SHORT, SHOP_LANG_COOKIE, STAFF_LANG_COOKIE, defaultStaffLang, htmlLang, isLang, parseLang } from "./langs";
export type { StaffArea } from "./langs";

const DICT: Record<Lang, Record<MessageKey, string>> = { en, hi, hinglish };

export function dictionaryKeys(): MessageKey[] {
  return Object.keys(en) as MessageKey[];
}

export function missingKeys(lang: Lang): MessageKey[] {
  return dictionaryKeys().filter((key) => !DICT[lang][key]);
}

export function t(lang: Lang, key: MessageKey | string, vars?: Record<string, string | number>): string {
  const table = DICT[lang] || DICT.en;
  const fallback = DICT.en[key as MessageKey];
  const template = table[key as MessageKey] || fallback || key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
}

export function isMessageKey(key: string): key is MessageKey {
  return key in en;
}

export { en, hi, hinglish };

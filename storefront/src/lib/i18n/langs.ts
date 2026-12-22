export const LANGS = ["en", "hi", "hinglish"] as const;
export type Lang = (typeof LANGS)[number];

export const SHOP_LANG_COOKIE = "cm_lang";
export const STAFF_LANG_COOKIE = "cm_staff_lang";

export type StaffArea = "ops" | "desk" | "rider" | "admin";

export function isLang(value: string | undefined | null): value is Lang {
  return value === "en" || value === "hi" || value === "hinglish";
}

export function parseLang(value: string | undefined | null, fallback: Lang): Lang {
  return isLang(value) ? value : fallback;
}

/** Hinglish is Hindi in Roman script. */
export function htmlLang(lang: Lang): string {
  if (lang === "hi") return "hi";
  if (lang === "hinglish") return "hi-Latn";
  return "en";
}

export function defaultStaffLang(area: StaffArea): Lang {
  return area === "ops" ? "hinglish" : "en";
}

export const LANG_LABELS: Record<Lang, string> = {
  en: "English",
  hi: "हिन्दी",
  hinglish: "Hinglish",
};

export const LANG_SHORT: Record<Lang, string> = {
  en: "EN",
  hi: "हिं",
  hinglish: "Hing",
};

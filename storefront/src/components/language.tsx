"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { htmlLang, LANGS, LANG_SHORT, t as translate, type Lang, type MessageKey } from "@/lib/i18n";
import { SHOP_LANG_COOKIE, STAFF_LANG_COOKIE } from "@/lib/i18n/langs";

type Scope = "shop" | "staff";

type LangContextValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey | string, vars?: Record<string, string | number>) => string;
  scope: Scope;
};

const LangContext = createContext<LangContextValue | null>(null);

function cookieName(scope: Scope) {
  return scope === "staff" ? STAFF_LANG_COOKIE : SHOP_LANG_COOKIE;
}

function writeLangCookie(scope: Scope, lang: Lang) {
  document.cookie = `${cookieName(scope)}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function LanguageProvider({
  lang: initial,
  scope,
  children,
}: {
  lang: Lang;
  scope: Scope;
  children: ReactNode;
}) {
  const router = useRouter();
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => {
    setLangState(initial);
  }, [initial]);
  useEffect(() => {
    document.documentElement.lang = htmlLang(lang);
  }, [lang]);
  const setLang = useCallback(
    (next: Lang) => {
      writeLangCookie(scope, next);
      setLangState(next);
      document.documentElement.lang = htmlLang(next);
      router.refresh();
    },
    [router, scope],
  );
  const value = useMemo<LangContextValue>(
    () => ({
      lang,
      setLang,
      scope,
      t: (key, vars) => translate(lang, key, vars),
    }),
    [lang, scope, setLang],
  );
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangContextValue {
  const ctx = useContext(LangContext);
  if (!ctx) {
    return {
      lang: "en",
      setLang: () => undefined,
      scope: "shop",
      t: (key, vars) => translate("en", key, vars),
    };
  }
  return ctx;
}

export function Tx({ k, vars }: { k: MessageKey; vars?: Record<string, string | number> }) {
  const { t } = useLang();
  return <>{t(k, vars)}</>;
}

export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, t } = useLang();
  return (
    <div
      role="group"
      aria-label={t("lang_switch")}
      data-lang-switch="1"
      className={`inline-flex shrink-0 items-center rounded-full border border-line bg-white p-0.5 ${compact ? "text-[11px]" : "text-xs"}`}
    >
      {LANGS.map((item) => {
        const on = item === lang;
        return (
          <button
            key={item}
            type="button"
            data-lang={item}
            aria-pressed={on}
            onClick={() => setLang(item)}
            className={`min-h-11 min-w-11 rounded-full px-2 font-medium ${on ? "bg-navy text-white" : "text-navy"}`}
          >
            {compact ? LANG_SHORT[item] : t(item === "en" ? "lang_en" : item === "hi" ? "lang_hi" : "lang_hinglish")}
          </button>
        );
      })}
    </div>
  );
}

export function HtmlLang({ lang }: { lang: Lang }) {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `document.documentElement.lang=${JSON.stringify(htmlLang(lang))};`,
      }}
    />
  );
}

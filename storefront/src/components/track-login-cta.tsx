"use client";

import { useLogin } from "@/components/customer-login";
import { t, type UiLang } from "@/lib/i18n";

export function TrackLoginCta({ lang }: { lang: UiLang }) {
  const { openLogin } = useLogin();
  return (
    <button
      type="button"
      data-track-login="1"
      onClick={() => openLogin("/track")}
      className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-navy text-sm font-semibold text-white"
    >
      {t(lang, "track_login_otp")}
    </button>
  );
}

"use client";

import { useState } from "react";
import { kaarigarText, type KaarigarLang } from "@/lib/kaarigar-copy";

export function KaarigarShare({ lang, shareUrl, whatsappUrl }: { lang: KaarigarLang; shareUrl: string; whatsappUrl: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="space-y-2" data-testid="kaarigar-share">
      <p className="break-all rounded-xl bg-white p-3 text-sm">{shareUrl}</p>
      <a href={whatsappUrl} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-[#128C7E] font-semibold text-white">{kaarigarText(lang, "whatsapp")}</a>
      <button type="button" onClick={() => void copy()} className="h-12 w-full rounded-xl border border-line bg-white font-semibold">{copied ? kaarigarText(lang, "copied") : kaarigarText(lang, "copy")}</button>
    </div>
  );
}

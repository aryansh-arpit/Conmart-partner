"use client";

import Link from "next/link";
import { LanguageSwitch, Tx, useLang } from "@/components/language";

export function ShopFooter({ phone, cityName, year }: { phone: string; cityName: string; year: number }) {
  const { t } = useLang();
  return (
    <footer className="cm-foot border-t border-line text-sm text-steel">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-lg font-semibold text-ink">Conmart</p>
          <p><Tx k="footer_line" /></p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/policies/privacy"><Tx k="footer_privacy" /></Link>
          <Link href="/policies/terms"><Tx k="footer_terms" /></Link>
          <Link href="/policies/refunds"><Tx k="footer_refunds" /></Link>
          <Link href="/policies/shipping"><Tx k="footer_delivery" /></Link>
          <Link href="/policies/about"><Tx k="footer_about" /></Link>
          <Link href="/policies/contact"><Tx k="footer_contact" /></Link>
          <Link href="/image-credits"><Tx k="footer_credits" /></Link>
          <a href={`tel:${phone}`}><Tx k="footer_contact" /></a>
          <LanguageSwitch compact />
        </div>
      </div>
      <p className="mt-4 border-t border-line pt-3">{t("footer_copy", { year, city: cityName })}</p>
    </footer>
  );
}

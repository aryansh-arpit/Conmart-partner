"use client";

import Link from "next/link";
import { livePillHref, livePillLabel } from "@/lib/live-order-rank";
import { useLiveOrders } from "@/lib/live-orders-store";
import type { UiLang } from "@/lib/i18n";

export function LiveOrderPill({ lang, loggedIn }: { lang: UiLang; loggedIn: boolean }) {
  const { orders } = useLiveOrders(loggedIn);
  if (!loggedIn || !orders.length) return null;
  const label = livePillLabel(lang, orders.length);
  return (
    <Link
      href={livePillHref(orders)}
      data-live-pill="1"
      className="cm-live-pill absolute left-1/2 z-30 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/70 bg-white/95 px-2.5 text-[11px] font-semibold text-navy shadow-[0_2px_10px_rgba(20,32,28,.12)]"
      style={{ bottom: "calc(100% + 42px)" }}
    >
      <span className="cm-live-dot" aria-hidden />
      <span>{label}</span>
    </Link>
  );
}

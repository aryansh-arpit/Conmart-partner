"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatInr } from "@/lib/money";
import { t, type UiLang } from "@/lib/i18n";

type LiveOrder = {
  id: number;
  number: string;
  statusLabel: string;
  etaText: string;
  itemCount: number;
  totalPaise: number;
  itemsSummary: string;
  trackPath: string;
};

export function LiveOrdersStrip({ lang, loggedIn }: { lang: UiLang; loggedIn: boolean }) {
  const [orders, setOrders] = useState<LiveOrder[]>([]);

  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/v1/me/orders/active", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { ok?: boolean; data?: { orders?: LiveOrder[] } };
        if (!cancelled && body.ok) setOrders(body.data?.orders || []);
      } catch {
        /* keep the last good strip */
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 25000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [loggedIn]);

  if (!loggedIn || !orders.length) return null;

  return (
    <section className="mt-3 space-y-2" data-live-orders="1">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy">{t(lang, "live_orders")}</h2>
          <p className="text-xs text-steel">{t(lang, "live_orders_hint")}</p>
        </div>
        <Link href="/track" className="shrink-0 text-sm font-semibold text-navy">{t(lang, "track_nav")}</Link>
      </div>
      {orders.map((order) => (
        <article key={order.id} className="rounded-2xl border border-line bg-white p-3 shadow-[0_1px_2px_rgba(20,32,28,.04)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-navy">{order.number}</p>
              <p className="mt-0.5 truncate text-sm text-steel">{order.itemsSummary}</p>
            </div>
            <span className="shrink-0 rounded-full bg-[#E7F2F1] px-2.5 py-1 text-xs font-semibold text-navy">{order.statusLabel}</span>
          </div>
          <p className="mt-2 text-sm text-ink">
            {t(lang, "items_count", { count: order.itemCount })} · {formatInr(order.totalPaise)}
            {order.etaText ? ` · ${order.etaText}` : ""}
          </p>
          <Link href={order.trackPath} className="mt-3 inline-flex h-11 items-center justify-center rounded-xl bg-coral px-4 text-sm font-semibold text-white">
            {t(lang, "track_button")}
          </Link>
        </article>
      ))}
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { TrackOrderCard } from "@/components/track-order-card";
import { t, type UiLang } from "@/lib/i18n";
import type { LiveOrderCard } from "@/lib/order-tracking";

export function LoggedInTrackBoard({
  lang,
  initialLive,
  initialDelivered,
  pollSeconds,
}: {
  lang: UiLang;
  initialLive: LiveOrderCard[];
  initialDelivered: LiveOrderCard[];
  pollSeconds: number;
}) {
  const [live, setLive] = useState(initialLive);
  const [delivered, setDelivered] = useState(initialDelivered);

  useEffect(() => {
    setLive(initialLive);
    setDelivered(initialDelivered);
  }, [initialLive, initialDelivered]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/v1/me/orders/active", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as {
          ok?: boolean;
          data?: { orders?: LiveOrderCard[]; recentDelivered?: LiveOrderCard[] };
        };
        if (!cancelled && body.ok) {
          setLive(body.data?.orders || []);
          setDelivered(body.data?.recentDelivered || []);
        }
      } catch {
        /* keep the last good cards */
      }
    }
    const timer = window.setInterval(() => void load(), Math.max(5, pollSeconds || 25) * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollSeconds]);

  return (
    <div className="mx-auto max-w-lg space-y-3 overflow-x-hidden" data-track-home={live.length ? "live" : "empty"}>
      <div>
        <h1 className="text-2xl font-semibold text-navy">{t(lang, "track_nav")}</h1>
        <p className="mt-1 text-sm text-steel">{t(lang, "live_orders_hint")}</p>
        <p className="mt-1 text-xs text-steel">{t(lang, "track_polling")}</p>
      </div>
      {live.length ? (
        live.map((order) => <TrackOrderCard key={order.id} order={order} lang={lang} />)
      ) : (
        <section className="space-y-3" data-track-empty="1">
          <p className="rounded-2xl border border-line bg-white p-4 text-sm font-semibold text-navy">{t(lang, "no_live_orders")}</p>
          {delivered.length ? (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-navy">{t(lang, "recent_delivered")}</h2>
              {delivered.map((order) => <TrackOrderCard key={order.id} order={order} lang={lang} />)}
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}

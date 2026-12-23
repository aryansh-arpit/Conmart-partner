"use client";

import { useState } from "react";
import { t, type UiLang } from "@/lib/i18n";
import type { CustomerTrackDetail } from "@/lib/order-tracking";
import { OrderTrackView } from "@/components/order-track-view";

export function GuestTrackForm({ lang, secondary = false }: { lang: UiLang; secondary?: boolean }) {
  const [number, setNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [detail, setDetail] = useState<CustomerTrackDetail | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/track", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ number, phone }),
      });
      const body = (await response.json()) as { ok?: boolean; data?: CustomerTrackDetail; error?: { message?: string } | string };
      if (response.status === 429) {
        setError(t(lang, "guest_track_rate"));
        return;
      }
      if (!response.ok || !body.ok || !body.data) {
        setError(t(lang, "guest_track_missing"));
        return;
      }
      setDetail(body.data);
    } catch {
      setError(t(lang, "guest_track_missing"));
    } finally {
      setPending(false);
    }
  }

  if (detail) {
    return <OrderTrackView initial={detail} lang={lang} pollUrl="/api/v1/track" pollBody={{ number, phone }} />;
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mx-auto max-w-lg space-y-3" data-guest-track="1">
      {secondary ? (
        <h2 className="text-sm font-semibold text-navy">{t(lang, "guest_track_or")}</h2>
      ) : (
        <h1 className="text-2xl font-semibold text-navy">{t(lang, "guest_track_title")}</h1>
      )}
      <p className="text-sm text-steel">{t(lang, "guest_track_help")}</p>
      <label className="block text-sm font-semibold text-navy">
        {t(lang, "order_number")}
        <input value={number} onChange={(event) => setNumber(event.target.value)} autoComplete="off" className="mt-1 h-12 w-full rounded-xl border border-line bg-white px-3 text-base font-normal" />
      </label>
      <label className="block text-sm font-semibold text-navy">
        {t(lang, "phone")}
        <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="numeric" autoComplete="tel" className="mt-1 h-12 w-full rounded-xl border border-line bg-white px-3 text-base font-normal" />
      </label>
      {error ? <p className="text-sm text-coral-dk">{error}</p> : null}
      <button disabled={pending} className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-coral text-sm font-semibold text-white">
        {t(lang, "guest_track_submit")}
      </button>
    </form>
  );
}

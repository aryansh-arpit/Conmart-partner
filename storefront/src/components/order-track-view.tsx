"use client";

import { useEffect, useState } from "react";
import { formatInr, formatWhen } from "@/lib/money";
import { t, type UiLang } from "@/lib/i18n";
import type { CustomerTrackDetail } from "@/lib/order-tracking";

function CancelOrderButton({ orderId }: { orderId: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={busy}
        className="inline-flex h-11 items-center rounded-xl border border-line px-4 text-sm font-semibold text-navy"
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const token = new URLSearchParams(window.location.search).get("t") || new URLSearchParams(window.location.search).get("token") || "";
            const response = await fetch(`/api/v1/orders/${orderId}/cancel`, {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ token, reason: "Customer cancelled from Track" }),
            });
            const body = (await response.json()) as { ok?: boolean; error?: { message?: string } };
            if (!response.ok || !body.ok) setError(body.error?.message || "Could not cancel.");
            else window.location.reload();
          } catch {
            setError("Could not cancel.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Cancel order
      </button>
      {error ? <p className="mt-1 text-sm text-coral-dk">{error}</p> : null}
    </div>
  );
}

export function OrderTrackView({
  initial,
  lang,
  pollUrl,
  pollBody,
}: {
  initial: CustomerTrackDetail;
  lang: UiLang;
  pollUrl: string;
  pollBody?: Record<string, string>;
}) {
  const [detail, setDetail] = useState(initial);

  useEffect(() => {
    setDetail(initial);
  }, [initial]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(pollUrl, {
          method: pollBody ? "POST" : "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: pollBody ? { "content-type": "application/json" } : undefined,
          body: pollBody ? JSON.stringify(pollBody) : undefined,
        });
        if (!response.ok) return;
        const body = (await response.json()) as { ok?: boolean; data?: CustomerTrackDetail };
        if (!cancelled && body.ok && body.data) setDetail(body.data);
      } catch {
        /* keep the last timeline */
      }
    }
    const timer = window.setInterval(() => void load(), (detail.pollSeconds || 25) * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollUrl, pollBody, detail.pollSeconds]);

  return (
    <div className="mx-auto max-w-lg space-y-4 overflow-x-hidden pb-[calc(8.5rem+env(safe-area-inset-bottom,0px)+16px)] md:pb-8" data-order-track="1">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-steel">{t(lang, "order_id")}</p>
        <h1 className="text-2xl font-semibold text-navy">{detail.number}</h1>
        <p className="mt-1 text-sm text-steel">{detail.statusLabel}{detail.etaText ? ` · ${detail.etaText}` : ""}</p>
        <p className="mt-1 text-xs text-steel">{t(lang, "track_polling")}</p>
        {detail.onHold ? <p className="mt-2 text-sm font-semibold text-coral-dk">Warehouse is checking a short item. Our team will contact you. We do not send partial orders.</p> : null}
        {detail.canCancel ? <CancelOrderButton orderId={detail.id} /> : null}
      </div>

      <ol className="space-y-0" data-order-timeline="1">
        {detail.steps.map((step, index) => (
          <li key={step.key} className="flex gap-3">
            <div className="flex w-6 flex-col items-center">
              <span className={`mt-1 h-3.5 w-3.5 rounded-full ${step.current ? "bg-coral" : step.done ? "bg-navy" : "bg-line"}`} />
              {index < detail.steps.length - 1 ? <span className={`w-0.5 flex-1 ${step.done ? "bg-navy" : "bg-line"}`} /> : null}
            </div>
            <div className={`mb-3 min-w-0 flex-1 rounded-2xl border p-3 ${step.key === "cancelled" ? "border-coral bg-[#FDF0EC]" : "border-line bg-white"}`}>
              <p className={`font-semibold ${step.current ? "text-coral-dk" : "text-navy"}`}>{step.label}</p>
              {step.at ? <p className="text-xs text-steel">{formatWhen(step.at)}</p> : null}
            </div>
          </li>
        ))}
      </ol>

      {detail.rider?.name ? (
        <section className="rounded-2xl border border-line bg-white p-3" data-rider-card="1">
          <p className="text-sm font-semibold text-navy">{t(lang, "rider_label")} {detail.rider.name}</p>
          {detail.rider.call && detail.rider.phone ? (
            <a href={`tel:${detail.rider.phone}`} className="mt-2 inline-flex h-11 items-center rounded-xl bg-navy px-4 text-sm font-semibold text-white">
              {t(lang, "call_rider")}
            </a>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-1 rounded-2xl border border-line bg-white p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-steel">{t(lang, "delivering_to")}</p>
        <p className="break-words text-sm text-ink">{detail.address}</p>
      </section>

      <ul className="space-y-2 rounded-2xl border border-line bg-white p-3">
        {detail.items.map((item) => (
          <li key={`${item.name}-${item.qty}`} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 break-words">{item.name} × {item.qty}</span>
            <span className="shrink-0 font-semibold">{formatInr(item.price * item.qty)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 border-t border-line pt-2 text-sm">
          <span>{t(lang, "payment")}</span>
          <span className="font-semibold">{detail.paymentLabel}</span>
        </li>
        <li className="border-t border-line pt-2">
          <div className="flex justify-between gap-3 text-sm" data-testid="track-delivery-fee">
            <span>{t(lang, "delivery_fee")}</span>
            {detail.deliveryFeeWaivedPaise > 0 ? (
              <span className="font-semibold">
                <s className="mr-2 text-steel">{formatInr(detail.deliveryFeeOriginalPaise)}</s>
                {formatInr(0)}
              </span>
            ) : (
              <span className="font-semibold">{formatInr(detail.deliveryFeeOriginalPaise || detail.deliveryPaise)}</span>
            )}
          </div>
          {detail.deliveryFeeWaivedPaise > 0 && detail.deliveryFeeWaiverReason === "late" ? (
            <p className="mt-1 text-sm font-medium text-ok">{t(lang, "delivery_fee_waived_late")}</p>
          ) : null}
        </li>
        <li className="flex justify-between gap-3 text-sm">
          <span>{t(lang, "bill_total")}</span>
          <span className="font-semibold">{formatInr(detail.totalPaise)}</span>
        </li>
      </ul>
    </div>
  );
}

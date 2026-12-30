"use client";

import { useState } from "react";
import type { UiLang } from "@/lib/i18n";

type Preview = {
  late: boolean;
  canCancel: boolean;
  canOpenCancelSheet: boolean;
  dispatchedOnTime: boolean;
  reasons: { code: string; label: string }[];
  walletCreditPaise: number;
  confirmNote: string;
  apology: string;
  exchangeFeePaise: number;
  addressChangeFeePaise: number;
};

function copy(lang: UiLang, en: string, hi: string, hinglish: string) {
  if (lang === "hi") return hi;
  if (lang === "hinglish") return hinglish;
  return en;
}

export function OrderCancelSheet({ orderId, lang, late }: { orderId: number; lang: UiLang; late: boolean }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"reason" | "late_choice" | "comment" | "confirm" | "address" | "guidance">("reason");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reasonCode, setReasonCode] = useState("");
  const [reasonText, setReasonText] = useState("");
  const [comment, setComment] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [pincode, setPincode] = useState("");
  const [guidance, setGuidance] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadPreview() {
    const token = new URLSearchParams(window.location.search).get("t") || new URLSearchParams(window.location.search).get("token") || "";
    const response = await fetch(`/api/v1/orders/${orderId}/cancel-preview${token ? `?token=${encodeURIComponent(token)}` : ""}`, { credentials: "same-origin", cache: "no-store" });
    const body = (await response.json()) as { ok?: boolean; data?: Preview };
    if (body.ok && body.data) setPreview(body.data);
  }

  async function submit(extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    try {
      const token = new URLSearchParams(window.location.search).get("t") || new URLSearchParams(window.location.search).get("token") || "";
      const response = await fetch(`/api/v1/orders/${orderId}/cancel`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-conmart-lang": lang },
        body: JSON.stringify({ token, reasonCode, reasonText, comment, ...extra }),
      });
      const body = (await response.json()) as { ok?: boolean; data?: { cancelled?: boolean; outcome?: string; guidance?: { en?: string; hi?: string; hinglish?: string } | string }; error?: { message?: string; messages?: { en?: string; hi?: string; hinglish?: string } } };
      if (!response.ok || !body.ok) {
        setError(body.error?.messages?.[lang] || body.error?.message || "Could not cancel.");
        return;
      }
      if (body.data?.cancelled) {
        window.location.reload();
        return;
      }
      const guide = body.data?.guidance;
      const text = typeof guide === "string" ? guide : guide?.[lang] || guide?.hinglish || "";
      if (body.data?.outcome === "exchange_preview") {
        setGuidance(text);
        setStep("confirm");
        return;
      }
      if (body.data?.outcome === "address_preview") {
        setGuidance(text);
        setStep("address");
        return;
      }
      setGuidance(text);
      setStep("guidance");
    } catch {
      setError("Could not cancel.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-col gap-2">
        {late ? (
          <>
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-coral px-4 text-sm font-semibold text-white"
              onClick={async () => {
                await loadPreview();
                setOpen(true);
                setStep("reason");
              }}
            >
              {copy(lang, "Cancel — full refund", "रद्द करें — पूरा पैसा वापस", "Cancel karein — poora paisa refund")}
            </button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-navy"
              onClick={async () => {
                const token = new URLSearchParams(window.location.search).get("t") || new URLSearchParams(window.location.search).get("token") || "";
                await fetch(`/api/v1/orders/${orderId}/late-keep`, {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ token }),
                });
                window.location.reload();
              }}
            >
              {copy(lang, "Keep order — waive delivery charge", "ऑर्डर रखें — डिलीवरी चार्ज माफ़", "Order rakhein — delivery charge maaf")}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="inline-flex h-11 items-center rounded-xl border border-line px-4 text-sm font-semibold text-navy"
            onClick={async () => {
              await loadPreview();
              setOpen(true);
              setStep("reason");
            }}
          >
            {copy(lang, "Cancel order", "ऑर्डर रद्द करें", "Order cancel karo")}
          </button>
        )}
      </div>
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:items-center sm:justify-center sm:pb-3" data-testid="cancel-reason-sheet">
          <div className="max-h-[min(90dvh,calc(100dvh-7rem))] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4">
            {step === "reason" ? (
              <>
                <p className="font-semibold text-navy">{preview?.late && preview.apology ? preview.apology : copy(lang, "Why would you like to cancel?", "आप रद्द क्यों करना चाहेंगे?", "Cancel kyun karna chahoge?")}</p>
                {preview?.late && preview.apology ? <p className="mt-2 text-sm text-navy">{copy(lang, "Why would you like to cancel?", "आप रद्द क्यों करना चाहेंगे?", "Cancel kyun karna chahoge?")}</p> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {(preview?.reasons || []).map((reason) => (
                    <button
                      key={reason.code}
                      type="button"
                      className={`rounded-full border px-3 py-2 text-sm ${reasonCode === reason.code ? "border-navy bg-navy text-white" : "border-line"}`}
                      onClick={() => setReasonCode(reason.code)}
                    >
                      {reason.label}
                    </button>
                  ))}
                </div>
                {reasonCode === "other" ? (
                  <input value={reasonText} onChange={(event) => setReasonText(event.target.value)} className="mt-3 h-11 w-full rounded-xl border border-line px-3" placeholder={copy(lang, "Write the reason", "कारण लिखें", "Reason likho")} />
                ) : null}
                <button
                  type="button"
                  disabled={!reasonCode || (reasonCode === "other" && !reasonText.trim())}
                  className="mt-3 h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white disabled:opacity-50"
                  onClick={() => setStep(reasonCode === "late" && (preview?.late || late) ? "late_choice" : "comment")}
                >
                  {copy(lang, "Next", "आगे", "Aage")}
                </button>
              </>
            ) : null}
            {step === "late_choice" ? (
              <div data-testid="late-choice">
                <p className="font-semibold text-navy">{preview?.apology || copy(lang, "Sorry for the delay.", "देरी के लिए माफ़ कीजिए।", "Delay ke liye sorry.")}</p>
                <p className="mt-2 text-sm text-navy">{copy(lang, "You can keep the order and we will waive the delivery charge, or cancel for a full refund.", "आप ऑर्डर रख सकते हैं और हम डिलीवरी चार्ज माफ़ कर देंगे, या पूरा पैसा वापस लेकर रद्द कर सकते हैं।", "Order rakh sakte ho aur hum delivery charge maaf kar denge, ya poora refund lekar cancel kar sakte ho.")}</p>
                <button
                  type="button"
                  className="mt-3 h-11 w-full rounded-xl border border-line text-sm font-semibold text-navy"
                  onClick={async () => {
                    const token = new URLSearchParams(window.location.search).get("t") || new URLSearchParams(window.location.search).get("token") || "";
                    await fetch(`/api/v1/orders/${orderId}/late-keep`, {
                      method: "POST",
                      credentials: "same-origin",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ token }),
                    });
                    window.location.reload();
                  }}
                >
                  {copy(lang, "Keep order — waive delivery charge", "ऑर्डर रखें — डिलीवरी चार्ज माफ़", "Order rakhein — delivery charge maaf")}
                </button>
                <button type="button" className="mt-2 h-11 w-full rounded-xl bg-coral text-sm font-semibold text-white" onClick={() => setStep("comment")}>
                  {copy(lang, "Cancel — full refund", "रद्द करें — पूरा पैसा वापस", "Cancel karein — poora paisa refund")}
                </button>
              </div>
            ) : null}
            {step === "comment" ? (
              <>
                <p className="font-semibold text-navy">{copy(lang, "Want to add a quick note? (Optional)", "एक छोटी सी बात लिखना चाहेंगे? (वैकल्पिक)", "Koi chhoti si baat likhna chahoge? (Optional)")}</p>
                <textarea value={comment} onChange={(event) => setComment(event.target.value)} className="mt-3 min-h-20 w-full rounded-xl border border-line px-3 py-2" />
                <button
                  type="button"
                  className="mt-3 h-11 w-full rounded-xl border border-line text-sm font-semibold text-navy"
                  data-testid="cancel-skip-comment"
                  onClick={() => {
                    setComment("");
                    if (preview?.dispatchedOnTime) void submit();
                    else setStep("confirm");
                  }}
                >
                  {copy(lang, "Skip", "स्किप करें", "Skip karein")}
                </button>
                <button
                  type="button"
                  className="mt-3 h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white"
                  onClick={() => {
                    if (preview?.dispatchedOnTime) void submit();
                    else setStep("confirm");
                  }}
                >
                  {copy(lang, "Next", "आगे", "Aage")}
                </button>
              </>
            ) : null}
            {step === "confirm" ? (
              <div data-testid="cancel-confirm">
                <p className="font-semibold text-navy">{copy(lang, "Confirm", "पुष्टि करें", "Confirm karo")}</p>
                <p className="mt-2 text-sm">{guidance || preview?.confirmNote}</p>
                {reasonCode === "wrong_material" || reasonCode === "wrong_item" ? <p className="mt-2 text-sm font-semibold">Rider fee ₹{Math.round((preview?.exchangeFeePaise || 4900) / 100)}</p> : null}
                <button
                  type="button"
                  disabled={busy}
                  className="mt-3 h-11 w-full rounded-xl bg-coral text-sm font-semibold text-white"
                  onClick={() => void submit(reasonCode === "wrong_material" || reasonCode === "wrong_item" ? { confirmExchange: true } : {})}
                >
                  {copy(lang, "Confirm", "पुष्टि करें", "Confirm")}
                </button>
              </div>
            ) : null}
            {step === "address" ? (
              <div data-testid="address-change-confirm">
                <p className="text-sm">{guidance}</p>
                <p className="mt-2 text-sm font-semibold">Rider fee ₹{Math.round((preview?.addressChangeFeePaise || 4900) / 100)}</p>
                <input value={addressLine} onChange={(event) => setAddressLine(event.target.value)} className="mt-3 h-11 w-full rounded-xl border border-line px-3" placeholder={copy(lang, "Corrected address", "सही पता", "Sahi address")} />
                <input value={pincode} onChange={(event) => setPincode(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-line px-3" placeholder="Pincode" />
                <button type="button" disabled={busy} className="mt-3 h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white" onClick={() => void submit({ confirmAddress: true, addressLine, pincode })}>
                  {copy(lang, "Confirm address change", "पता बदलना पक्का करें", "Address change confirm karo")}
                </button>
              </div>
            ) : null}
            {step === "guidance" ? (
              <div data-testid="cancel-guidance">
                <p className="text-sm">{guidance}</p>
                <a href={`/orders/${orderId}/track`} className="mt-3 inline-flex h-11 items-center font-semibold text-navy">
                  Need help
                </a>
              </div>
            ) : null}
            {error ? <p className="mt-2 text-sm text-coral-dk">{error}</p> : null}
            <button type="button" className="mt-3 h-11 w-full rounded-xl border border-line text-sm font-semibold" onClick={() => setOpen(false)}>
              {copy(lang, "Close", "बंद करें", "Band karo")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

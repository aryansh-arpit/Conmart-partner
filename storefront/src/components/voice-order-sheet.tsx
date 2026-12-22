"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ShadePicker, type SelectedShade } from "@/components/shade-picker";
import { addToCart } from "@/lib/actions/store";
import { inrFromPaise, trackAddToCart } from "@/lib/analytics";
import { CART_COUNT_EVENT } from "@/lib/cart-clear";
import { formatInr } from "@/lib/money";
import type { ShadeCard } from "@/lib/paint-shades";
import type { VoiceOrderItem, VoiceOrderMatch, VoiceOrderResult, VoiceOrderStatus } from "@/lib/voice-order";
import { useLang } from "@/components/language";
import { translateFlash } from "@/lib/i18n/flash";
import type { MessageKey } from "@/lib/i18n";

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

type ReviewItem = VoiceOrderItem & {
  selected: VoiceOrderMatch | null;
  shade: SelectedShade | null;
  shades: ShadeCard[];
  shadeCatalog: string;
  removed?: boolean;
};

const EXAMPLES = [
  "50 bori cement aur 2 commode",
  "2 bucket tractor emulsion white",
  "10 kabja aur 2 toti",
];

function speechCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return host.SpeechRecognition || host.webkitSpeechRecognition || null;
}

function statusKey(status: VoiceOrderStatus): MessageKey {
  if (status === "matched") return "list_matched";
  if (status === "needs_shade") return "list_pick_shade";
  if (status === "out_of_stock") return "out_of_stock_badge";
  return "list_not_found";
}

function statusClass(status: VoiceOrderStatus): string {
  if (status === "matched") return "bg-[#E7F2F1] text-navy";
  if (status === "needs_shade") return "bg-[#FDF0EC] text-coral-dk";
  if (status === "out_of_stock") return "bg-[#F3F3F1] text-steel";
  return "bg-[#F8E8E4] text-bad";
}

function itemReady(item: ReviewItem): boolean {
  if (!item.selected || item.status === "not_found" || item.status === "out_of_stock") return false;
  if (item.selected.stock <= 0) return false;
  if (item.selected.shadeRequired && !item.shade) return false;
  return true;
}

function MicGlyph({ className = "" }: { className?: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden className={`fill-none stroke-current stroke-[1.8] ${className}`}>
      <rect x="9" y="3.5" width="6" height="11" rx="3" />
      <path d="M6.5 11.5a5.5 5.5 0 0 0 11 0" strokeLinecap="round" />
      <path d="M12 17v3.5M9 20.5h6" strokeLinecap="round" />
    </svg>
  );
}

export function VoiceOrderTrigger({
  compact,
  fab,
  onClick,
}: {
  compact?: boolean;
  fab?: boolean;
  onClick: () => void;
}) {
  const { t } = useLang();
  if (fab) {
    return (
      <button
        type="button"
        data-testid="voice-order-trigger"
        aria-label={t("voice_title")}
        title={t("voice_title")}
        onClick={onClick}
        className="cm-voice-fab grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#0f6b68] to-[#0a5250] text-white shadow-[0_10px_22px_rgba(15,107,104,.42)] touch-manipulation"
      >
        <MicGlyph className="h-8 w-8 stroke-[2.1]" />
      </button>
    );
  }
  if (compact) {
    return (
      <button
        type="button"
        data-testid="voice-order-trigger"
        aria-label={t("voice_title")}
        title={t("voice_title")}
        onClick={onClick}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-[#FDF0EC] text-coral-dk touch-manipulation"
      >
        <MicGlyph />
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid="voice-order-trigger"
      aria-label={t("voice_title")}
      onClick={onClick}
      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] border border-coral/30 bg-[#FDF0EC] px-3 text-sm font-semibold text-coral-dk touch-manipulation"
    >
      <MicGlyph />
      <span>{t("voice_title")}</span>
    </button>
  );
}

export function VoiceOrderSheet({
  citySlug,
  open,
  onClose,
}: {
  citySlug: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t, lang: uiLang } = useLang();
  const router = useRouter();
  const [lang, setLang] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [speechOk, setSpeechOk] = useState(true);
  const [pending, setPending] = useState(false);
  const [punching, setPunching] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<VoiceOrderResult | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const recRef = useRef<SpeechRec | null>(null);

  useEffect(() => {
    setSpeechOk(Boolean(speechCtor()));
  }, []);

  useEffect(() => {
    if (!open) {
      recRef.current?.stop();
      setListening(false);
      setInterim("");
    }
  }, [open]);

  const visible = items.filter((item) => !item.removed);
  const ready = visible.filter(itemReady);
  const estimate = ready.reduce((sum, item) => sum + (item.selected?.pricePaise || 0) * item.quantity, 0);
  const singlePunch =
    visible.length === 1 &&
    visible[0].status === "matched" &&
    visible[0].selected &&
    !visible[0].selected.shadeRequired &&
    itemReady(visible[0]);

  async function parseOrder(spoken: string) {
    const note = spoken.trim();
    if (!note) {
      setError(t("voice_need_text"));
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/voice-order/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: note, city: citySlug }),
      });
      const payload = (await response.json()) as { ok: boolean; data?: VoiceOrderResult; error?: { message?: string } };
      if (!payload.ok || !payload.data) {
        setError(payload.error?.message ? translateFlash(uiLang, payload.error.message) : t("voice_match_fail"));
        return;
      }
      setResult(payload.data);
      setItems(
        payload.data.items.map((item) => ({
          ...item,
          selected: item.bestMatch,
          shade: null,
          shades: [],
          shadeCatalog: "",
        })),
      );
    } catch {
      setError(t("voice_match_retry"));
    } finally {
      setPending(false);
    }
  }

  function stopListening(andParse: boolean) {
    recRef.current?.stop();
    setListening(false);
    const spoken = `${text} ${interim}`.trim();
    setInterim("");
    if (spoken) setText(spoken);
    if (andParse && spoken) void parseOrder(spoken);
  }

  function startListening() {
    const Ctor = speechCtor();
    if (!Ctor) {
      setSpeechOk(false);
      return;
    }
    if (listening) {
      stopListening(true);
      return;
    }
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (event) => {
      let finalText = "";
      let live = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const piece = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) finalText += `${piece} `;
        else live += piece;
      }
      if (finalText.trim()) setText((current) => `${current} ${finalText}`.trim());
      setInterim(live);
    };
    rec.onerror = () => {
      setListening(false);
      setSpeechOk(false);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    setError("");
    rec.start();
  }

  async function loadShades(index: number) {
    const item = items[index];
    if (!item?.selected) return;
    const response = await fetch(`/api/v1/products/${encodeURIComponent(item.selected.slug)}?city=${encodeURIComponent(citySlug)}`);
    const payload = (await response.json()) as {
      ok: boolean;
      data?: { product?: { shadePicker?: string; shades?: ShadeCard[] } };
    };
    const product = payload.data?.product;
    setItems((rows) =>
      rows.map((row, rowIndex) =>
        rowIndex === index
          ? { ...row, shades: product?.shades || [], shadeCatalog: product?.shadePicker || "" }
          : row,
      ),
    );
  }

  function swapMatch(index: number, match: VoiceOrderMatch) {
    setItems((rows) =>
      rows.map((row, rowIndex) => {
        if (rowIndex !== index) return row;
        const status: VoiceOrderStatus = match.stock <= 0 ? "out_of_stock" : match.shadeRequired ? "needs_shade" : "matched";
        const alternatives = [row.selected, ...row.alternatives].filter((entry): entry is VoiceOrderMatch => Boolean(entry && entry.productId !== match.productId)).slice(0, 3);
        return { ...row, selected: match, status, alternatives, shade: null, shades: [], shadeCatalog: "" };
      }),
    );
  }

  async function punch(goCart: boolean) {
    if (!ready.length) {
      setError(t("list_need_ready"));
      return;
    }
    setPunching(true);
    setError("");
    try {
      let added = 0;
      for (const item of ready) {
        if (!item.selected) continue;
        const resultAdd = await addToCart(item.selected.variantId, item.quantity, item.shade || undefined);
        if (!resultAdd.ok) {
          setError(resultAdd.error ? translateFlash(uiLang, resultAdd.error) : t("list_add_fail"));
          break;
        }
        trackAddToCart({
          id: String(item.selected.productId),
          name: item.selected.name,
          quantity: item.quantity,
          value: inrFromPaise(item.selected.pricePaise * item.quantity),
        });
        added += item.quantity;
      }
      if (!added) return;
      const cart = await fetch(`/api/v1/cart?city=${encodeURIComponent(citySlug)}`);
      const cartBody = (await cart.json()) as { ok: boolean; data?: { lines?: { qty: number }[] } };
      const count = (cartBody.data?.lines || []).reduce((sum, line) => sum + (line.qty || 0), 0);
      window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: count }));
      onClose();
      if (goCart) router.push("/cart");
      else router.refresh();
    } catch {
      setError(t("list_cart_fail"));
    } finally {
      setPunching(false);
    }
  }

  const listenCopy = lang === "hi-IN" ? t("voice_listen_hi") : `${t("voice_listening")} ${t("voice_prompt")}`;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 md:items-center" data-testid="voice-order-sheet">
      <button type="button" aria-label={t("voice_close")} className="absolute inset-0" onClick={onClose} />
      <section className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[22px] bg-paper shadow-2xl md:rounded-[22px]">
        <header className="flex items-center gap-3 bg-gradient-to-r from-navy to-navy-2 px-4 py-3 text-white">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white/15">
            <MicGlyph />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold">{t("voice_title")}</p>
            <p className="truncate text-xs text-white/80">{t("voice_sub")}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center text-xl" aria-label={t("nav_close")}>
            ×
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-auto px-4 py-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLang("hi-IN")}
              className={`h-9 rounded-full px-3 text-xs font-semibold ${lang === "hi-IN" ? "bg-navy text-white" : "border border-line bg-white"}`}
            >
              {t("voice_hinglish")}
            </button>
            <button
              type="button"
              onClick={() => setLang("en-IN")}
              className={`h-9 rounded-full px-3 text-xs font-semibold ${lang === "en-IN" ? "bg-navy text-white" : "border border-line bg-white"}`}
            >
              {t("voice_english")}
            </button>
          </div>

          <div className="flex flex-col items-center gap-2 py-1">
            <button
              type="button"
              data-testid="voice-order-mic"
              onClick={startListening}
              className={`relative grid h-20 w-20 place-items-center rounded-full text-white shadow-[0_8px_20px_rgba(228,91,60,.32)] ${listening ? "bg-navy" : "bg-coral-dk"}`}
            >
              {listening ? <span className="cm-voice-pulse" aria-hidden /> : null}
              <MicGlyph className="h-8 w-8" />
            </button>
            <p className="text-center text-sm font-semibold text-navy">
              {listening ? listenCopy : speechOk ? t("voice_tap_speak") : t("voice_mic_off")}
            </p>
            {interim ? <p className="text-center text-sm text-steel">{interim}</p> : null}
          </div>

          {!speechOk ? (
            <p className="rounded-xl border border-line bg-white px-3 py-2 text-sm text-steel">
              {t("voice_browser")}
            </p>
          ) : null}

          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-steel">{t("voice_note")}</span>
            <textarea
              data-testid="voice-order-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="50 bori cement aur 2 commode"
              className="w-full rounded-xl border border-line bg-white px-3 py-2 text-base outline-none focus:border-coral"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                data-testid="voice-order-example"
                onClick={() => {
                  setText(example);
                  void parseOrder(example);
                }}
                className="rounded-full border border-line bg-white px-3 py-1.5 text-left text-xs font-semibold text-navy"
              >
                {example}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="voice-order-match"
            disabled={pending}
            onClick={() => void parseOrder(text)}
            className="h-11 w-full rounded-[12px] bg-navy text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? t("list_matching") : t("voice_match")}
          </button>

          {error ? <p className="text-sm font-semibold text-coral-dk">{error}</p> : null}

          {result ? (
            <div className="space-y-3" data-testid="voice-order-results">
              {visible.map((item) => {
                const index = items.indexOf(item);
                const match = item.selected;
                return (
                  <article
                    key={`${item.rawPhrase}-${index}`}
                    data-testid="voice-order-item"
                    className={`rounded-2xl border border-line bg-white p-3 ${item.status === "out_of_stock" ? "opacity-60" : ""}`}
                  >
                    <div className="flex gap-3">
                      {match?.imageUrl ? (
                        // Absolute API image URLs are not always in next/image remotePatterns.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={match.imageUrl} alt={match.name || t("product_fallback")} width={56} height={56} className="h-14 w-14 rounded-lg object-contain" />
                      ) : (
                        <span className="grid h-14 w-14 place-items-center rounded-lg bg-paper text-sm font-medium text-navy">C</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold leading-tight">{match?.name || item.cleanedQuery}</p>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass(item.status)}`}>
                            {t(statusKey(item.status))}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-steel">{item.rawPhrase}</p>
                        {match ? (
                          <p className="mt-1 text-sm font-semibold">
                            {formatInr(match.pricePaise)} × {item.quantity}
                            {item.unitHint ? ` ${item.unitHint}` : ""}
                          </p>
                        ) : (
                          <p className="mt-1 text-sm text-steel">{t("voice_no_match")}</p>
                        )}
                      </div>
                    </div>

                    {match && item.status !== "not_found" ? (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center overflow-hidden rounded-[9px] bg-coral-dk text-white">
                          <button
                            type="button"
                            className="grid h-10 w-9 place-items-center text-lg"
                            aria-label={t("qty_dec")}
                            onClick={() =>
                              setItems((rows) =>
                                rows.map((row, rowIndex) => (rowIndex === index ? { ...row, quantity: Math.max(1, row.quantity - 1) } : row)),
                              )
                            }
                          >
                            −
                          </button>
                          <span className="min-w-8 text-center text-sm font-semibold">{item.quantity}</span>
                          <button
                            type="button"
                            className="grid h-10 w-9 place-items-center text-lg"
                            aria-label={t("qty_inc")}
                            onClick={() =>
                              setItems((rows) =>
                                rows.map((row, rowIndex) => (rowIndex === index ? { ...row, quantity: Math.min(999, row.quantity + 1) } : row)),
                              )
                            }
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="text-xs font-medium text-steel"
                          onClick={() => setItems((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, removed: true } : row)))}
                        >
                          {t("remove")}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="mt-2 text-xs font-medium text-steel"
                        onClick={() => setItems((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, removed: true } : row)))}
                      >
                        {t("remove")}
                      </button>
                    )}

                    {item.alternatives.length ? (
                      <label className="mt-3 block text-xs font-medium text-steel">
                        {t("list_swap")}
                        <select
                          data-testid="voice-order-swap"
                          className="mt-1 h-10 w-full rounded-[10px] border border-line bg-white px-2 text-sm text-ink"
                          value={match?.productId || ""}
                          onChange={(event) => {
                            const next = [match, ...item.alternatives].find((entry) => entry && String(entry.productId) === event.target.value);
                            if (next) swapMatch(index, next);
                          }}
                        >
                          {match ? <option value={match.productId}>{match.name}</option> : null}
                          {item.alternatives.map((alt) => (
                            <option key={alt.productId} value={alt.productId}>
                              {alt.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    {match && (match.shadeRequired || match.shadePicker) ? (
                      <div className="mt-2">
                        {item.shades.length ? (
                          <ShadePicker
                            catalog={item.shadeCatalog}
                            shades={item.shades}
                            selected={item.shade}
                            required={match.shadeRequired}
                            onSelect={(shade) =>
                              setItems((rows) =>
                                rows.map((row, rowIndex) =>
                                  rowIndex === index ? { ...row, shade, status: match.stock <= 0 ? "out_of_stock" : "matched" } : row,
                                ),
                              )
                            }
                            onClear={() =>
                              setItems((rows) =>
                                rows.map((row, rowIndex) =>
                                  rowIndex === index
                                    ? { ...row, shade: null, status: match.shadeRequired ? "needs_shade" : "matched" }
                                    : row,
                                ),
                              )
                            }
                          />
                        ) : (
                          <button
                            type="button"
                            className="mt-1 text-sm font-semibold text-coral-dk"
                            onClick={() => void loadShades(index)}
                          >
                            {match.shadeRequired ? t("list_pick_shade_btn") : t("list_optional_shade")}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : null}
        </div>

        {visible.length ? (
          <footer className="border-t border-line bg-white px-4 py-3">
            {singlePunch ? (
              <button
                type="button"
                data-testid="voice-order-punch-one"
                disabled={punching}
                onClick={() => void punch(true)}
                className="mb-2 h-12 w-full rounded-[12px] bg-navy text-sm font-semibold text-white disabled:opacity-60"
              >
                {t("voice_punch")}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="voice-order-add-all"
              disabled={punching || !ready.length}
              onClick={() => void punch(true)}
              className="h-12 w-full rounded-[12px] bg-coral-dk text-sm font-semibold text-white disabled:opacity-60"
            >
              {punching ? t("list_adding") : `${t("list_add_all")} · ${ready.length} · ${formatInr(estimate)}`}
            </button>
          </footer>
        ) : null}
      </section>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ShadePicker, type SelectedShade } from "@/components/shade-picker";
import { addToCart } from "@/lib/actions/store";
import { inrFromPaise, trackAddToCart } from "@/lib/analytics";
import { CART_COUNT_EVENT } from "@/lib/cart-clear";
import { formatInr } from "@/lib/money";
import type { ShadeCard } from "@/lib/paint-shades";
import type { VoiceOrderItem, VoiceOrderMatch, VoiceOrderStatus } from "@/lib/voice-order";
import { useLang } from "@/components/language";
import { translateFlash } from "@/lib/i18n/flash";
import type { MessageKey } from "@/lib/i18n";

type ReviewItem = VoiceOrderItem & {
  selected: VoiceOrderMatch | null;
  shade: SelectedShade | null;
  shades: ShadeCard[];
  shadeCatalog: string;
  removed?: boolean;
};

type ScanPayload = {
  city: string;
  ocrStatus: "ok" | "missing_key" | "quota_exceeded" | "error";
  ocrModel: string | null;
  ocrError: string | null;
  extractedText: string;
  items: VoiceOrderItem[];
  summary: { totalItems: number; matchedCount: number; needsShadeCount: number; outOfStockCount: number; notFoundCount: number };
};

const EXAMPLES = [
  "char toti, paanch nal, teen bib cock, char elbow, do CPVC",
  "चार टोटी, पांच नल, तीन बिब कॉक, चार एल्बो, दो सीपीवीसी",
];

const COMPRESS_OVER_BYTES = 1.8 * 1024 * 1024;
const MAX_EDGE = 1600;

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

function fallbackNameOk(query: string, name: string): boolean {
  const q = query.toLowerCase();
  const n = name.toLowerCase();
  if (/\b(combo|set of|pieces)\b/.test(n)) return false;
  if (/\b(toti|nal|tap|bib cock|cock)\b/.test(q) && !/\b(hand shower|health faucet|jet spray)\b/.test(q)) {
    if (/hand shower|health faucet|jet spray|bracket/.test(n)) return false;
    return /bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap|wall mixer|faucet|\btap\b|\bcock\b/.test(n);
  }
  if (/\belbow\b/.test(q)) return /elbow|bend/.test(n);
  if (/\bcpvc\b/.test(q) && !/\belbow\b/.test(q)) return /cpvc/.test(n) && !/elbow|bend/.test(n);
  const tokens = q.split(" ").filter((token) => token.length >= 3);
  return tokens.length === 0 || tokens.some((token) => n.includes(token));
}

function CameraGlyph({ className = "" }: { className?: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden className={`fill-none stroke-current stroke-[1.8] ${className}`}>
      <path d="M4.5 8.5h2.2l1.2-2h8.2l1.2 2H19.5A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-8A1.5 1.5 0 0 1 4.5 8.5Z" strokeLinejoin="round" />
      <circle cx="12" cy="14" r="3.1" />
    </svg>
  );
}

async function compressImage(file: File): Promise<{ blob: Blob; mimeType: string }> {
  if (file.size <= COMPRESS_OVER_BYTES) return { blob: file, mimeType: file.type || "image/jpeg" };
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return { blob: file, mimeType: file.type || "image/jpeg" };
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return { blob: file, mimeType: file.type || "image/jpeg" };
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let quality = 0.82;
  let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  while (blob && blob.size > COMPRESS_OVER_BYTES && quality > 0.5) {
    quality -= 0.1;
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  }
  if (!blob) return { blob: file, mimeType: file.type || "image/jpeg" };
  return { blob, mimeType: "image/jpeg" };
}

export function ListOrderTrigger({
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
        data-testid="list-order-trigger"
        aria-label={t("nav_parcha")}
        title={t("nav_parcha")}
        onClick={onClick}
        className="cm-parcha-fab grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#0f6b68] to-[#0a5250] text-white shadow-[0_10px_22px_rgba(15,107,104,.42)] touch-manipulation"
      >
        <CameraGlyph className="h-8 w-8 stroke-[2.1]" />
      </button>
    );
  }
  if (compact) {
    return (
      <button
        type="button"
        data-testid="list-order-trigger"
        aria-label={t("nav_parcha")}
        title={t("nav_parcha")}
        onClick={onClick}
        className="grid h-12 w-12 shrink-0 place-items-center rounded-[12px] border border-navy/20 bg-[#E7F2F1] text-navy touch-manipulation"
      >
        <CameraGlyph />
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid="list-order-trigger"
      aria-label={t("nav_parcha")}
      onClick={onClick}
      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] border border-navy/20 bg-[#E7F2F1] px-3 text-sm font-semibold text-navy touch-manipulation"
    >
      <CameraGlyph />
      <span>{t("nav_parcha")}</span>
    </button>
  );
}

export function ListOrderSheet({
  citySlug,
  open,
  onClose,
}: {
  citySlug: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const router = useRouter();
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [text, setText] = useState("");
  const [scanning, setScanning] = useState(false);
  const [pending, setPending] = useState(false);
  const [punching, setPunching] = useState(false);
  const [error, setError] = useState("");
  const [ocrNote, setOcrNote] = useState("");
  const [items, setItems] = useState<ReviewItem[]>([]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const visible = items.filter((item) => !item.removed);
  const ready = visible.filter(itemReady);
  const estimate = ready.reduce((sum, item) => sum + (item.selected?.pricePaise || 0) * item.quantity, 0);

  function applyItems(next: VoiceOrderItem[]) {
    setItems(
      next.map((item) => ({
        ...item,
        selected: item.bestMatch,
        shade: null,
        shades: [],
        shadeCatalog: "",
      })),
    );
  }

  async function matchText(note: string) {
    const cleaned = note.trim();
    if (!cleaned) {
      setError(t("list_need_text"));
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/voice-order/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: cleaned, city: citySlug }),
      });
      const payload = (await response.json()) as { ok: boolean; data?: { items: VoiceOrderItem[] }; error?: { message?: string } };
      if (!payload.ok || !payload.data) {
        setError(payload.error?.message ? translateFlash(lang, payload.error.message) : t("list_match_fail"));
        return;
      }
      setOcrNote("");
      applyItems(payload.data.items);
    } catch {
      setError(t("list_match_retry"));
    } finally {
      setPending(false);
    }
  }

  async function scanFile(file: File) {
    setError("");
    setOcrNote("");
    setScanning(true);
    try {
      const compressed = await compressImage(file);
      if (preview) URL.revokeObjectURL(preview);
      setPreview(URL.createObjectURL(compressed.blob));
      const form = new FormData();
      form.set("image", compressed.blob, file.name || "parcha.jpg");
      form.set("city", citySlug);
      const response = await fetch("/api/v1/list-order/scan", { method: "POST", body: form });
      const payload = (await response.json()) as { ok: boolean; data?: ScanPayload; error?: { message?: string } };
      if (!payload.ok || !payload.data) {
        setError(payload.error?.message ? translateFlash(lang, payload.error.message) : t("list_scan_fail"));
        return;
      }
      setText(payload.data.extractedText || "");
      if (payload.data.ocrStatus !== "ok") {
        setOcrNote(payload.data.ocrError || t("list_ocr_fail"));
        applyItems([]);
        return;
      }
      if (payload.data.extractedText) applyItems(payload.data.items);
      else {
        setOcrNote(t("list_ocr_empty"));
        applyItems([]);
      }
    } catch {
      setError(t("list_scan_retry"));
    } finally {
      setScanning(false);
    }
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
        rowIndex === index ? { ...row, shades: product?.shades || [], shadeCatalog: product?.shadePicker || "" } : row,
      ),
    );
  }

  function swapMatch(index: number, match: VoiceOrderMatch) {
    setItems((rows) =>
      rows.map((row, rowIndex) => {
        if (rowIndex !== index) return row;
        const status: VoiceOrderStatus = match.stock <= 0 ? "out_of_stock" : match.shadeRequired ? "needs_shade" : "matched";
        const alternatives = [row.selected, ...row.alternatives]
          .filter((entry): entry is VoiceOrderMatch => Boolean(entry && entry.productId !== match.productId))
          .slice(0, 3);
        return { ...row, selected: match, status, alternatives, shade: null, shades: [], shadeCatalog: "" };
      }),
    );
  }

  async function punch() {
    if (!ready.length) {
      setError(t("list_need_ready"));
      return;
    }
    setPunching(true);
    setError("");
    try {
      let added = 0;
      for (const item of ready) {
        const candidates = [item.selected, ...item.alternatives].filter((entry): entry is VoiceOrderMatch => Boolean(entry && entry.stock > 0));
        try {
          const search = await fetch(`/api/v1/catalog?q=${encodeURIComponent(item.cleanedQuery)}&city=${encodeURIComponent(citySlug)}&limit=16`);
          const payload = (await search.json()) as {
            ok: boolean;
            data?: { products?: { variantId: number; qty: number; name: string; shadeRequired?: boolean }[] };
          };
          for (const product of payload.data?.products || []) {
            if (candidates.some((entry) => entry.variantId === product.variantId)) continue;
            if (!fallbackNameOk(item.cleanedQuery, product.name)) continue;
            candidates.push({
              productId: 0,
              variantId: product.variantId,
              slug: "",
              name: product.name,
              sku: "",
              pricePaise: 0,
              mrpPaise: null,
              imageUrl: null,
              stock: product.qty,
              shadePicker: false,
              shadeRequired: Boolean(product.shadeRequired),
            });
          }
        } catch {
          /* keep matched candidates */
        }
        let placed = false;
        let lastError = t("list_add_fail");
        for (const match of candidates) {
          if (match.stock < item.quantity) continue;
          if (match.name && !fallbackNameOk(item.cleanedQuery, match.name) && match.productId === 0) continue;
          if (match.shadeRequired && !item.shade) continue;
          const resultAdd = await addToCart(match.variantId, item.quantity, item.shade || undefined);
          if (resultAdd.ok) {
            trackAddToCart({
              id: String(match.productId || match.variantId),
              name: match.name,
              quantity: item.quantity,
              value: inrFromPaise(match.pricePaise * item.quantity),
            });
            placed = true;
            break;
          }
          lastError = resultAdd.error ? translateFlash(lang, resultAdd.error) : lastError;
        }
        if (!placed) {
          setError(lastError);
          break;
        }
        added += item.quantity;
      }
      if (!added) return;
      const cart = await fetch(`/api/v1/cart?city=${encodeURIComponent(citySlug)}`);
      const cartBody = (await cart.json()) as { ok: boolean; data?: { lines?: { qty: number }[] } };
      const count = (cartBody.data?.lines || []).reduce((sum, line) => sum + (line.qty || 0), 0);
      window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: count }));
      onClose();
      router.push("/cart");
    } catch {
      setError(t("list_cart_fail"));
    } finally {
      setPunching(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 md:items-center" data-testid="list-order-sheet">
      <button type="button" aria-label={t("list_close")} className="absolute inset-0" onClick={onClose} />
      <section className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[22px] bg-paper shadow-2xl md:rounded-[22px]">
        <header className="flex items-center gap-3 bg-gradient-to-r from-navy to-navy-2 px-4 py-3 text-white">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white/15">
            <CameraGlyph />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold">{t("list_upload_title")}</p>
            <p className="truncate text-xs text-white/80">{t("list_upload_sub")}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center text-xl" aria-label={t("nav_close")}>
            ×
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-auto px-4 py-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="list-order-take-photo"
              onClick={() => cameraRef.current?.click()}
              className="h-12 rounded-[12px] bg-coral-dk text-sm font-semibold text-white"
            >
              {t("list_take_photo")}
            </button>
            <button
              type="button"
              data-testid="list-order-upload"
              onClick={() => uploadRef.current?.click()}
              className="h-12 rounded-[12px] bg-navy text-sm font-semibold text-white"
            >
              {t("list_upload")}
            </button>
            <input
              ref={cameraRef}
              data-testid="list-order-camera-input"
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void scanFile(file);
              }}
            />
            <input
              ref={uploadRef}
              data-testid="list-order-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void scanFile(file);
              }}
            />
          </div>

          {preview ? (
            // Client preview of the uploaded paper list.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              data-testid="list-order-preview"
              src={preview}
              alt={t("list_preview_alt")}
              className="max-h-24 w-full rounded-xl border border-line bg-white object-contain"
            />
          ) : null}

          {scanning ? (
            <p data-testid="list-order-scanning" className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-navy">
              {t("list_scanning")}
            </p>
          ) : null}

          {ocrNote ? <p className="rounded-xl border border-coral/30 bg-[#FDF0EC] px-3 py-2 text-sm font-semibold text-coral-dk">{ocrNote}</p> : null}

          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-steel">{t("list_extracted")}</span>
            <textarea
              data-testid="list-order-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={4}
              maxLength={2000}
              placeholder="char toti, paanch nal, teen bib cock, char elbow, do CPVC"
              className="w-full rounded-xl border border-line bg-white px-3 py-2 text-base outline-none focus:border-coral"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                data-testid="list-order-example"
                onClick={() => {
                  setText(example);
                  void matchText(example);
                }}
                className="rounded-full border border-line bg-white px-3 py-1.5 text-left text-xs font-semibold text-navy"
              >
                {example}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="list-order-rematch"
            disabled={pending || scanning}
            onClick={() => void matchText(text)}
            className="h-11 w-full rounded-[12px] bg-navy text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? t("list_matching") : t("list_rematch")}
          </button>

          {error ? <p className="text-sm font-semibold text-coral-dk">{error}</p> : null}

          {visible.length ? (
            <div className="space-y-3" data-testid="list-order-results">
              {visible.map((item) => {
                const index = items.indexOf(item);
                const match = item.selected;
                return (
                  <article
                    key={`${item.rawPhrase}-${index}`}
                    data-testid="list-order-item"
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
                          <p className="mt-1 text-sm text-steel">{t("list_no_match")}</p>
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
                          data-testid="list-order-swap"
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
                                  rowIndex === index ? { ...row, shade: null, status: match.shadeRequired ? "needs_shade" : "matched" } : row,
                                ),
                              )
                            }
                          />
                        ) : (
                          <button type="button" className="mt-1 text-sm font-semibold text-coral-dk" onClick={() => void loadShades(index)}>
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
            <button
              type="button"
              data-testid="list-order-add-all"
              disabled={punching || !ready.length}
              onClick={() => void punch()}
              className="h-12 w-full rounded-[12px] bg-coral-dk text-sm font-semibold text-white disabled:opacity-60"
            >
              {punching ? t("list_adding") : t("list_add_all")}
            </button>
            {ready.length ? (
              <p className="mt-1 text-center text-xs font-semibold text-steel">
                {t("list_ready", { n: ready.length, price: formatInr(estimate) })}
              </p>
            ) : null}
          </footer>
        ) : null}
      </section>
    </div>
  );
}

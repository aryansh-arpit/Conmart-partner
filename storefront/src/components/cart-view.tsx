"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ProceedCheckout } from "@/components/customer-login";
import { useLang } from "@/components/language";
import { MoneyRow } from "@/components/shop";
import { updateCartItem } from "@/lib/actions/store";
import { cartTotals, clampQty, maxQtyFor, minOrderState, setLineQty } from "@/lib/cart-math";
import { CART_CLEAR_FAILED_EVENT, CART_CLEARED_EVENT, CART_COUNT_EVENT, CART_RESTORED_EVENT } from "@/lib/cart-clear";
import { formatInr } from "@/lib/money";

export type CartViewLine = {
  itemId: number;
  name: string;
  slug: string;
  qty: number;
  unitPaise: number;
  stock: number;
  imageSrc: string | null;
  shadeCode?: string;
  shadeName?: string;
  shadeHex?: string;
  shadePicker?: string;
  shadeRequired?: boolean;
};

export type CartPreview =
  | { ok: true; subtotalPaise: number; discountPaise: number; deliveryPaise: number; totalPaise: number }
  | { ok: false; error: string };

export type CartViewLabels = {
  title: string;
  empty: string;
  qty: string;
  subtotal: string;
  discount: string;
  delivery: string;
  total: string;
  taxNote: string;
  proceed: string;
};

const DEBOUNCE_MS = 350;
export { CART_COUNT_EVENT };

export function CartView({
  lines: serverLines,
  preview,
  minOrderPaise,
  checkoutHref,
  labels,
  notice = "",
}: {
  lines: CartViewLine[];
  preview: CartPreview;
  minOrderPaise: number | null;
  checkoutHref: string;
  labels: CartViewLabels;
  notice?: string;
}) {
  const { t } = useLang();
  const copy = {
    empty: t("cart_empty"),
    qty: t("qty"),
    subtotal: t("subtotal"),
    discount: t("discount"),
    delivery: t("delivery"),
    total: t("total"),
    taxNote: t("tax_note"),
    proceed: t("proceed"),
  };
  void labels;
  const [lines, setLines] = useState(serverLines);
  const [error, setError] = useState("");
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [syncing, setSyncing] = useState(false);
  // What the server last confirmed, per itemId (used for rollback).
  const confirmed = useRef(new Map<number, number>(serverLines.map((line) => [line.itemId, line.qty])));
  const timers = useRef(new Map<number, number>());
  const wanted = useRef(new Map<number, number>());
  const inflight = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const serverRef = useRef(serverLines);
  serverRef.current = serverLines;

  const holdLocal = useRef(false);

  // Re-sync from the server when nothing is pending.
  useEffect(() => {
    if (inflight.current > 0 || timers.current.size > 0) return;
    if (holdLocal.current) {
      const localEmpty = latest.current.length === 0;
      const serverEmpty = serverLines.length === 0;
      if (localEmpty !== serverEmpty) return;
      holdLocal.current = false;
    }
    setLines(serverLines);
    confirmed.current = new Map(serverLines.map((line) => [line.itemId, line.qty]));
  }, [serverLines]);

  const totals = useMemo(() => cartTotals(lines), [lines]);
  const min = useMemo(() => minOrderState(totals.subtotalPaise, minOrderPaise), [totals.subtotalPaise, minOrderPaise]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: totals.count }));
  }, [totals.count]);

  const persist = useCallback((itemId: number) => {
    const qty = wanted.current.get(itemId);
    timers.current.delete(itemId);
    if (qty === undefined) return;
    wanted.current.delete(itemId);
    inflight.current += 1;
    setSyncing(true);
    queue.current = queue.current.then(async () => {
      try {
        const data = new FormData();
        data.set("itemId", String(itemId));
        data.set("qty", String(qty));
        const result = await updateCartItem(data);
        if (!result.ok) throw new Error(result.error);
        confirmed.current.set(itemId, qty);
        if (qty <= 0) confirmed.current.delete(itemId);
      } catch {
        const back = confirmed.current.get(itemId);
        setLines((current) => {
          if (back === undefined) return current;
          const exists = current.some((line) => line.itemId === itemId);
          if (exists) return setLineQty(current, itemId, back);
          const original = serverRef.current.find((line) => line.itemId === itemId);
          return original ? [...current, { ...original, qty: back }].sort((x, y) => x.itemId - y.itemId) : current;
        });
        setError(t("cart_update_fail"));
      } finally {
        inflight.current -= 1;
        if (inflight.current === 0 && timers.current.size === 0) {
          setSyncing(false);
          // Pull fresh server totals (delivery, total) once the last write has landed.
          startTransition(() => router.refresh());
        }
      }
    });
  }, [router]);

  const latest = useRef(serverLines);
  latest.current = lines;
  const clearedSnapshot = useRef<CartViewLine[] | null>(null);

  useEffect(() => {
    const cancelPending = () => {
      for (const timer of timers.current.values()) window.clearTimeout(timer);
      timers.current.clear();
      wanted.current.clear();
    };
    const onCleared = () => {
      cancelPending();
      clearedSnapshot.current = latest.current;
      latest.current = [];
      holdLocal.current = true;
      setLines([]);
      setError("");
    };
    const onFailed = () => {
      if (!clearedSnapshot.current) return;
      latest.current = clearedSnapshot.current;
      holdLocal.current = false;
      setLines(clearedSnapshot.current);
      clearedSnapshot.current = null;
    };
    const onRestored = () => {
      if (!clearedSnapshot.current) return;
      latest.current = clearedSnapshot.current;
      holdLocal.current = true;
      setLines(clearedSnapshot.current);
      confirmed.current = new Map(clearedSnapshot.current.map((line) => [line.itemId, line.qty]));
      clearedSnapshot.current = null;
    };
    window.addEventListener(CART_CLEARED_EVENT, onCleared);
    window.addEventListener(CART_CLEAR_FAILED_EVENT, onFailed);
    window.addEventListener(CART_RESTORED_EVENT, onRestored);
    return () => {
      window.removeEventListener(CART_CLEARED_EVENT, onCleared);
      window.removeEventListener(CART_CLEAR_FAILED_EVENT, onFailed);
      window.removeEventListener(CART_RESTORED_EVENT, onRestored);
    };
  }, []);
  /** delta is relative to the latest optimistic quantity; "remove" drops the line. */
  const change = useCallback((line: CartViewLine, delta: number | "remove") => {
    setError("");
    const currentQty = latest.current.find((row) => row.itemId === line.itemId)?.qty ?? 0;
    if (currentQty <= 0) return;
    const next = delta === "remove" ? 0 : clampQty(currentQty + delta, line.stock, currentQty);
    if (next === currentQty) return;
    latest.current = setLineQty(latest.current, line.itemId, next);
    setLines((current) => setLineQty(current, line.itemId, next));
    wanted.current.set(line.itemId, next);
    const existing = timers.current.get(line.itemId);
    if (existing) window.clearTimeout(existing);
    timers.current.set(line.itemId, window.setTimeout(() => persist(line.itemId), DEBOUNCE_MS));
  }, [persist]);

  // Flush anything pending if the customer leaves the page.
  useEffect(() => {
    const flush = () => {
      for (const [itemId, timer] of [...timers.current]) {
        window.clearTimeout(timer);
        persist(itemId);
      }
    };
    window.addEventListener("pagehide", flush);
    const pending = timers.current;
    return () => {
      window.removeEventListener("pagehide", flush);
      if (pending.size) flush();
    };
  }, [persist]);

  const serverTotalsFresh = preview.ok && !syncing && timers.current.size === 0 && preview.subtotalPaise === totals.subtotalPaise;
  const showServerError = !preview.ok && preview.error && !min.below && !syncing && timers.current.size === 0 && !/below the minimum/i.test(preview.error);

  return (
    <>
      {!lines.length ? <p>{copy.empty}</p> : null}
      <div className="space-y-3">
        {lines.map((line) => {
          const max = maxQtyFor(line.stock);
          const atMax = line.qty >= max;
          return (
            <div key={line.itemId} data-testid="cart-line" className="flex gap-3 rounded-2xl border border-line bg-white p-3">
              {line.imageSrc ? <img src={line.imageSrc} alt={line.name || t("product_fallback")} className="h-20 w-20 rounded-xl object-cover" /> : null}
              <div className="min-w-0 flex-1">
                <Link href={`/p/${line.slug}`} className="font-semibold">{line.name}</Link>
                {line.shadeCode ? (
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel" data-shade-line>
                    <span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: line.shadeHex || "#E8E6E1" }} />
                    {t("cart_shade")} {line.shadeCode} {line.shadeName}
                  </p>
                ) : line.shadePicker ? (
                  <p className="mt-0.5 text-[12.5px] text-steel" data-shade-default>
                    {line.shadeRequired ? t("shade_select") : t("shade_default")}
                  </p>
                ) : null}
                <p className="text-sm">{formatInr(line.unitPaise)}</p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center rounded-xl border border-line bg-white" role="group" aria-label={copy.qty}>
                    <button
                      type="button"
                      data-testid="qty-minus"
                      aria-label={t("qty_dec")}
                      onClick={() => change(line, -1)}
                      className="grid h-11 w-11 place-items-center text-xl font-medium text-navy touch-manipulation select-none"
                    >
                      −
                    </button>
                    <span data-testid="qty-value" aria-live="polite" className="min-w-8 px-1 text-center text-base font-medium">{line.qty}</span>
                    <button
                      type="button"
                      data-testid="qty-plus"
                      aria-label={t("qty_inc")}
                      disabled={atMax}
                      onClick={() => change(line, 1)}
                      className="grid h-11 w-11 place-items-center text-xl font-medium text-navy touch-manipulation select-none disabled:opacity-30"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="qty-remove"
                    aria-label={t("remove")}
                    onClick={() => change(line, "remove")}
                    className="inline-flex h-11 min-w-11 items-center px-1 text-sm font-semibold text-bad underline underline-offset-2 touch-manipulation"
                  >
                    {t("remove")}
                  </button>
                </div>
                {atMax && max > 0 ? <p className="mt-1 text-xs text-steel">{t("cart_stock_left", { max })}</p> : null}
              </div>
            </div>
          );
        })}
      </div>
      {lines.length ? (
        <>
          <aside className="space-y-2 rounded-2xl border border-line bg-white p-4" data-testid="cart-summary" aria-busy={!serverTotalsFresh}>
            <MoneyRow label={copy.subtotal} value={formatInr(totals.subtotalPaise)} />
            {serverTotalsFresh && preview.ok ? (
              <>
                <MoneyRow label={copy.discount} value={formatInr(preview.discountPaise)} />
                <MoneyRow label={copy.delivery} value={formatInr(preview.deliveryPaise)} />
                <MoneyRow label={copy.total} value={formatInr(preview.totalPaise)} />
                <p className="text-xs text-steel">{copy.taxNote}</p>
              </>
            ) : !min.below && (syncing || timers.current.size > 0 || preview.ok) ? (
              <p className="text-xs text-steel">{t("cart_updating")}</p>
            ) : null}
          </aside>
          {min.below && min.minPaise != null ? (
            <div data-testid="min-order" role="status" className="space-y-2 rounded-2xl border border-bad/40 bg-[#FDF0EC] p-4">
              <p className="text-sm font-semibold text-bad">
                {t("cart_min", { amount: formatInr(min.minPaise), shortfall: formatInr(min.shortfallPaise) })}
              </p>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={min.percent}
                aria-label={t("min_progress")}
                className="h-2 overflow-hidden rounded-full bg-white"
              >
                <div className="h-full rounded-full bg-coral transition-all" style={{ width: `${min.percent}%` }} />
              </div>
              <p className="text-xs text-steel">{formatInr(totals.subtotalPaise)} / {formatInr(min.minPaise)}</p>
            </div>
          ) : null}
          {showServerError ? <p className="text-sm text-bad">{preview.ok ? "" : preview.error}</p> : null}
          {error ? <p className="text-sm text-bad" role="alert">{error}</p> : null}
          {notice ? <p className="rounded-xl border border-[#f1d3ca] bg-[#fdf0ec] p-3 text-sm">{notice}</p> : null}
          <ProceedCheckout href={checkoutHref} label={copy.proceed} disabled={min.below} disabledHint={t("cart_min_block")} />
        </>
      ) : null}
    </>
  );
}

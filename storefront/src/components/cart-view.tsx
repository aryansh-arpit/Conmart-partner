"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ProceedCheckout } from "@/components/customer-login";
import { updateCartItem } from "@/lib/actions/store";
import { cartTotals, clampQty, maxQtyFor, minOrderState, setLineQty } from "@/lib/cart-math";
import { CART_CLEAR_FAILED_EVENT, CART_CLEARED_EVENT, CART_COUNT_EVENT, CART_RESTORED_EVENT } from "@/lib/cart-clear";
import { formatInr } from "@/lib/money";

export type CartViewLine = {
  itemId: number;
  name: string;
  slug: string;
  size?: string;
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
  deliveryTiming = "",
  deliveryLine = "",
  pinReady = true,
  deliveryPending = "Delivery charge: pincode chunne par dikhega",
}: {
  lines: CartViewLine[];
  preview: CartPreview;
  minOrderPaise: number | null;
  checkoutHref: string;
  labels: CartViewLabels;
  notice?: string;
  deliveryTiming?: string;
  deliveryLine?: string;
  pinReady?: boolean;
  deliveryPending?: string;
}) {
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
        setError("Cart update nahi ho paya. Dobara try karein.");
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
  const pinMissing = !pinReady || (!preview.ok && /6-digit pincode|pincode we can check/i.test(preview.error || ""));
  const showServerError = pinReady && !preview.ok && preview.error && !min.below && !syncing && timers.current.size === 0 && !/below the minimum/i.test(preview.error) && !pinMissing;

  const stickyTotal = preview.ok && serverTotalsFresh ? preview.totalPaise : totals.subtotalPaise;

  return (
    <div className={lines.length ? "pb-52" : ""}>
      {!lines.length ? <p>{labels.empty}</p> : null}
      {lines.length ? (
        <div className="mb-3 rounded-2xl border border-line bg-white p-3" data-testid="delivery-card">
          <p className="text-sm font-medium text-navy">{deliveryLine || (deliveryTiming ? `Delivery in ${deliveryTiming}` : "Delivery time shows after you choose a pincode")}</p>
          <p className="text-sm text-steel">Shipment of {totals.count} item{totals.count === 1 ? "" : "s"}</p>
        </div>
      ) : null}
      <div className="space-y-2">
        {lines.map((line) => {
          const max = maxQtyFor(line.stock);
          const atMax = line.qty >= max;
          return (
            <div key={line.itemId} data-testid="cart-line" className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3">
              {line.imageSrc ? <img src={line.imageSrc} alt={line.name || "Product"} className="h-16 w-16 rounded-xl object-cover" /> : <div className="h-16 w-16 rounded-xl bg-paper" />}
              <div className="min-w-0 flex-1">
                <Link href={`/p/${line.slug}`} className="text-sm font-medium">{line.name}</Link>
                {line.size ? <p className="text-xs text-steel">{line.size}</p> : null}
                {line.shadeCode ? (
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel" data-shade-line>
                    <span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: line.shadeHex || "#E8E6E1" }} />
                    Shade: {line.shadeCode} {line.shadeName}
                  </p>
                ) : line.shadePicker ? (
                  <p className="mt-0.5 text-[12.5px] text-steel" data-shade-default>
                    Default: White{line.shadeRequired ? "" : " (optional)"}
                  </p>
                ) : null}
                <p className="text-sm">{formatInr(line.unitPaise)}</p>
                {atMax && max > 0 ? <p className="mt-1 text-xs text-steel">Stock mein bas {max} hain.</p> : null}
              </div>
              <div className="inline-flex items-center rounded-lg bg-navy text-white" role="group" aria-label={labels.qty}>
                <button type="button" data-testid="qty-minus" aria-label="Quantity kam karein" onClick={() => change(line, -1)} className="grid h-9 w-8 place-items-center text-lg touch-manipulation select-none">−</button>
                <span data-testid="qty-value" aria-live="polite" className="min-w-5 text-center text-sm font-medium">{line.qty}</span>
                <button type="button" data-testid="qty-plus" aria-label="Quantity badhayein" disabled={atMax} onClick={() => change(line, 1)} className="grid h-9 w-8 place-items-center text-lg touch-manipulation select-none disabled:opacity-40">+</button>
              </div>
            </div>
          );
        })}
      </div>
      {lines.length ? (
        <>
          <aside className="mt-3 space-y-2 rounded-2xl border border-line bg-white p-4" data-testid="cart-summary" aria-busy={!serverTotalsFresh}>
            <p className="text-sm font-medium">Bill details</p>
            <BillRow icon="₹" label="Sub total" value={formatInr(totals.subtotalPaise)} />
            {pinMissing ? (
              <p className="text-sm text-steel" data-testid="delivery-pending">{deliveryPending}</p>
            ) : serverTotalsFresh && preview.ok ? (
              <>
                {preview.discountPaise ? <BillRow icon="%" label={labels.discount} value={formatInr(preview.discountPaise)} /> : null}
                <BillRow icon="i" label="Delivery charge" value={formatInr(preview.deliveryPaise)} hint />
                <BillRow icon="i" label="Other charges" value={formatInr(0)} hint />
                <div className="flex justify-between gap-4 border-t border-line pt-2 text-sm font-medium">
                  <span>Grand total</span>
                  <span>{formatInr(preview.totalPaise)}</span>
                </div>
                <p className="text-xs text-steel">{labels.taxNote}</p>
              </>
            ) : !min.below && (syncing || timers.current.size > 0 || preview.ok) ? (
              <p className="text-xs text-steel">Total update ho raha hai…</p>
            ) : null}
          </aside>
          {min.below && min.minPaise != null ? (
            <div data-testid="min-order" role="status" className="mt-3 space-y-2 rounded-2xl border border-bad/40 bg-[#FDF0EC] p-4">
              <p className="text-sm font-medium text-bad">
                Minimum order {formatInr(min.minPaise)} hai — {formatInr(min.shortfallPaise)} ka aur saamaan add karein
              </p>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={min.percent} aria-label="Minimum order progress" className="h-2 overflow-hidden rounded-full bg-white">
                <div className="h-full rounded-full bg-coral transition-all" style={{ width: `${min.percent}%` }} />
              </div>
              <p className="text-xs text-steel">{formatInr(totals.subtotalPaise)} / {formatInr(min.minPaise)}</p>
            </div>
          ) : null}
          {showServerError ? <p className="mt-2 text-sm text-bad">{preview.ok ? "" : preview.error}</p> : null}
          {error ? <p className="mt-2 text-sm text-bad" role="alert">{error}</p> : null}
          {notice ? <p className="mt-2 rounded-xl border border-[#f1d3ca] bg-[#fdf0ec] p-3 text-sm">{notice}</p> : null}
          <div className="fixed inset-x-0 z-50 border-t border-line bg-white px-4 py-3 md:bottom-0" style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom, 0px))" }} data-testid="cart-sticky-bar">
            <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
              <div>
                <p className="text-xs text-steel">Total</p>
                <p className="text-base font-medium">{formatInr(stickyTotal)}</p>
              </div>
              <div className="min-w-36 flex-1">
                <ProceedCheckout href={checkoutHref} label={`${labels.proceed} >`} disabled={min.below} disabledHint="Minimum order poora hone par hi aage badh sakte hain" />
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function BillRow({ icon, label, value, hint = false }: { icon: string; label: string; value: string; hint?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="flex items-center gap-2 text-steel">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-paper text-[11px] text-navy">{icon}</span>
        {label}
        {hint ? <span className="text-xs text-steel">(i)</span> : null}
      </span>
      <span>{value}</span>
    </div>
  );
}

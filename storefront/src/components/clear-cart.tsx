"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { clearCustomerCart, restoreCustomerCart } from "@/lib/actions/store";
import {
  CART_CLEAR_FAILED_EVENT,
  CART_CLEAR_TOAST_MS,
  CART_CLEARED_EVENT,
  CART_COUNT_EVENT,
  CART_RESTORED_EVENT,
  cartCountFromSnapshot,
  shouldShowClearCart,
  type CartSnapshotLine,
} from "@/lib/cart-clear";
import { useLang } from "@/components/language";

type CartClearContextValue = {
  count: number;
  clearing: boolean;
  clearCart: () => void;
};

const CartClearContext = createContext<CartClearContextValue>({
  count: 0,
  clearing: false,
  clearCart: () => undefined,
});

export function useCartClear() {
  return useContext(CartClearContext);
}

function TrashIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden className="fill-none stroke-current stroke-[1.8]">
      <path d="M4 7h16" strokeLinecap="round" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" strokeLinecap="round" />
      <path d="M7 7l.8 12.1A1.5 1.5 0 0 0 9.3 20.5h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 11v6M14 11v6" strokeLinecap="round" />
    </svg>
  );
}

export function ClearCartButton({ className = "" }: { className?: string }) {
  const { t } = useLang();
  const { count, clearing, clearCart } = useCartClear();
  if (!shouldShowClearCart(count)) return null;
  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    clearCart();
  };
  return (
    <button
      type="button"
      data-testid="clear-cart"
      aria-label={t("cart_clear")}
      title={t("cart_clear")}
      disabled={clearing}
      onClick={onClick}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-steel transition-colors hover:bg-[#FDF0EC] hover:text-bad active:bg-[#FDF0EC] active:text-bad disabled:opacity-50 touch-manipulation ${className}`}
    >
      <TrashIcon />
    </button>
  );
}

export function CartPageHeading({ title }: { title: string }) {
  const { count } = useCartClear();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <h1 className="display min-w-0 truncate text-4xl">{title}</h1>
      {count > 0 ? (
        <span data-testid="cart-heading-count" className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-navy px-2 text-sm font-medium text-white">
          {count}
        </span>
      ) : null}
      <ClearCartButton />
    </div>
  );
}

function CartClearedToast({ onUndo }: { onUndo: () => void }) {
  const { t } = useLang();
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="cart-cleared-toast"
      className="no-print fixed inset-x-3 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 shadow-[0_10px_30px_rgba(20,32,28,.16)] bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:inset-x-auto md:left-1/2 md:right-auto md:bottom-6 md:-translate-x-1/2"
    >
      <p className="min-w-0 flex-1 text-sm font-semibold text-ink">{t("cart_cleared")}</p>
      <button
        type="button"
        data-testid="cart-cleared-undo"
        onClick={onUndo}
        className="h-11 shrink-0 rounded-[10px] bg-navy px-4 text-sm font-semibold text-white touch-manipulation"
      >
        {t("cart_undo")}
      </button>
    </div>
  );
}

export function CartClearProvider({ initialCount, children }: { initialCount: number; children: ReactNode }) {
  const router = useRouter();
  const [count, setCount] = useState(initialCount);
  const [clearing, setClearing] = useState(false);
  const [toast, setToast] = useState(false);
  const snapshot = useRef<CartSnapshotLine[]>([]);
  const previousCount = useRef(initialCount);
  const toastTimer = useRef<number | null>(null);
  const busy = useRef(false);

  useEffect(() => setCount(initialCount), [initialCount]);

  useEffect(() => {
    const onCount = (event: Event) => {
      const next = Number((event as CustomEvent).detail);
      if (Number.isFinite(next) && next >= 0) setCount(next);
    };
    window.addEventListener(CART_COUNT_EVENT, onCount);
    return () => window.removeEventListener(CART_COUNT_EVENT, onCount);
  }, []);

  const hideToast = useCallback(() => {
    setToast(false);
    if (toastTimer.current) {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
  }, []);

  const showToast = useCallback(() => {
    setToast(true);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast(false);
      toastTimer.current = null;
    }, CART_CLEAR_TOAST_MS);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const clearCart = useCallback(() => {
    if (busy.current || !shouldShowClearCart(count)) return;
    busy.current = true;
    previousCount.current = count;
    setClearing(true);
    setCount(0);
    window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: 0 }));
    window.dispatchEvent(new CustomEvent(CART_CLEARED_EVENT));
    void (async () => {
      try {
        const result = await clearCustomerCart();
        if (!result.ok) throw new Error(result.error);
        snapshot.current = result.lines;
        showToast();
        router.refresh();
      } catch {
        snapshot.current = [];
        setCount(previousCount.current);
        window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: previousCount.current }));
        window.dispatchEvent(new CustomEvent(CART_CLEAR_FAILED_EVENT));
        hideToast();
        router.refresh();
      } finally {
        busy.current = false;
        setClearing(false);
      }
    })();
  }, [count, hideToast, router, showToast]);

  const undoClear = useCallback(() => {
    const lines = snapshot.current;
    if (busy.current || !lines.length) return;
    busy.current = true;
    hideToast();
    const restoredCount = cartCountFromSnapshot(lines);
    setCount(restoredCount);
    window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: restoredCount }));
    window.dispatchEvent(new CustomEvent(CART_RESTORED_EVENT, { detail: lines }));
    void (async () => {
      try {
        const result = await restoreCustomerCart(lines);
        if (!result.ok) throw new Error(result.error);
        snapshot.current = [];
        setCount(result.count);
        window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: result.count }));
        router.refresh();
      } catch {
        setCount(0);
        window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: 0 }));
        window.dispatchEvent(new CustomEvent(CART_CLEARED_EVENT));
        showToast();
      } finally {
        busy.current = false;
      }
    })();
  }, [hideToast, router, showToast]);

  const value = useMemo(() => ({ count, clearing, clearCart }), [count, clearing, clearCart]);

  return (
    <CartClearContext.Provider value={value}>
      {children}
      {toast ? <CartClearedToast onUndo={undoClear} /> : null}
    </CartClearContext.Provider>
  );
}

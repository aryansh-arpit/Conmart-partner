"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { addToCart, decrementCartByVariant, setCartQtyByVariant, updateCartItem } from "@/lib/actions/store";
import { inrFromPaise, trackAddToCart } from "@/lib/analytics";
import { reportCartError } from "@/lib/cart-feedback";
import { CART_CLEAR_FAILED_EVENT, CART_CLEARED_EVENT, CART_RESTORED_EVENT, type CartSnapshotLine } from "@/lib/cart-clear";

export function AddStepper({
  variantId,
  itemId,
  initialQty,
  wide,
  analytics,
}: {
  variantId: number;
  itemId?: number;
  initialQty: number;
  wide?: boolean;
  analytics?: { id: string; name: string; pricePaise: number; category?: string };
}) {
  const [qty, setQty] = useState(initialQty);
  const [currentItemId, setCurrentItemId] = useState(itemId);
  const [pending, start] = useTransition();
  const qtyRef = useRef(qty);
  const itemIdRef = useRef(currentItemId);
  qtyRef.current = qty;
  itemIdRef.current = currentItemId;
  const clearedQty = useRef<{ qty: number; itemId?: number } | null>(null);
  useEffect(() => {
    setQty(initialQty);
    setCurrentItemId(itemId);
  }, [initialQty, itemId]);
  useEffect(() => {
    const onCleared = () => {
      clearedQty.current = { qty: qtyRef.current, itemId: itemIdRef.current };
      setQty(0);
      setCurrentItemId(undefined);
    };
    const onFailed = () => {
      if (!clearedQty.current) return;
      setQty(clearedQty.current.qty);
      setCurrentItemId(clearedQty.current.itemId);
      clearedQty.current = null;
    };
    const onRestored = (event: Event) => {
      const lines = ((event as CustomEvent).detail || []) as CartSnapshotLine[];
      const hit = lines.find((line) => line.variantId === variantId);
      if (hit) {
        setQty(hit.qty);
        clearedQty.current = null;
        return;
      }
      if (clearedQty.current) {
        setQty(clearedQty.current.qty);
        setCurrentItemId(clearedQty.current.itemId);
        clearedQty.current = null;
      }
    };
    window.addEventListener(CART_CLEARED_EVENT, onCleared);
    window.addEventListener(CART_CLEAR_FAILED_EVENT, onFailed);
    window.addEventListener(CART_RESTORED_EVENT, onRestored);
    return () => {
      window.removeEventListener(CART_CLEARED_EVENT, onCleared);
      window.removeEventListener(CART_CLEAR_FAILED_EVENT, onFailed);
      window.removeEventListener(CART_RESTORED_EVENT, onRestored);
    };
  }, [variantId]);

  const persist = (next: number) => {
    const previousQty = qty;
    const previousItemId = currentItemId;
    setQty(next);
    start(async () => {
      const result =
        next <= 0
          ? currentItemId
            ? await updateCartItem(form(currentItemId, 0))
            : await decrementCartByVariant(variantId)
          : currentItemId
            ? await updateCartItem(form(currentItemId, next))
            : previousQty <= 0
              ? await addToCart(variantId, next)
              : await setCartQtyByVariant(variantId, next);
      if (!result || !result.ok) {
        setQty(previousQty);
        setCurrentItemId(previousItemId);
        reportCartError(result && "error" in result ? result.error : "Could not update the cart.");
        return;
      }
      if (next <= 0) setCurrentItemId(undefined);
      else if (result.itemId) setCurrentItemId(result.itemId);
      if (typeof result.qty === "number") setQty(result.qty);
      if (analytics && next > previousQty) {
        const quantity = next - Math.max(previousQty, 0);
        trackAddToCart({
          id: analytics.id,
          name: analytics.name,
          category: analytics.category,
          quantity,
          value: inrFromPaise(analytics.pricePaise * quantity),
        });
      }
    });
  };

  if (qty <= 0) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => persist(1)}
        data-add-stepper="1"
        className={`border-[1.5px] border-coral bg-[#FDF0EC] font-extrabold uppercase tracking-wide text-coral-dk hover:bg-coral hover:text-white disabled:opacity-60 ${wide ? "h-12 flex-1 rounded-xl text-base" : "min-h-11 min-w-[72px] rounded-[9px] px-3 text-[13px]"}`}
      >
        Add
      </button>
    );
  }

  return (
    <div data-add-stepper="1" className={`flex items-center justify-between bg-coral text-white shadow-[0_3px_10px_rgba(228,91,60,.28)] ${wide ? "h-12 w-[132px] rounded-xl" : "min-h-11 min-w-[88px] rounded-[9px]"}`}>
      <button
        type="button"
        className="grid h-full w-8 place-items-center text-lg"
        aria-label="Decrease quantity"
        disabled={pending}
        onClick={() => persist(qty - 1)}
      >
        −
      </button>
      <span className="text-sm font-extrabold">{qty}</span>
      <button
        type="button"
        className="grid h-full w-8 place-items-center text-lg"
        aria-label="Increase quantity"
        disabled={pending}
        onClick={() => persist(qty + 1)}
      >
        +
      </button>
    </div>
  );
}

function form(itemId: number, qty: number) {
  const data = new FormData();
  data.set("itemId", String(itemId));
  data.set("qty", String(qty));
  return data;
}

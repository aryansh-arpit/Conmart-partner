"use client";

import { useEffect, useState, useTransition } from "react";
import { addToCart, decrementCartByVariant, setCartQtyByVariant, updateCartItem } from "@/lib/actions/store";

export function AddStepper({
  variantId,
  itemId,
  initialQty,
  wide,
}: {
  variantId: number;
  itemId?: number;
  initialQty: number;
  wide?: boolean;
}) {
  const [qty, setQty] = useState(initialQty);
  const [currentItemId, setCurrentItemId] = useState(itemId);
  const [pending, start] = useTransition();
  useEffect(() => {
    setQty(initialQty);
    setCurrentItemId(itemId);
  }, [initialQty, itemId]);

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
        return;
      }
      if (next <= 0) setCurrentItemId(undefined);
      else if (result.itemId) setCurrentItemId(result.itemId);
      if (typeof result.qty === "number") setQty(result.qty);
    });
  };

  if (qty <= 0) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => persist(1)}
        className={`border-[1.5px] border-coral bg-[#FDF0EC] font-extrabold uppercase tracking-wide text-coral-dk hover:bg-coral hover:text-white disabled:opacity-60 ${wide ? "h-12 flex-1 rounded-xl text-base" : "min-h-11 min-w-[72px] rounded-[9px] px-3 text-[13px]"}`}
      >
        Add
      </button>
    );
  }

  return (
    <div className={`flex items-center justify-between bg-coral text-white shadow-[0_3px_10px_rgba(228,91,60,.28)] ${wide ? "h-12 w-[132px] rounded-xl" : "min-h-11 min-w-[88px] rounded-[9px]"}`}>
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

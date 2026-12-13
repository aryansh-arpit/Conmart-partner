"use client";

import { useEffect, useState, useTransition } from "react";
import { addToCart, updateCartItem } from "@/lib/actions/store";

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
  const [pending, start] = useTransition();
  useEffect(() => setQty(initialQty), [initialQty, itemId]);

  if (qty <= 0) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setQty(1);
          start(async () => {
            await addToCart(variantId, 1);
          });
        }}
        className={`border-[1.5px] border-coral bg-[#FDF0EC] font-extrabold uppercase tracking-wide text-coral-dk hover:bg-coral hover:text-white disabled:opacity-60 ${wide ? "h-12 flex-1 rounded-xl text-base" : "h-[34px] min-w-[72px] rounded-[9px] px-3 text-[13px]"}`}
      >
        Add
      </button>
    );
  }

  return (
    <div className={`flex items-center justify-between bg-coral text-white shadow-[0_3px_10px_rgba(228,91,60,.28)] ${wide ? "h-12 w-[132px] rounded-xl" : "h-[34px] min-w-[72px] rounded-[9px]"}`}>
      <button
        type="button"
        className="grid h-full w-8 place-items-center text-lg"
        aria-label="Decrease quantity"
        disabled={pending || !itemId}
        onClick={() => {
          const next = qty - 1;
          setQty(next);
          if (!itemId) return;
          const data = new FormData();
          data.set("itemId", String(itemId));
          data.set("qty", String(next));
          start(async () => {
            await updateCartItem(data);
          });
        }}
      >
        −
      </button>
      <span className="text-sm font-extrabold">{qty}</span>
      <button
        type="button"
        className="grid h-full w-8 place-items-center text-lg"
        aria-label="Increase quantity"
        disabled={pending}
        onClick={() => {
          setQty(qty + 1);
          if (itemId) {
            const data = new FormData();
            data.set("itemId", String(itemId));
            data.set("qty", String(qty + 1));
            start(async () => {
              await updateCartItem(data);
            });
          } else {
            start(async () => {
              await addToCart(variantId, 1);
            });
          }
        }}
      >
        +
      </button>
    </div>
  );
}

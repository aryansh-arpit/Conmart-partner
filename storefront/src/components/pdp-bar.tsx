"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { AddStepper } from "@/components/add-stepper";
import { addToCart } from "@/lib/actions/store";
import { formatInr } from "@/lib/money";

export function PdpBuyBar({
  variantId,
  itemId,
  qty,
  pricePaise,
  cartTotalPaise,
}: {
  variantId: number;
  itemId?: number;
  qty: number;
  pricePaise: number;
  cartTotalPaise: number;
}) {
  const [pending, start] = useTransition();
  const [localQty, setLocalQty] = useState(qty);
  useEffect(() => setLocalQty(qty), [qty, variantId, itemId]);
  const inCart = localQty >= 1;
  const total = cartTotalPaise + (qty < 1 && localQty >= 1 ? pricePaise : 0);
  return (
    <div className="cm-pdp-bar no-print fixed inset-x-3 z-30 md:inset-x-auto md:left-1/2 md:w-full md:max-w-3xl md:-translate-x-1/2">
      {inCart ? (
        <div className="flex items-center gap-2 rounded-2xl border border-line bg-white p-2 shadow-[0_8px_24px_rgba(20,32,28,.12)]">
          <AddStepper variantId={variantId} itemId={itemId} initialQty={localQty} />
          <Link href="/cart" className="flex h-12 min-h-11 flex-1 items-center justify-center rounded-xl bg-coral px-3 text-center text-sm font-extrabold text-white">
            View Cart · {formatInr(total)}
          </Link>
        </div>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setLocalQty(1);
            start(async () => {
              await addToCart(variantId, 1);
            });
          }}
          className="h-12 min-h-11 w-full rounded-xl bg-coral text-base font-extrabold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] disabled:opacity-60"
        >
          Add · {formatInr(pricePaise)}
        </button>
      )}
    </div>
  );
}

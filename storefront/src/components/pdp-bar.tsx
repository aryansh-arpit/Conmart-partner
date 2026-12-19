"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { AddStepper } from "@/components/add-stepper";
import { addToCart } from "@/lib/actions/store";
import { formatInr } from "@/lib/money";
import { whatsappHref } from "@/lib/whatsapp";

export function PdpBuyBar({
  variantId,
  itemId,
  qty,
  pricePaise,
  cartTotalPaise,
  summary,
  outOfStock,
  whatsapp,
  productName,
  productUrl,
}: {
  variantId: number;
  itemId?: number;
  qty: number;
  pricePaise: number;
  cartTotalPaise: number;
  summary?: string;
  outOfStock?: boolean;
  whatsapp?: string;
  productName?: string;
  productUrl?: string;
}) {
  const [pending, start] = useTransition();
  const [localQty, setLocalQty] = useState(qty);
  useEffect(() => setLocalQty(qty), [qty, variantId, itemId]);
  const inCart = localQty >= 1;
  const total = cartTotalPaise + (qty < 1 && localQty >= 1 ? pricePaise : 0);
  const wa = whatsappHref(whatsapp || "", `${productName || "Product"} ${productUrl || ""}`.trim());
  return (
    <div className="cm-pdp-bar no-print fixed inset-x-3 z-30 md:inset-x-auto md:left-1/2 md:w-full md:max-w-3xl md:-translate-x-1/2" data-pdp-buybar>
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-white p-2 shadow-[0_8px_24px_rgba(20,32,28,.12)]">
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-[12px] font-semibold text-steel">{summary || "Selected option"}</p>
          <p className="text-sm font-extrabold">{formatInr(pricePaise)}</p>
        </div>
        {wa ? (
          <a href={wa} className="grid h-12 min-w-12 place-items-center rounded-xl border border-line px-3 text-xs font-extrabold text-navy" data-pdp-whatsapp>
            WhatsApp
          </a>
        ) : null}
        {outOfStock ? (
          <p className="rounded-xl bg-[#f3f4f2] px-3 py-3 text-center text-xs font-extrabold text-steel">Currently out of stock</p>
        ) : inCart ? (
          <>
            <AddStepper variantId={variantId} itemId={itemId} initialQty={localQty} />
            <Link href="/cart" className="flex h-12 min-h-11 items-center justify-center rounded-xl bg-coral px-3 text-center text-sm font-extrabold text-white">
              View Cart · {formatInr(total)}
            </Link>
          </>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setLocalQty(1);
              start(async () => {
                const result = await addToCart(variantId, 1);
                if (!result.ok) setLocalQty(0);
              });
            }}
            className="h-12 min-h-11 rounded-xl bg-coral px-4 text-sm font-extrabold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] disabled:opacity-60"
          >
            Add · {formatInr(pricePaise)}
          </button>
        )}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { AddStepper } from "@/components/add-stepper";
import { ClearCartButton } from "@/components/clear-cart";
import { addToCart } from "@/lib/actions/store";
import { inrFromPaise, trackAddToCart } from "@/lib/analytics";
import { CART_CLEAR_FAILED_EVENT, CART_CLEARED_EVENT, CART_RESTORED_EVENT, type CartSnapshotLine } from "@/lib/cart-clear";
import { formatInr } from "@/lib/money";
import { whatsappHref } from "@/lib/whatsapp";
import type { SelectedShade } from "@/components/shade-picker";
import { useLang } from "@/components/language";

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
  productId,
  categoryName,
  shade,
  needsShade,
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
  productId?: number;
  categoryName?: string;
  shade?: SelectedShade | null;
  needsShade?: boolean;
}) {
  const { t } = useLang();
  const [pending, start] = useTransition();
  const [localQty, setLocalQty] = useState(qty);
  const [cleared, setCleared] = useState(false);
  const localQtyRef = useRef(qty);
  const previousQty = useRef(qty);
  localQtyRef.current = localQty;
  useEffect(() => setLocalQty(qty), [qty, variantId, itemId]);
  useEffect(() => {
    const onCleared = () => {
      previousQty.current = localQtyRef.current;
      setCleared(true);
      setLocalQty(0);
    };
    const onFailed = () => {
      setCleared(false);
      setLocalQty(previousQty.current);
    };
    const onRestored = (event: Event) => {
      const lines = ((event as CustomEvent).detail || []) as CartSnapshotLine[];
      const hit = lines.find((line) => line.variantId === variantId);
      setCleared(false);
      setLocalQty(hit?.qty ?? previousQty.current);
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
  const inCart = localQty >= 1;
  const total = cleared ? 0 : cartTotalPaise + (qty < 1 && localQty >= 1 ? pricePaise : 0);
  const wa = whatsappHref(whatsapp || "", `${productName || t("product_fallback")} ${productUrl || ""}`.trim());
  return (
    <div className="cm-pdp-bar no-print fixed inset-x-3 z-30 md:inset-x-auto md:left-1/2 md:w-full md:max-w-3xl md:-translate-x-1/2" data-pdp-buybar>
      <div className="flex items-center gap-1.5 rounded-2xl border border-line bg-white p-2 shadow-[0_8px_24px_rgba(20,32,28,.12)] md:gap-2">
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-[12px] font-semibold text-steel">{summary || t("pdp_selected")}</p>
          <p className="truncate text-sm font-semibold">{formatInr(pricePaise)}</p>
        </div>
        {wa ? (
          <a href={wa} className="hidden h-12 min-w-12 place-items-center rounded-xl border border-line px-3 text-xs font-semibold text-navy md:grid" data-pdp-whatsapp>
            {t("pdp_whatsapp_short")}
          </a>
        ) : null}
        {outOfStock ? (
          <p className="rounded-xl bg-[#f3f4f2] px-3 py-3 text-center text-xs font-semibold text-steel">{t("pdp_oos_now")}</p>
        ) : needsShade ? (
          <button type="button" disabled className="h-12 min-h-11 rounded-xl bg-coral-dk px-4 text-sm font-semibold text-white opacity-60" data-add-disabled-shade>
            {t("pdp_pick_shade")}
          </button>
        ) : inCart ? (
          <>
            <AddStepper
              variantId={variantId}
              itemId={itemId}
              initialQty={localQty}
              analytics={productId ? { id: String(productId), name: productName || t("product_fallback"), pricePaise, category: categoryName } : undefined}
            />
            <Link href="/cart" className="flex h-12 min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-coral-dk px-2.5 text-center text-[13px] font-semibold text-white md:px-3 md:text-sm">
              {t("pdp_view_cart", { price: formatInr(total) })}
            </Link>
          </>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setLocalQty(1);
              start(async () => {
                const result = await addToCart(variantId, 1, shade || undefined);
                if (!result.ok) {
                  setLocalQty(0);
                  return;
                }
                if (productId) {
                  trackAddToCart({
                    id: String(productId),
                    name: productName || t("product_fallback"),
                    category: categoryName,
                    quantity: 1,
                    value: inrFromPaise(pricePaise),
                  });
                }
              });
            }}
            className="h-12 min-h-11 rounded-xl bg-coral-dk px-4 text-sm font-semibold text-white shadow-[0_4px_12px_rgba(228,91,60,.28)] disabled:opacity-60"
          >
            {t("pdp_add_price", { price: formatInr(pricePaise) })}
          </button>
        )}
        <ClearCartButton />
      </div>
    </div>
  );
}

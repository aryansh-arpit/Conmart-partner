"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { PdpBuyBar } from "@/components/pdp-bar";
import { ProductGallery } from "@/components/product-gallery";
import { VariantSelector } from "@/components/pdp-variants";
import { galleryImages, variantGalleryIndex } from "@/lib/pdp-gallery";
import {
  cartLineForVariant,
  findVariantForOptions,
  groupVariantAxes,
  savingsPercent,
  selectedOptionsFor,
  variantImageFor,
  type PdpVariant,
} from "@/lib/pdp-variants";
import { formatInr } from "@/lib/money";

export type PdpCartLine = { variantId: number; itemId: number; qty: number; unitPaise: number };

export function PdpInteractive({
  name,
  categoryName,
  categorySlug,
  summary,
  listing,
  images,
  cover,
  variants,
  cartLines,
  cartTotalPaise,
  children,
}: {
  name: string;
  categoryName: string | null;
  categorySlug: string | null;
  summary: string;
  listing: string;
  images: { url: string; thumb: string | null }[];
  cover: string | null;
  variants: PdpVariant[];
  cartLines: PdpCartLine[];
  cartTotalPaise: number;
  children?: ReactNode;
}) {
  const custom = listing === "custom";
  const axes = useMemo(() => groupVariantAxes(variants), [variants]);
  const gallery = useMemo(
    () => galleryImages(images.length ? images : cover ? [{ url: cover, thumb: cover }] : [], variants.map((variant) => variant.imageUrl)),
    [images, cover, variants],
  );
  const initial = variants.find((variant) => variant.qty > 0) || variants[0];
  const [variantId, setVariantId] = useState(initial?.id || 0);
  const variant = variants.find((item) => item.id === variantId) || initial;
  const [selected, setSelected] = useState(() => (variant ? selectedOptionsFor(variant, axes) : {}));
  const [imageIndex, setImageIndex] = useState(() => variantGalleryIndex(gallery, variantImageFor(variant, gallery)));
  const line = variant ? cartLineForVariant(cartLines, variant.id) : undefined;
  const savings = variant ? savingsPercent(variant.pricePaise, variant.comparePaise) : 0;

  const selectVariant = useCallback(
    (next: PdpVariant) => {
      setVariantId(next.id);
      setSelected(selectedOptionsFor(next, axes));
      const image = variantImageFor(next, gallery);
      if (image) setImageIndex(variantGalleryIndex(gallery, image));
    },
    [axes, gallery],
  );

  const onSelectOption = useCallback(
    (axis: string, value: string) => {
      const nextSelected = { ...selected, [axis]: value };
      const match = findVariantForOptions(variants, nextSelected, variantId);
      if (match) selectVariant(match);
      else setSelected(nextSelected);
    },
    [selected, variants, variantId, selectVariant],
  );

  return (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <ProductGallery images={gallery} alt={name} index={imageIndex} onIndexChange={setImageIndex} />
        <div>
          <Link href={categorySlug ? `/c/${categorySlug}` : "/"} className="text-sm font-semibold text-navy">
            ← {categoryName || "Shop"}
          </Link>
          <h1 className="mt-2 text-[22px] font-extrabold leading-tight md:text-4xl">{name}</h1>
          {variant && !custom ? (
            <div className="mt-2" data-pdp-price={variant.pricePaise} data-pdp-sku={variant.sku} data-pdp-stock={variant.qty} data-pdp-variant={variant.id}>
              <p className="flex flex-wrap items-baseline gap-2 text-xl font-extrabold">
                {variant.comparePaise && variant.comparePaise > variant.pricePaise ? (
                  <span className="text-sm font-medium text-[#9A9E9B] line-through">{formatInr(variant.comparePaise)}</span>
                ) : null}
                <span>{formatInr(variant.pricePaise)}</span>
                {savings > 0 ? <span className="rounded-md bg-navy px-1.5 py-0.5 text-[11px] font-extrabold text-white">{savings}% OFF</span> : null}
              </p>
              <p className="mt-1 text-[12.5px] text-steel">
                SKU {variant.sku || "—"} · {variant.qty > 0 ? `In stock (${variant.qty})` : "Out of stock"}
              </p>
            </div>
          ) : null}
          <p className="mt-3 text-sm leading-6">{summary}</p>
          {!custom ? <VariantSelector axes={axes} variants={variants} selected={selected} onSelect={onSelectOption} /> : null}
          {children}
        </div>
      </div>
      {variant && !custom && variant.qty > 0 ? (
        <PdpBuyBar
          key={variant.id}
          variantId={variant.id}
          itemId={line?.itemId}
          qty={line?.qty || 0}
          pricePaise={variant.pricePaise}
          cartTotalPaise={cartTotalPaise}
        />
      ) : variant && !custom ? (
        <div className="cm-pdp-bar no-print fixed inset-x-3 z-30 md:inset-x-auto md:left-1/2 md:w-full md:max-w-3xl md:-translate-x-1/2">
          <p className="rounded-xl bg-white px-4 py-3 text-center text-sm font-extrabold text-steel shadow-[0_8px_24px_rgba(20,32,28,.12)]">Out of stock</p>
        </div>
      ) : null}
    </>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { PdpBuyBar } from "@/components/pdp-bar";
import { PdpGallery } from "@/components/pdp-gallery";
import { VariantSelector } from "@/components/pdp-variants";
import { ProductGroupSelector } from "@/components/variant-selector";
import { PdpTrustStrip } from "@/components/pdp-trust";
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
import type { ProductGroupView } from "@/lib/product-group-view";
import { consistentComparePaise } from "@/lib/mrp-display";
import { formatInr } from "@/lib/money";
import { whatsappHref } from "@/lib/whatsapp";
import { ShadePicker, type SelectedShade } from "@/components/shade-picker";
import type { ShadeCard } from "@/lib/paint-shades";
import type { CityProfile } from "@/lib/city-ui";

export type PdpCartLine = { variantId: number; itemId: number; qty: number; unitPaise: number; shadeCode?: string };

export function PdpInteractive({
  productId,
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
  group,
  shadePicker = "",
  shadeRequired = false,
  shades = [],
  city,
  deliveryMinutes,
  lang = "en",
  whatsapp,
  productUrl,
  children,
}: {
  productId: number;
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
  group: ProductGroupView | null;
  shadePicker?: string;
  shadeRequired?: boolean;
  shades?: ShadeCard[];
  city: CityProfile;
  deliveryMinutes: string;
  lang?: "en" | "hi" | "hinglish";
  whatsapp: string;
  productUrl: string;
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
  const [shade, setShade] = useState<SelectedShade | null>(null);
  const line = variant
    ? cartLines.find((item) => item.variantId === variant.id && (item.shadeCode || "") === (shade?.shadeCode || "")) || (!shadePicker ? cartLineForVariant(cartLines, variant.id) : undefined)
    : undefined;
  const shadePrice = shade?.pricePaise || variant?.pricePaise || 0;
  const needsShade = Boolean(shadePicker && shadeRequired && !shade);
  const displayCompare = variant ? consistentComparePaise(variant.pricePaise, variant.comparePaise) : null;
  const savings = variant ? savingsPercent(variant.pricePaise, variant.comparePaise) : 0;
  const wa = whatsappHref(whatsapp, `${name} ${productUrl}`);
  const optionSummary = group
    ? Object.values(group.members.find((member) => member.productId === productId)?.options || {}).join(" · ")
    : Object.values(selected).filter(Boolean).join(" · ") || variant?.name || name;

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
        <PdpGallery images={gallery} alt={name} index={imageIndex} onIndexChange={setImageIndex} />
        <div>
          <Link href={categorySlug ? `/c/${categorySlug}` : "/"} className="text-sm font-semibold text-navy">
            ← {categoryName || "Shop"}
          </Link>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
            <h1 className="text-[22px] font-extrabold leading-tight md:text-4xl">{name}</h1>
            {wa ? (
              <a href={wa} className="text-sm font-semibold text-navy" data-pdp-whatsapp-title>
                Ask on WhatsApp
              </a>
            ) : null}
          </div>
          {variant && !custom ? (
            <div className="mt-2" data-pdp-price={variant.pricePaise} data-pdp-sku={variant.sku} data-pdp-stock={variant.qty} data-pdp-variant={variant.id}>
              <p className="flex flex-wrap items-baseline gap-2 text-xl font-extrabold">
                {displayCompare && displayCompare > variant.pricePaise ? (
                  <span className="text-sm font-medium text-[#9A9E9B] line-through">{formatInr(displayCompare)}</span>
                ) : null}
                <span>{formatInr(shadePrice)}</span>
                {savings > 0 ? <span className="rounded-md bg-navy px-1.5 py-0.5 text-[11px] font-extrabold text-white">{savings}% OFF</span> : null}
                <span className="text-[12px] font-semibold text-steel">Incl. of all GST</span>
              </p>
              <p className="mt-1 text-[12.5px] text-steel">
                SKU {variant.sku || "—"} · {variant.qty > 0 ? `In stock (${variant.qty})` : "Out of Stock"}
              </p>
            </div>
          ) : null}
          <p className="mt-3 text-sm leading-6">{summary}</p>
          {group ? <ProductGroupSelector group={group} currentProductId={productId} /> : null}
          {!group && !custom && variants.length > 1 ? <VariantSelector axes={axes} variants={variants} selected={selected} onSelect={onSelectOption} /> : null}
          {shadePicker ? <ShadePicker catalog={shadePicker} shades={shades} selected={shade} required={shadeRequired} onSelect={setShade} onClear={() => setShade(null)} /> : null}
          <PdpTrustStrip city={city} deliveryMinutes={deliveryMinutes} lang={lang} />
          {children}
        </div>
      </div>
      {variant && !custom ? (
        <PdpBuyBar
          key={variant.id}
          variantId={variant.id}
          itemId={line?.itemId}
          qty={line?.qty || 0}
          pricePaise={shadePrice}
          cartTotalPaise={cartTotalPaise}
          summary={shade ? `${shade.shadeCode} ${shade.shadeName}` : shadePicker && !shadeRequired ? "Default: White (optional)" : optionSummary}
          outOfStock={variant.qty <= 0}
          shade={shade}
          needsShade={needsShade}
          whatsapp={whatsapp}
          productName={name}
          productUrl={productUrl}
          productId={productId}
          categoryName={categoryName || ""}
        />
      ) : null}
    </>
  );
}

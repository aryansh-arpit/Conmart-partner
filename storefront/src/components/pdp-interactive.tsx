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
import { formatInr } from "@/lib/money";
import { whatsappHref } from "@/lib/whatsapp";
import { ShadePicker, type SelectedShade } from "@/components/shade-picker";
import type { ShadeCard } from "@/lib/paint-shades";
import { useLang } from "@/components/language";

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
  cityName,
  radiusKm,
  deliveryMinutes,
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
  cityName: string;
  radiusKm: number;
  deliveryMinutes: string;
  whatsapp: string;
  productUrl: string;
  children?: ReactNode;
}) {
  const { t } = useLang();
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
            {categoryName ? <>← {categoryName}</> : t("pdp_shop")}
          </Link>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
            <h1 className="text-[22px] font-semibold leading-tight md:text-4xl">{name}</h1>
            {wa ? (
              <a href={wa} className="text-sm font-semibold text-navy" data-pdp-whatsapp-title>
                {t("pdp_whatsapp")}
              </a>
            ) : null}
          </div>
          {variant && !custom ? (
            <div className="mt-2" data-pdp-price={variant.pricePaise} data-pdp-sku={variant.sku} data-pdp-stock={variant.qty} data-pdp-variant={variant.id}>
              <p className="flex flex-wrap items-baseline gap-2 text-xl font-semibold">
                {variant.comparePaise && variant.comparePaise > variant.pricePaise ? (
                  <span className="text-sm font-medium text-[#9A9E9B] line-through">{formatInr(variant.comparePaise)}</span>
                ) : null}
                <span>{formatInr(shadePrice)}</span>
                {savings > 0 ? <span className="rounded-md bg-navy px-1.5 py-0.5 text-[11px] font-semibold text-white">{t("pct_off", { n: savings })}</span> : null}
                <span className="text-[12px] font-semibold text-steel">{t("pdp_gst")}</span>
              </p>
              <p className="mt-1 text-[12.5px] text-steel">
                {t("pdp_sku")} {variant.sku || "—"} · {variant.qty > 0 ? t("pdp_in_stock_n", { n: variant.qty }) : t("out_of_stock_badge")}
              </p>
            </div>
          ) : null}
          <p className="mt-3 text-sm leading-6">{summary}</p>
          {group ? <ProductGroupSelector group={group} currentProductId={productId} /> : null}
          {!group && !custom && variants.length > 1 ? <VariantSelector axes={axes} variants={variants} selected={selected} onSelect={onSelectOption} /> : null}
          {shadePicker ? <ShadePicker catalog={shadePicker} shades={shades} selected={shade} required={shadeRequired} onSelect={setShade} onClear={() => setShade(null)} /> : null}
          <PdpTrustStrip cityName={cityName} radiusKm={radiusKm} deliveryMinutes={deliveryMinutes} />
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
          summary={shade ? `${shade.shadeCode} ${shade.shadeName}` : shadePicker && !shadeRequired ? t("shade_default") : optionSummary}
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

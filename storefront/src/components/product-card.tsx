"use client";

import Link from "next/link";
import { AddStepper } from "@/components/add-stepper";
import { useLang } from "@/components/language";
import { StorefrontImage } from "@/components/storefront-image";
import { formatInr } from "@/lib/money";

export function ProductCard({
  id,
  slug,
  name,
  pricePaise,
  comparePaise,
  image,
  variantId,
  listing,
  qty,
  optionCount,
  shadeRequired,
  cartQty,
  itemId,
  priority,
  categoryName,
}: {
  id?: number;
  slug: string;
  name: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  variantId: number;
  listing?: string;
  qty?: number;
  optionCount?: number;
  shadeRequired?: boolean;
  cartQty: number;
  itemId?: number;
  priority?: boolean;
  categoryName?: string;
}) {
  const { t } = useLang();
  const custom = listing === "custom";
  const outOfStock = !custom && Number(qty ?? 0) <= 0;
  const discount = comparePaise && comparePaise > pricePaise ? Math.round((1 - pricePaise / comparePaise) * 100) : 0;
  const grouped = typeof optionCount === "number" && optionCount > 1;
  return (
    <article className={`cm-card flex flex-col p-2 transition hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(20,32,28,.1)] ${outOfStock ? "opacity-70" : ""}`} data-out-of-stock={outOfStock ? "1" : "0"} data-product-card="1">
      <Link href={`/p/${slug}`} className="relative block overflow-hidden rounded-[10px] bg-white p-2" data-product-photo="1">
        {discount > 0 ? (
          <span className="absolute left-0 top-0 z-10 rounded-br-lg bg-navy px-1.5 py-1 text-[10.5px] font-semibold text-white">{t("pct_off", { n: discount })}</span>
        ) : null}
        {grouped ? (
          <span className="absolute left-0 bottom-0 z-10 rounded-tr-lg bg-navy px-1.5 py-1 text-[10.5px] font-semibold text-white">{t("options_n", { n: optionCount || 0 })}</span>
        ) : null}
        {outOfStock ? (
          <span className="absolute right-0 top-0 z-10 rounded-bl-lg bg-[#6e726f] px-1.5 py-1 text-[10.5px] font-semibold text-white">{t("out_of_stock_badge")}</span>
        ) : null}
        {image ? (
          <StorefrontImage src={image} alt={name} width={360} height={360} sizes="(max-width: 768px) 46vw, 180px" priority={priority} className={`aspect-square w-full object-contain ${outOfStock ? "opacity-60" : ""}`} />
        ) : (
          <div className="grid aspect-square place-items-center text-2xl font-semibold text-navy/30">C</div>
        )}
      </Link>
      <Link href={`/p/${slug}`} className="mt-2 line-clamp-2 min-h-9 px-1 text-[13px] font-semibold leading-[18px]" data-product-title="1">{name}</Link>
      <div className="mt-auto flex items-end justify-between gap-2 px-1 pb-1 pt-2" data-product-meta="1">
        <div>
          <p className="text-[15px] font-semibold">{custom || grouped ? t("from_price", { price: formatInr(pricePaise) }) : formatInr(pricePaise)}</p>
          {discount > 0 && comparePaise ? <p className="text-xs text-[#9A9E9B] line-through">{formatInr(comparePaise)}</p> : null}
        </div>
        {custom ? (
          <Link href={`/p/${slug}`} className="grid h-[34px] min-w-[72px] place-items-center rounded-[9px] border-[1.5px] border-coral text-[13px] font-semibold uppercase tracking-wide text-coral-dk">{t("view")}</Link>
        ) : outOfStock ? (
          <button type="button" disabled className="grid h-[34px] min-w-[72px] place-items-center rounded-[9px] border border-line px-2 text-[11px] font-semibold uppercase tracking-wide text-steel">{t("out_of_stock_badge")}</button>
        ) : shadeRequired ? (
          <Link href={`/p/${slug}`} className="grid h-[34px] min-w-[72px] place-items-center rounded-[9px] border-[1.5px] border-coral text-[13px] font-semibold uppercase tracking-wide text-coral-dk">{t("view")}</Link>
        ) : (
          <AddStepper variantId={variantId} itemId={itemId} initialQty={cartQty} analytics={id ? { id: String(id), name, pricePaise, category: categoryName } : undefined} />
        )}
      </div>
    </article>
  );
}

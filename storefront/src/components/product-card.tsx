import Link from "next/link";
import { AddStepper } from "@/components/add-stepper";
import { StorefrontImage } from "@/components/storefront-image";
import { cardNeedsChoice } from "@/lib/card-choice";
import { consistentComparePaise, discountPercent } from "@/lib/mrp-display";
import { formatInr } from "@/lib/money";
import { imageSrcSet, PLACEHOLDER_PATH } from "@/lib/image-renditions";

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
  variantCount,
  brand,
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
  variantCount?: number;
  brand?: string;
  cartQty: number;
  itemId?: number;
  priority?: boolean;
  categoryName?: string;
}) {
  const custom = listing === "custom";
  const outOfStock = !custom && Number(qty ?? 0) <= 0;
  const displayCompare = consistentComparePaise(pricePaise, comparePaise);
  const discount = discountPercent(pricePaise, comparePaise);
  const grouped = typeof optionCount === "number" && optionCount > 1;
  const needsChoice = cardNeedsChoice({ listing, shadeRequired, optionCount, variantCount, name, brand });
  return (
    <article className={`cm-card flex flex-col p-2 transition hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(20,32,28,.1)] ${outOfStock ? "opacity-70" : ""}`} data-out-of-stock={outOfStock ? "1" : "0"} data-product-card="1">
      <Link href={`/p/${slug}`} className="relative block overflow-hidden rounded-[10px] bg-white p-2" data-product-photo="1">
        {discount > 0 ? (
          <span className="absolute left-0 top-0 z-10 rounded-br-lg bg-navy px-1.5 py-1 text-[10.5px] font-extrabold text-white">{discount}% OFF</span>
        ) : null}
        {grouped ? (
          <span className="absolute left-0 bottom-0 z-10 rounded-tr-lg bg-navy px-1.5 py-1 text-[10.5px] font-extrabold text-white">{optionCount} options</span>
        ) : null}
        {outOfStock ? (
          <span className="absolute right-0 top-0 z-10 rounded-bl-lg bg-[#6e726f] px-1.5 py-1 text-[10.5px] font-extrabold text-white">Out of Stock</span>
        ) : null}
        <StorefrontImage src={image || PLACEHOLDER_PATH} alt={name} width={360} height={360} sizes="(max-width: 768px) 46vw, 180px" priority={priority} srcSet={imageSrcSet(image)} className={`aspect-square w-full object-contain ${outOfStock ? "opacity-60" : ""}`} />
      </Link>
      <Link href={`/p/${slug}`} className="mt-2 line-clamp-2 min-h-9 px-1 text-[13px] font-semibold leading-[18px]" data-product-title="1">{name}</Link>
      <div className="mt-auto flex items-end justify-between gap-2 px-1 pb-1 pt-2" data-product-meta="1">
        <div>
          <p className="text-[15px] font-extrabold">{custom || grouped ? `From ${formatInr(pricePaise)}` : formatInr(pricePaise)}</p>
          {discount > 0 && displayCompare ? <p className="text-xs text-[#9A9E9B] line-through">{formatInr(displayCompare)}</p> : null}
        </div>
        {custom || needsChoice ? (
          <Link href={`/p/${slug}`} className="grid h-[34px] min-w-[72px] place-items-center rounded-[9px] border-[1.5px] border-coral text-[13px] font-extrabold uppercase tracking-wide text-coral-dk">View</Link>
        ) : outOfStock ? (
          <button type="button" disabled className="grid h-[34px] min-w-[72px] place-items-center rounded-[9px] border border-line px-2 text-[11px] font-extrabold uppercase tracking-wide text-steel">Out of Stock</button>
        ) : (
          <AddStepper variantId={variantId} itemId={itemId} initialQty={cartQty} analytics={id ? { id: String(id), name, pricePaise, category: categoryName } : undefined} />
        )}
      </div>
    </article>
  );
}

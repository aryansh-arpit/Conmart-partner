import { Tx } from "@/components/language";
import { ProductCard } from "@/components/product-card";
import { displayRelatedReason } from "@/lib/i18n/status";
import { readShopLang } from "@/lib/lang-cookie";
import { relatedProducts, type CartLine } from "@/lib/read";

export function RelatedProductsSkeleton() {
  return (
    <section className="mt-8" aria-hidden="true" data-pdp-related-skeleton="">
      <div className="h-5 w-52 animate-pulse rounded bg-[#eef0ee]" />
      <div className="mt-2 h-3 w-56 animate-pulse rounded bg-[#eef0ee]" />
      <div className="mt-3 flex gap-2.5 overflow-hidden pb-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="w-[148px] shrink-0">
            <div className="cm-card animate-pulse p-2">
              <div className="aspect-square rounded-[10px] bg-[#eef0ee]" />
              <div className="mt-2 h-4 rounded bg-[#eef0ee]" />
              <div className="mt-2 h-4 w-2/3 rounded bg-[#eef0ee]" />
            </div>
            <div className="mx-1 mt-1 h-3 animate-pulse rounded bg-[#eef0ee]" />
          </div>
        ))}
      </div>
    </section>
  );
}

export async function FrequentlyUsedWith({
  cityId,
  productId,
  categoryName,
  name,
  brand,
  lines,
}: {
  cityId: number;
  productId: number;
  categoryName: string;
  name: string;
  brand: string;
  lines: Pick<CartLine, "variantId" | "itemId" | "qty">[];
}) {
  // Yield so the product shell and option controls can stream before recommendations.
  await Promise.resolve();
  const related = relatedProducts({ cityId, productId, categoryName, name, brand });
  const lang = await readShopLang();
  if (!related.length) return null;
  return (
    <section className="mt-8" data-pdp-related="">
      <h2 className="text-base font-semibold"><Tx k="pdp_related" /></h2>
      <p className="text-[12.5px] text-navy"><Tx k="pdp_related_sub" /></p>
      <div className="mt-3 flex gap-2.5 overflow-x-auto pb-2">
        {related.map((item) => (
          <div key={item.id} className="w-[148px] shrink-0">
            <ProductCard {...item} cartQty={lines.find((lineItem) => lineItem.variantId === item.variantId)?.qty || 0} itemId={lines.find((lineItem) => lineItem.variantId === item.variantId)?.itemId} />
            <p className="px-1 pt-1 text-[11.5px] text-steel">{displayRelatedReason(lang, item.reason)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

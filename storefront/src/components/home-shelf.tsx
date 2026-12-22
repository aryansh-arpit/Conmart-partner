import Link from "next/link";
import { Tx } from "@/components/language";
import { ProductCard } from "@/components/product-card";
import type { ListingItem } from "@/lib/listing";

export function HomeShelf({
  title,
  href,
  products,
  cart,
  priority,
  layout = "shelf",
  testId,
}: {
  title: React.ReactNode;
  href: string;
  products: ListingItem[];
  cart: Map<number, { qty: number; itemId: number }>;
  priority?: boolean;
  layout?: "shelf" | "grid";
  testId: string;
}) {
  if (!products.length) return null;
  return (
    <section className="mt-5" data-home-shelf={testId}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="text-lg font-semibold md:text-xl">{title}</h2>
        <Link href={href} className="shrink-0 text-sm font-medium text-coral-dk"><Tx k="view_all" /></Link>
      </div>
      <div className={layout === "grid" ? "cm-product-grid" : "cm-home-shelf"}>
        {products.map((product, index) => (
          <ProductCard
            key={product.id}
            {...product}
            priority={Boolean(priority) && index < 2}
            cartQty={cart.get(product.variantId)?.qty || 0}
            itemId={cart.get(product.variantId)?.itemId}
          />
        ))}
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { ProductCard } from "@/components/product-card";
import { listingCardsFromIndex, peekSearchIndex, preloadSearchIndex, subscribeSearchIndex } from "@/lib/search-index-client";
import { captureLandingIntent, readIntent, recommendFromCatalog, type IntentSnapshot, type ViewedProduct } from "@/lib/intent";
import type { SearchIndexPayload } from "@/lib/search-index-query";

type CartLine = { variantId: number; qty: number; itemId: number };

export function GrowthShelves({ citySlug, cart }: { citySlug: string; cart: CartLine[] }) {
  const [snapshot, setSnapshot] = useState<IntentSnapshot | null>(null);
  const [index, setIndex] = useState<SearchIndexPayload | null>(null);

  useEffect(() => {
    captureLandingIntent(window.location.search);
    setSnapshot(readIntent());
  }, []);

  useEffect(() => {
    const slug = citySlug || "lucknow";
    setIndex(peekSearchIndex(slug));
    const unsubscribe = subscribeSearchIndex(slug, setIndex);
    void preloadSearchIndex(slug).then((loaded) => {
      if (loaded) setIndex(loaded);
    });
    return unsubscribe;
  }, [citySlug]);

  if (!snapshot) return null;
  const cartMap = Object.fromEntries(cart.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]));
  const recommended = index ? recommendFromCatalog(index, snapshot, 8) : null;
  const recommendedCards = recommended && index ? listingCardsFromIndex(index, recommended.focus.query, "").products.slice(0, 8) : [];
  const recent = snapshot.products.slice(0, 8);
  if (!recommendedCards.length && !recent.length) return null;

  return (
    <div className="mt-2" data-growth-shelves="1">
      {recommended && recommendedCards.length ? (
        <section aria-label="Recommended for You" data-growth-recommended="1">
          <h2 className="text-base font-extrabold leading-tight md:text-lg">Recommended for You</h2>
          <p className="mt-0.5 text-[12.5px] font-semibold leading-4 text-navy" data-growth-subtitle="1">{recommended.focus.subtitle}</p>
          <div className="cm-growth-shelf mt-2">
            {recommendedCards.map((product) => (
              <ProductCard key={product.id} {...product} cartQty={cartMap[product.variantId]?.qty || 0} itemId={cartMap[product.variantId]?.itemId} />
            ))}
          </div>
        </section>
      ) : null}
      {recent.length ? (
        <section className={recommendedCards.length ? "mt-4" : ""} aria-label="Recently Viewed" data-growth-recent="1">
          <h2 className="text-base font-extrabold leading-tight md:text-lg">Recently Viewed</h2>
          <div className="cm-growth-shelf mt-2">
            {recent.map((product) => (
              <ProductCard key={product.id} {...recentCard(product, cartMap)} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function recentCard(product: ViewedProduct, cart: Record<number, { qty: number; itemId: number }>) {
  const line = cart[product.variantId];
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    pricePaise: product.pricePaise,
    comparePaise: product.comparePaise,
    image: product.image,
    variantId: product.variantId,
    listing: product.listing,
    qty: product.qty,
    cartQty: line?.qty || 0,
    itemId: line?.itemId,
    categoryName: product.categoryName,
  };
}

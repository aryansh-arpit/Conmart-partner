"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ProductCard } from "@/components/product-card";
import { useLang } from "@/components/language";
import { listingCardsFromIndex, peekSearchIndex, preloadSearchIndex, subscribeSearchIndex } from "@/lib/search-index-client";
import { captureLandingIntent, readIntent, recommendFromCatalog, type IntentSnapshot, type ViewedProduct } from "@/lib/intent";
import { GROWTH_SHELF_LIMIT, takeGrowthShelfItems } from "@/lib/growth-shelf";
import type { SearchIndexPayload } from "@/lib/search-index-query";

type CartLine = { variantId: number; qty: number; itemId: number };

export function GrowthShelves({ citySlug, cart }: { citySlug: string; cart: CartLine[] }) {
  const { t } = useLang();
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
  const recommended = index ? recommendFromCatalog(index, snapshot, GROWTH_SHELF_LIMIT) : null;
  const recommendedCards = recommended && index
    ? takeGrowthShelfItems(listingCardsFromIndex(index, recommended.focus.query, "").products, GROWTH_SHELF_LIMIT)
    : [];
  const recent = takeGrowthShelfItems(snapshot.products, GROWTH_SHELF_LIMIT);
  if (!recommendedCards.length && !recent.length) return null;

  return (
    <div className="mt-1.5 min-w-0 max-w-full" data-growth-shelves="1">
      {recommended && recommendedCards.length ? (
        <section aria-label={t("recommended")} data-growth-recommended="1">
          <h2 className="text-[13px] font-semibold leading-tight md:text-[15px]">{t("recommended")}</h2>
          <p className="mt-0.5 text-[11.5px] font-semibold leading-4 text-navy" data-growth-subtitle="1">{recommended.focus.subtitle}</p>
          <GrowthShelfRow label={t("recommended")}>
            {recommendedCards.map((product) => (
              <ProductCard key={product.id} {...product} cartQty={cartMap[product.variantId]?.qty || 0} itemId={cartMap[product.variantId]?.itemId} />
            ))}
          </GrowthShelfRow>
        </section>
      ) : null}
      {recent.length ? (
        <section className={recommendedCards.length ? "mt-2.5" : ""} aria-label={t("recently_viewed")} data-growth-recent="1">
          <h2 className="text-[13px] font-semibold leading-tight md:text-[15px]">{t("recently_viewed")}</h2>
          <GrowthShelfRow label={t("recently_viewed")}>
            {recent.map((product) => (
              <ProductCard key={product.id} {...recentCard(product, cartMap)} />
            ))}
          </GrowthShelfRow>
        </section>
      ) : null}
    </div>
  );
}

function GrowthShelfRow({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useLang();
  const scroller = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setCanLeft(el.scrollLeft > 4);
      setCanRight(max - el.scrollLeft > 4);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [children]);

  const scrollByDir = (direction: -1 | 1) => {
    const el = scroller.current;
    if (!el) return;
    const delta = Math.max(160, Math.round(el.clientWidth * 0.8)) * direction;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      scrollByDir(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      scrollByDir(-1);
    }
  };

  return (
    <div className="relative mt-1.5 flex min-w-0 max-w-full items-center gap-1">
      {canLeft ? (
        <button
          type="button"
          data-growth-arrow="left"
          aria-label={t("scroll_left", { label })}
          className="absolute left-0 z-10 hidden h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-white text-base leading-none text-navy shadow-sm md:grid"
          onClick={() => scrollByDir(-1)}
        >
          ‹
        </button>
      ) : null}
      <div
        ref={scroller}
        className="cm-growth-shelf min-w-0 flex-1"
        tabIndex={0}
        role="region"
        aria-label={t("shelf_products", { label })}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      {canRight ? (
        <button
          type="button"
          data-growth-arrow="right"
          aria-label={t("scroll_right", { label })}
          className="absolute right-0 z-10 hidden h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-white text-base leading-none text-navy shadow-sm md:grid"
          onClick={() => scrollByDir(1)}
        >
          ›
        </button>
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

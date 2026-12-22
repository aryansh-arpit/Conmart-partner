"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/components/language";
import { InfiniteProductGrid } from "@/components/infinite-product-grid";
import { listingFeedHref, listingRequestUrl, parseListingPayload, type ListingCard } from "@/lib/infinite-scroll";
import type { ListingQuery } from "@/lib/listing";
import { categoryListingFromIndex, listingCardsFromIndex, peekSearchIndex, preloadSearchIndex } from "@/lib/search-index-client";

type LiveDetail = { q?: string; grid?: { products: ListingCard[]; total: number } | null };

export function CategoryLiveResults({
  slug,
  citySlug,
  query,
  initialProducts,
  initialTotal,
}: {
  slug: string;
  citySlug: string;
  query: ListingQuery;
  initialProducts: ListingCard[];
  initialTotal: number;
}) {
  const { t } = useLang();
  const [q, setQ] = useState(query.q);
  const [products, setProducts] = useState(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const feedHref = listingFeedHref({
    scope: "category",
    slug,
    city: citySlug,
    query: { ...query, q },
  });
  const gridKey = `${feedHref}|${total}|${products.map((product) => product.id).join(",")}`;

  useEffect(() => {
    setQ(query.q);
    setProducts(initialProducts);
    setTotal(initialTotal);
  }, [query.q, initialProducts, initialTotal]);

  useEffect(() => {
    void preloadSearchIndex(citySlug);
  }, [citySlug]);

  useEffect(() => {
    function onTyped(event: Event) {
      const detail = (event as CustomEvent<LiveDetail | string>).detail;
      if (typeof detail === "string") {
        setQ(detail);
        return;
      }
      if (!detail || typeof detail !== "object") return;
      const next = typeof detail.q === "string" ? detail.q : "";
      setQ(next);
      if (detail.grid) {
        setProducts(detail.grid.products);
        setTotal(detail.grid.total);
        window.dispatchEvent(new CustomEvent("conmart:category-count", { detail: detail.grid.total }));
        return;
      }
      const index = peekSearchIndex(citySlug);
      if (index) {
        const grid = next ? listingCardsFromIndex(index, next, slug) : categoryListingFromIndex(index, slug);
        setProducts(grid.products);
        setTotal(grid.total);
        window.dispatchEvent(new CustomEvent("conmart:category-count", { detail: grid.total }));
      }
    }
    window.addEventListener("conmart:category-q", onTyped);
    return () => window.removeEventListener("conmart:category-q", onTyped);
  }, [citySlug, slug]);

  useEffect(() => {
    if (q === query.q) return;
    const index = peekSearchIndex(citySlug);
    if (index) {
      const grid = q ? listingCardsFromIndex(index, q, slug) : categoryListingFromIndex(index, slug);
      setProducts(grid.products);
      setTotal(grid.total);
      window.dispatchEvent(new CustomEvent("conmart:category-count", { detail: grid.total }));
      return;
    }
    const controller = new AbortController();
    const href = listingFeedHref({ scope: "category", slug, city: citySlug, query: { ...query, q, page: 1 } });
    fetch(listingRequestUrl(href, 1), { signal: controller.signal, headers: { accept: "application/json" }, cache: "no-store" })
      .then((response) => response.json())
      .then((body: unknown) => {
        const payload = parseListingPayload(body);
        if (!payload) return;
        setProducts(payload.products);
        setTotal(payload.total);
        window.dispatchEvent(new CustomEvent("conmart:category-count", { detail: payload.total }));
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, [q, query, slug, citySlug]);

  if (!products.length) return <p className="text-steel">{q ? t("cat_empty_q", { q }) : t("nothing_filters")}</p>;
  return (
    <div data-category-search-results={q ? "1" : undefined}>
      <InfiniteProductGrid key={gridKey} initialProducts={products} total={total} feedHref={feedHref} />
    </div>
  );
}

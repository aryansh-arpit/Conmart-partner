"use client";

import { useEffect, useState } from "react";
import { InfiniteProductGrid } from "@/components/infinite-product-grid";
import { listingFeedHref, listingRequestUrl, parseListingPayload, type ListingCard } from "@/lib/infinite-scroll";
import type { ListingQuery } from "@/lib/listing";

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
    function onTyped(event: Event) {
      const next = (event as CustomEvent<string>).detail;
      if (typeof next === "string") setQ(next);
    }
    window.addEventListener("conmart:category-q", onTyped);
    return () => window.removeEventListener("conmart:category-q", onTyped);
  }, []);

  useEffect(() => {
    if (q === query.q) return;
    const controller = new AbortController();
    const href = listingFeedHref({ scope: "category", slug, city: citySlug, query: { ...query, q, page: 1 } });
    fetch(listingRequestUrl(href, 1), { signal: controller.signal, headers: { accept: "application/json" }, cache: "no-store" })
      .then((response) => response.json())
      .then((body: unknown) => {
        const payload = parseListingPayload(body);
        if (!payload) return;
        setProducts(payload.products);
        setTotal(payload.total);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, [q, query, slug, citySlug]);

  if (!products.length) return <p className="text-steel">{q ? `Nothing in this category matches “${q}”.` : "Nothing matches these filters."}</p>;
  return <InfiniteProductGrid key={gridKey} initialProducts={products} total={total} feedHref={feedHref} />;
}

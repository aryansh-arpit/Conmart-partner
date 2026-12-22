"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ProductCard } from "@/components/product-card";
import { useLang } from "@/components/language";
import {
  INFINITE_SCROLL_ROOT_MARGIN,
  acceptFetchedPage,
  applyListingReset,
  beginListingFetch,
  listingRequestUrl,
  mergeListingPage,
  parseListingPayload,
  type ListingCard,
  type ListingPhase,
} from "@/lib/infinite-scroll";

const SKELETONS = 4;

export function InfiniteProductGrid({
  initialProducts,
  total,
  feedHref,
}: {
  initialProducts: ListingCard[];
  total: number;
  feedHref: string;
}) {
  const { t } = useLang();
  const initial = applyListingReset(initialProducts, total);
  const [feed, setFeed] = useState(feedHref);
  const [products, setProducts] = useState(initial.items);
  const [phase, setPhase] = useState<ListingPhase>(initial.phase);
  const productsRef = useRef(products);
  const pageRef = useRef(initial.page);
  const phaseRef = useRef(phase);
  const generation = useRef(0);
  const flight = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  productsRef.current = products;
  phaseRef.current = phase;

  if (feed !== feedHref) {
    const reset = applyListingReset(initialProducts, total);
    generation.current += 1;
    flight.current = 0;
    pageRef.current = reset.page;
    productsRef.current = reset.items;
    phaseRef.current = reset.phase;
    setFeed(feedHref);
    setProducts(reset.items);
    setPhase(reset.phase);
  }

  const loadNext = useCallback(async () => {
    if (!beginListingFetch({ inFlight: flight.current !== 0, phase: phaseRef.current })) return;
    const requestedPage = pageRef.current + 1;
    const ticket = flight.current + 1;
    flight.current = ticket;
    const requestGeneration = generation.current;
    const controller = new AbortController();
    abortRef.current = controller;
    phaseRef.current = "loading";
    setPhase("loading");
    try {
      const response = await fetch(listingRequestUrl(feedHref, requestedPage), {
        signal: controller.signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const payload = parseListingPayload(await response.json());
      if (controller.signal.aborted) return;
      if (!response.ok || !payload) throw new Error("listing");
      if (!acceptFetchedPage({
        requestedPage,
        receivedPage: payload.page,
        generation: requestGeneration,
        activeGeneration: generation.current,
      })) {
        if (requestGeneration !== generation.current) return;
        phaseRef.current = "error";
        setPhase("error");
        return;
      }
      const merged = mergeListingPage(productsRef.current, payload.products, payload);
      productsRef.current = merged.items;
      pageRef.current = merged.page;
      phaseRef.current = merged.done ? "done" : "idle";
      setProducts(merged.items);
      setPhase(phaseRef.current);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      if (requestGeneration !== generation.current) return;
      phaseRef.current = "error";
      setPhase("error");
    } finally {
      if (flight.current === ticket) flight.current = 0;
    }
  }, [feedHref]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      flight.current = 0;
    };
  }, [feedHref]);

  useEffect(() => {
    if (phase !== "idle") return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void loadNext();
      },
      { root: null, rootMargin: INFINITE_SCROLL_ROOT_MARGIN, threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [phase, feedHref, loadNext]);

  if (!products.length && phase !== "loading") return null;

  return (
    <div className="space-y-3">
      <div className="cm-product-grid" aria-busy={phase === "loading"}>
        {products.map((product, index) => (
          <ProductCard
            key={product.id}
            slug={product.slug}
            name={product.name}
            pricePaise={product.pricePaise}
            comparePaise={product.comparePaise}
            image={product.image}
            variantId={product.variantId}
            listing={product.listing}
            qty={product.qty}
            optionCount={product.optionCount}
            shadeRequired={product.shadeRequired}
            priority={index < 2}
            cartQty={product.cartQty}
            itemId={product.itemId}
          />
        ))}
        {phase === "loading" ? <SkeletonCards /> : null}
      </div>
      {phase !== "done" ? <div ref={sentinelRef} className="h-px w-full" aria-hidden /> : null}
      {phase === "loading" || phase === "error" ? (
        <div className="flex justify-center py-2" role="status" aria-live="polite">
          {phase === "loading" ? <p className="text-xs text-steel">{t("load_more")}</p> : null}
          {phase === "error" ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-steel">{t("load_more_fail")}</p>
              <button type="button" onClick={() => void loadNext()} className="h-11 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-navy">
                {t("retry")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SkeletonCards() {
  return (
    <>
      {Array.from({ length: SKELETONS }, (_, index) => (
        <div key={index} className="cm-card animate-pulse p-2" aria-hidden>
          <div className="aspect-square rounded-[10px] bg-[#eef0ee]" />
          <div className="mt-2 h-4 rounded bg-[#eef0ee]" />
          <div className="mt-2 h-4 w-2/3 rounded bg-[#eef0ee]" />
        </div>
      ))}
    </>
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

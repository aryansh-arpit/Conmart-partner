"use client";

import { useEffect, useRef, useState } from "react";
import type { HomeBanner, HomeOffer } from "@/lib/home-feed";
import { bannerImageAlt } from "@/lib/seo";

const SWIPE_PX = 36;

export function BannerCarousel({ banners }: { banners: HomeBanner[] }) {
  const [index, setIndex] = useState(0);
  const count = banners.length;
  const startX = useRef<number | null>(null);
  const swiped = useRef(false);
  useEffect(() => {
    if (count < 2) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % count), 5500);
    return () => window.clearInterval(timer);
  }, [count]);
  if (!count) return null;
  const banner = banners[Math.min(index, count - 1)];
  const go = (next: number) => setIndex((next + count) % count);
  const swipeStart = (clientX: number) => {
    startX.current = clientX;
    swiped.current = false;
  };
  const swipeEnd = (clientX: number) => {
    if (startX.current == null || count < 2) return;
    const delta = clientX - startX.current;
    startX.current = null;
    if (Math.abs(delta) < SWIPE_PX) return;
    swiped.current = true;
    go(delta < 0 ? index + 1 : index - 1);
  };
  return (
    <div
      className="relative overflow-hidden rounded-[18px] bg-navy text-white shadow-[0_6px_22px_rgba(20,32,28,.1)]"
      aria-roledescription="carousel"
      aria-label="Featured offers"
      onPointerDown={(event) => swipeStart(event.clientX)}
      onPointerUp={(event) => swipeEnd(event.clientX)}
      onPointerCancel={() => {
        startX.current = null;
      }}
    >
      <a
        href={banner.ctaLink || "/"}
        className="relative block"
        onClick={(event) => {
          if (!swiped.current) return;
          event.preventDefault();
          swiped.current = false;
        }}
      >
        {banner.imageUrl ? (
          <img
            src={banner.imageUrl}
            alt={bannerImageAlt(banner)}
            width={1280}
            height={720}
            loading={index === 0 ? "eager" : "lazy"}
            fetchPriority={index === 0 ? "high" : "low"}
            decoding="async"
            draggable={false}
            className="aspect-[16/9] w-full object-cover md:aspect-[2.4/1] md:max-h-[340px]"
          />
        ) : (
          <div className="aspect-[16/9] w-full bg-[linear-gradient(145deg,#14302c,#0F6B68)] md:aspect-[2.4/1] md:max-h-[340px]" />
        )}
        {/* Designed image banners carry their own text; only draw the caption overlay when there is no image or a CTA label. */}
        {banner.imageUrl && !banner.ctaLabel ? null : (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 pb-8">
            <p className="text-lg font-extrabold leading-tight">{banner.title}</p>
            {banner.subtitle ? <p className="mt-1 text-sm text-white/90">{banner.subtitle}</p> : null}
            {banner.ctaLabel ? <span className="mt-2 inline-flex rounded-full bg-amber px-3 py-1 text-sm font-bold text-navy">{banner.ctaLabel}</span> : null}
          </div>
        )}
      </a>
      {count > 1 ? (
        <>
          <button type="button" aria-label="Previous banner" onClick={() => go(index - 1)} className="absolute left-1 top-1/2 hidden h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-base font-bold text-navy shadow md:grid">‹</button>
          <button type="button" aria-label="Next banner" onClick={() => go(index + 1)} className="absolute right-1 top-1/2 hidden h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-base font-bold text-navy shadow md:grid">›</button>
          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
            <div className="pointer-events-auto flex gap-1.5 rounded-full bg-black/35 px-2 py-1">
              {banners.map((item, itemIndex) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Show banner ${itemIndex + 1}`}
                  aria-current={itemIndex === index}
                  onClick={() => setIndex(itemIndex)}
                  className={`h-2 rounded-full ${itemIndex === index ? "w-5 bg-white" : "w-2 bg-white/70"}`}
                />
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function OffersStrip({ offers }: { offers: HomeOffer[] }) {
  if (!offers.length) return null;
  return (
    <div className="mt-3 flex gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Offers">
      {offers.map((offer) => (
        <article key={offer.code} className="min-w-[220px] shrink-0 rounded-2xl border border-line bg-white p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-coral-dk">{offer.code}</p>
          <p className="mt-1 font-extrabold text-navy">{offer.title}</p>
          {offer.description ? <p className="mt-1 text-sm text-steel">{offer.description}</p> : null}
        </article>
      ))}
    </div>
  );
}

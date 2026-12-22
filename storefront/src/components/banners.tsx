"use client";

import { useEffect, useState } from "react";
import type { HomeBanner, HomeOffer } from "@/lib/home-feed";
import { bannerImageAlt } from "@/lib/seo";
import { useLang } from "@/components/language";
import { displaySeededBanner } from "@/lib/i18n/status";

export function BannerCarousel({ banners }: { banners: HomeBanner[] }) {
  const { t, lang } = useLang();
  const [index, setIndex] = useState(0);
  const count = banners.length;
  useEffect(() => {
    if (count < 2) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % count), 5500);
    return () => window.clearInterval(timer);
  }, [count]);
  if (!count) return null;
  const banner = banners[Math.min(index, count - 1)];
  const go = (next: number) => setIndex((next + count) % count);
  return (
    <div className="relative overflow-hidden rounded-[18px] bg-navy text-white shadow-[0_6px_22px_rgba(20,32,28,.1)]" aria-roledescription="carousel" aria-label={t("banner_featured")}>
      <a href={banner.ctaLink || "/"} className="relative block">
        {banner.imageUrl ? (
          <img
            src={banner.imageUrl}
            alt={bannerImageAlt(banner)}
            width={1280}
            height={720}
            loading={index === 0 ? "eager" : "lazy"}
            fetchPriority={index === 0 ? "high" : "low"}
            decoding="async"
            className="aspect-[16/9] w-full object-cover md:aspect-[2.4/1] md:max-h-[340px]"
          />
        ) : (
          <div className="aspect-[16/9] w-full bg-[linear-gradient(145deg,#14302c,#0F6B68)] md:aspect-[2.4/1] md:max-h-[340px]" />
        )}
        {/* Designed image banners carry their own text; only draw the caption overlay when there is no image or a CTA label. */}
        {banner.imageUrl && !banner.ctaLabel ? null : (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4">
            <p className="text-lg font-semibold leading-tight">{displaySeededBanner(lang, banner.title)}</p>
            {banner.subtitle ? <p className="mt-1 text-sm text-white/90">{displaySeededBanner(lang, banner.subtitle)}</p> : null}
            {banner.ctaLabel ? <span className="mt-2 inline-flex rounded-full bg-coral-dk px-3 py-1 text-sm font-medium text-white">{banner.ctaLabel}</span> : null}
          </div>
        )}
      </a>
      {count > 1 ? (
        <>
          <button type="button" aria-label={t("banner_prev")} onClick={() => go(index - 1)} className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-lg font-medium text-navy shadow">‹</button>
          <button type="button" aria-label={t("banner_next")} onClick={() => go(index + 1)} className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-lg font-medium text-navy shadow">›</button>
          <div className="absolute inset-x-0 bottom-2 flex justify-center">
            <div className="flex gap-1.5 rounded-full bg-black/35 px-2 py-1">
              {banners.map((item, itemIndex) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={t("banner_show", { n: itemIndex + 1 })}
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
  const { t } = useLang();
  if (!offers.length) return null;
  return (
    <div className="mt-3 flex gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={t("offers_label")}>
      {offers.map((offer) => (
        <article key={offer.code} className="min-w-[220px] shrink-0 rounded-2xl border border-line bg-white p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-coral-dk">{offer.code}</p>
          <p className="mt-1 font-semibold text-navy">{offer.title}</p>
          {offer.description ? <p className="mt-1 text-sm text-steel">{offer.description}</p> : null}
        </article>
      ))}
    </div>
  );
}

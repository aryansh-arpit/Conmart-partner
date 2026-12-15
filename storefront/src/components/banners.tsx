import type { HomeBanner, HomeOffer } from "@/lib/home-feed";

export function BannerCarousel({ banners }: { banners: HomeBanner[] }) {
  if (!banners.length) return null;
  return (
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-roledescription="carousel">
      {banners.map((banner, index) => (
        <a key={banner.id} href={banner.ctaLink || "/"} className="relative block w-full shrink-0 snap-center overflow-hidden rounded-[18px] bg-navy text-white shadow-[0_6px_22px_rgba(20,32,28,.1)]">
          {banner.imageUrl ? (
            <img
              src={banner.imageUrl}
              alt=""
              width={1280}
              height={720}
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "low"}
              decoding="async"
              className="aspect-video w-full object-cover"
            />
          ) : (
            <div className="aspect-video w-full bg-[linear-gradient(145deg,#14302c,#0F6B68)]" />
          )}
          {/* Designed image banners carry their own text; only draw the caption overlay when there is no image or a CTA label. */}
          {banner.imageUrl && !banner.ctaLabel ? null : (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4">
            <p className="text-lg font-extrabold leading-tight">{banner.title}</p>
            {banner.subtitle ? <p className="mt-1 text-sm text-white/90">{banner.subtitle}</p> : null}
            {banner.ctaLabel ? <span className="mt-2 inline-flex rounded-full bg-amber px-3 py-1 text-sm font-bold text-navy">{banner.ctaLabel}</span> : null}
          </div>
          )}
        </a>
      ))}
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

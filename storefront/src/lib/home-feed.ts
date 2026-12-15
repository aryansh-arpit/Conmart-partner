import { absoluteSiteUrl } from "./site-url";
import { getSqlite, nowIso } from "./db";

export type HomeBanner = {
  id: number;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaLabel: string;
  ctaLink: string;
  startsAt: string | null;
  endsAt: string | null;
};

export type HomeOffer = {
  code: string;
  title: string;
  description: string;
  discountType: string;
  value: number;
  minOrder: number;
  endsAt: string | null;
};

export type HomePlatform = "web" | "app";

type BannerRow = {
  id: number;
  title: string;
  subtitle: string;
  image_url: string | null;
  href: string;
  cta_label: string;
  platform: string;
  starts_at: string | null;
  ends_at: string | null;
  city_id: number | null;
  city_slugs: string;
  active: number;
  sort_order: number;
};

type OfferRow = {
  code: string;
  type: string;
  value: number;
  min_order_paise: number;
  display_title: string;
  description: string;
  ends_at: string | null;
  starts_at: string | null;
  city_id: number | null;
  city_slugs: string;
  active: number;
  show_on_home: number;
};

function inWindow(startsAt: string | null, endsAt: string | null, now: string): boolean {
  if (startsAt && startsAt > now) return false;
  if (endsAt && endsAt < now) return false;
  return true;
}

function cityVisible(cityId: number | null, citySlugs: string, slug: string, id: number): boolean {
  const slugs = citySlugs
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (slugs.length) return slugs.includes(slug);
  if (cityId) return cityId === id;
  return true;
}

function platformVisible(platform: string, target: HomePlatform): boolean {
  const value = platform || "both";
  return value === "both" || value === target;
}

export function homePayload(citySlug: string, platform: HomePlatform, absolute = false): { banners: HomeBanner[]; offers: HomeOffer[] } {
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id, slug FROM cities WHERE slug = ?").get(citySlug) as { id: number; slug: string } | undefined;
  if (!city) return { banners: [], offers: [] };
  const now = nowIso();
  const banners = (sqlite.prepare("SELECT * FROM banners ORDER BY sort_order, id").all() as BannerRow[])
    .filter((row) => row.active && platformVisible(row.platform, platform) && cityVisible(row.city_id, row.city_slugs || "", city.slug, city.id) && inWindow(row.starts_at, row.ends_at, now))
    .map((row) => {
      const image = row.image_url || "";
      return {
        id: row.id,
        title: row.title,
        subtitle: row.subtitle || "",
        imageUrl: image ? (absolute ? absoluteSiteUrl(image) : image) : "",
        ctaLabel: row.cta_label || "",
        ctaLink: row.href || "/",
        startsAt: row.starts_at,
        endsAt: row.ends_at,
      };
    });
  const offers = (sqlite.prepare("SELECT * FROM coupons ORDER BY code").all() as OfferRow[])
    .filter((row) => row.active && row.show_on_home && cityVisible(row.city_id, row.city_slugs || "", city.slug, city.id) && inWindow(row.starts_at, row.ends_at, now))
    .map((row) => ({
      code: row.code,
      title: row.display_title || row.code,
      description: row.description || "",
      discountType: row.type === "flat" ? "flat" : "percent",
      value: row.value,
      minOrder: row.min_order_paise,
      endsAt: row.ends_at,
    }));
  return { banners, offers };
}

export function buildCtaLink(kind: string, value: string): string {
  const raw = value.trim();
  if (kind === "category") {
    const slug = raw.replace(/^\/c\//, "").replace(/[^a-z0-9-]/gi, "").slice(0, 80);
    return slug ? `/c/${slug}` : "/";
  }
  if (kind === "product") {
    const slug = raw.replace(/^\/p\//, "").replace(/[^a-z0-9-]/gi, "").slice(0, 80);
    return slug ? `/p/${slug}` : "/";
  }
  if (raw.startsWith("/") || raw.startsWith("https://")) return raw.slice(0, 300);
  return "/";
}

export function linkKindOf(href: string): { kind: "category" | "product" | "url"; value: string } {
  if (href.startsWith("/c/")) return { kind: "category", value: href.slice(3) };
  if (href.startsWith("/p/")) return { kind: "product", value: href.slice(3) };
  return { kind: "url", value: href || "/" };
}

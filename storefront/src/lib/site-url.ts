/** Public origin for absolute asset URLs. NEXT_PUBLIC_SITE_URL wins, then APP_BASE_URL. */
export function publicBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_BASE_URL || "https://www.conmart.in";
  return raw.trim().replace(/\/$/, "");
}

/** Turn a site-relative asset path into an absolute URL. Absolute URLs are left unchanged. */
export function absoluteSiteUrl(url: string, base = publicBaseUrl()): string {
  const trimmed = url.trim();
  if (!trimmed) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  const root = base.trim().replace(/\/$/, "");
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `${root}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

/** Absolute image URL, or null when the product has no image. */
export function absoluteImageUrl(url: string | null | undefined, base = publicBaseUrl()): string | null {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  return absoluteSiteUrl(trimmed, base);
}

/** Turn a site-relative asset path into an absolute URL. Absolute URLs are left unchanged. */
export function absoluteSiteUrl(url: string, base = process.env.APP_BASE_URL || "https://conmart.in"): string {
  const trimmed = url.trim();
  if (!trimmed) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  const root = base.trim().replace(/\/$/, "");
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `${root}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

/** Normalize and classify storefront product image URLs for Next.js rendering. */

const CONMART_HOSTS = new Set(["conmart.in", "www.conmart.in"]);

export function storefrontImageSrc(url: string | null | undefined): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/uploads/")) return trimmed;
  if (trimmed.startsWith("uploads/")) return `/${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && CONMART_HOSTS.has(parsed.hostname.toLowerCase())) {
      if (parsed.pathname.startsWith("/uploads/")) return `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    /* relative or invalid URLs stay as-is after the local-path checks */
  }
  return trimmed;
}

export function isUploadsImage(url: string | null | undefined): boolean {
  const src = storefrontImageSrc(url);
  if (!src) return false;
  if (src.startsWith("/uploads/")) return true;
  try {
    const parsed = new URL(src);
    return CONMART_HOSTS.has(parsed.hostname.toLowerCase()) && parsed.pathname.startsWith("/uploads/");
  } catch {
    return false;
  }
}

/** Already-optimized studio files and local /uploads/ photos skip a second Next.js encode. */
export function shouldUnoptimizeStorefrontImage(url: string | null | undefined): boolean {
  const src = storefrontImageSrc(url);
  if (!src) return false;
  if (isUploadsImage(src)) return true;
  if (src.startsWith("/images/product-placeholder.svg")) return true;
  return /\.webp(?:$|\?)/i.test(src) && src.startsWith("/");
}

export function storefrontImageQuality(url: string | null | undefined): number | undefined {
  return shouldUnoptimizeStorefrontImage(url) ? undefined : 95;
}

export function imageIdentity(url: string | null | undefined): string {
  const src = storefrontImageSrc(url);
  if (!src) return "";
  try {
    const parsed = new URL(src);
    return `${parsed.hostname.toLowerCase()}${parsed.pathname}`.toLowerCase();
  } catch {
    return src.split("?")[0].toLowerCase();
  }
}

export function sameStorefrontImage(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = imageIdentity(a);
  const right = imageIdentity(b);
  return Boolean(left) && left === right;
}

import { getSqlite } from "./db";

/** Canonical HTTPS origin for chat/API product photos. Relative /uploads paths use this host. */
export const CHAT_IMAGE_ORIGIN = "https://www.conmart.in";

function tableColumns(table: string): Set<string> {
  try {
    const rows = getSqlite().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    return new Set(rows.map((row) => row.name));
  } catch {
    return new Set();
  }
}

function firstImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const url =
            typeof item === "string"
              ? item
              : item && typeof item === "object" && "url" in item
                ? String((item as { url?: unknown }).url || "")
                : "";
          if (url.trim()) return url.trim();
        }
        return null;
      }
      if (parsed && typeof parsed === "object" && "url" in parsed) {
        const url = String((parsed as { url?: unknown }).url || "").trim();
        return url || null;
      }
    } catch {
      /* stored as a plain URL or pipe-separated list */
    }
  }
  return trimmed.split("|").map((part) => part.trim()).find(Boolean) || null;
}

/**
 * Absolute HTTPS image URL for Ask Conmart AI.
 * CDN https URLs stay unchanged. Relative /uploads/... paths become
 * https://www.conmart.in/uploads/.... Empty input returns null.
 */
export function chatAbsoluteImageUrl(url: string | null | undefined): string | null {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^http:\/\//i.test(trimmed)) return `https://${trimmed.slice(trimmed.indexOf("://") + 3)}`;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${CHAT_IMAGE_ORIGIN}${path}`;
}

/**
 * Primary product photo, matching catalog listing / search index:
 * product_images cover (thumb then url), then optional product image_url /
 * images_json / image columns, then a variant image fallback.
 */
export function resolveProductPrimaryImage(productId: number): string | null {
  if (!Number.isFinite(productId) || productId <= 0) return null;
  const sqlite = getSqlite();
  try {
    const cover = sqlite
      .prepare(
        `SELECT COALESCE(NULLIF(thumb_url, ''), url) as image
         FROM product_images
         WHERE product_id = ?
         ORDER BY is_cover DESC, sort_order, id
         LIMIT 1`,
      )
      .get(productId) as { image: string | null } | undefined;
    const fromGallery = firstImageUrl(cover?.image);
    if (fromGallery) return fromGallery;
  } catch {
    /* product_images may be missing on a partial database */
  }

  const productCols = tableColumns("products");
  const productFields = ["image_url", "images_json", "image"].filter((column) => productCols.has(column));
  if (productFields.length) {
    try {
      const row = sqlite.prepare(`SELECT ${productFields.join(", ")} FROM products WHERE id = ?`).get(productId) as
        | Record<string, unknown>
        | undefined;
      for (const field of productFields) {
        const url = firstImageUrl(row?.[field]);
        if (url) return url;
      }
    } catch {
      /* ignore missing optional columns */
    }
  }

  const variantCols = tableColumns("variants");
  const variantField = variantCols.has("image_url") ? "image_url" : variantCols.has("image") ? "image" : "";
  if (variantField) {
    try {
      const row = sqlite
        .prepare(
          `SELECT ${variantField} as image FROM variants
           WHERE product_id = ? AND enabled = 1 AND COALESCE(${variantField}, '') != ''
           ORDER BY price_paise, id LIMIT 1`,
        )
        .get(productId) as { image: string | null } | undefined;
      const fromVariant = firstImageUrl(row?.image);
      if (fromVariant) return fromVariant;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** Chat product image + imageUrl, always the same absolute HTTPS URL or null. */
export function chatProductImages(
  productId: number,
  image?: string | null,
  imageUrl?: string | null,
): { image: string | null; imageUrl: string | null } {
  const raw = (imageUrl || image || "").trim() || resolveProductPrimaryImage(productId) || "";
  const absolute = chatAbsoluteImageUrl(raw);
  return { image: absolute, imageUrl: absolute };
}

/**
 * Live catalog feeds for Google Merchant Center and Meta Commerce Manager.
 *
 * Image rule: the cover photo is resolved to an absolute HTTPS URL.
 * https URLs are kept. http and protocol-relative URLs are upgraded to https.
 * Site-relative paths such as /uploads/a.jpg become https://www.conmart.in/uploads/a.jpg.
 * data:, javascript:, and any other non-http scheme are rejected.
 * Products with no resolvable HTTPS image are omitted from both feeds.
 * qty <= 0 is out_of_stock (Google) and "out of stock" (Meta). In-stock is qty > 0.
 * An empty brand is sent as Conmart. Links are https://www.conmart.in/product/<slug>,
 * which rewrites to the storefront PDP.
 */
import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";
import { resolveProductPrimaryImage } from "./product-image";

export const FEED_SITE = "https://www.conmart.in";
export const FEED_CACHE_CONTROL = "public, max-age=1800";
export const FEED_IMAGE_RULES =
  "Cover image is resolved to an absolute HTTPS URL. https URLs are kept. http and protocol-relative URLs are upgraded to https. Site-relative paths such as /uploads/... become https://www.conmart.in/uploads/.... data:, javascript:, and other non-http schemes are rejected. Products with no resolvable HTTPS image are omitted. qty <= 0 is out_of_stock (Google) and out of stock (Meta). Prices are INR with two decimals. Links are https://www.conmart.in/product/<slug>.";

export const META_CSV_HEADER = "id,title,description,availability,condition,price,link,image_link,brand,product_type";

export type RawFeedRow = {
  id: number;
  slug: string;
  name: string;
  summary: string;
  brand: string;
  pricePaise: number;
  qty: number;
  image: string | null;
  productType: string;
};

export type FeedItem = {
  id: string;
  title: string;
  description: string;
  availabilityGoogle: "in_stock" | "out_of_stock";
  availabilityMeta: "in stock" | "out of stock";
  condition: "new";
  price: string;
  link: string;
  imageLink: string;
  brand: string;
  productType: string;
};

export function feedHttpsUrl(raw: string | null | undefined, base = FEED_SITE): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^http:\/\//i.test(trimmed)) return `https://${trimmed.slice(trimmed.indexOf("://") + 3)}`;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
  if (trimmed.includes("..")) return null;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${base.replace(/\/$/, "")}${path}`;
}

export function googleAvailability(qty: number): "in_stock" | "out_of_stock" {
  return qty > 0 ? "in_stock" : "out_of_stock";
}

export function metaAvailability(qty: number): "in stock" | "out of stock" {
  return qty > 0 ? "in stock" : "out of stock";
}

export function formatFeedPrice(pricePaise: number): string {
  const paise = Number.isFinite(pricePaise) ? pricePaise : 0;
  return `${(paise / 100).toFixed(2)} INR`;
}

export function productFeedLink(slug: string): string {
  return `${FEED_SITE}/product/${encodeURIComponent(slug)}`;
}

export function plainFeedText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** RFC 4180 field. Commas, quotes, and line breaks are quoted; quotes are doubled. */
export function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function selectFeedRows(rows: RawFeedRow[], base = FEED_SITE): FeedItem[] {
  const items: FeedItem[] = [];
  for (const row of rows) {
    const slug = row.slug.trim();
    const title = plainFeedText(row.name).slice(0, 150);
    if (!row.id || !slug || !title) continue;
    const imageLink = feedHttpsUrl(row.image, base);
    if (!imageLink || !imageLink.startsWith("https://")) continue;
    const qty = Number(row.qty) || 0;
    const description = (plainFeedText(row.summary) || title).slice(0, 5000);
    items.push({
      id: String(row.id),
      title,
      description,
      availabilityGoogle: googleAvailability(qty),
      availabilityMeta: metaAvailability(qty),
      condition: "new",
      price: formatFeedPrice(row.pricePaise),
      link: productFeedLink(slug),
      imageLink,
      brand: plainFeedText(row.brand).slice(0, 70) || "Conmart",
      productType: plainFeedText(row.productType).slice(0, 750) || "Construction materials",
    });
  }
  return items;
}

function xmlTag(name: string, value: string): string {
  return `<g:${name}>${escapeXml(value)}</g:${name}>`;
}

export function buildGoogleRss(items: FeedItem[]): string {
  const body = items
    .map(
      (item) => `    <item>
      ${xmlTag("id", item.id)}
      ${xmlTag("title", item.title)}
      ${xmlTag("description", item.description)}
      ${xmlTag("link", item.link)}
      ${xmlTag("image_link", item.imageLink)}
      ${xmlTag("availability", item.availabilityGoogle)}
      ${xmlTag("price", item.price)}
      ${xmlTag("brand", item.brand)}
      ${xmlTag("product_type", item.productType)}
      ${xmlTag("condition", item.condition)}
    </item>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${escapeXml("Conmart")}</title>
    <link>${escapeXml(FEED_SITE)}</link>
    <description>${escapeXml("Live Conmart product catalog")}</description>
${body}
  </channel>
</rss>
`;
}

export function buildMetaCsv(items: FeedItem[]): string {
  const lines = [
    META_CSV_HEADER,
    ...items.map((item) =>
      [
        item.id,
        item.title,
        item.description,
        item.availabilityMeta,
        item.condition,
        item.price,
        item.link,
        item.imageLink,
        item.brand,
        item.productType,
      ]
        .map((value) => escapeCsv(value))
        .join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

function feedCityId(): number {
  const sqlite = getSqlite();
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number } | undefined;
  if (lucknow) return lucknow.id;
  const open = sqlite.prepare("SELECT id FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as { id: number } | undefined;
  if (open) return open.id;
  const any = sqlite.prepare("SELECT id FROM cities ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  if (!any) throw new Error("No city is configured for catalog feeds.");
  return any.id;
}

export function loadCatalogFeedItems(): FeedItem[] {
  bootstrap();
  const sqlite = getSqlite();
  const cityId = feedCityId();
  const rows = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name, p.summary, p.brand,
        COALESCE(cp.price_paise, v.price_paise) as pricePaise,
        (SELECT COALESCE(NULLIF(pi.thumb_url, ''), pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order, pi.id LIMIT 1) as image,
        (SELECT COALESCE(SUM(inv.qty), 0) FROM inventory inv JOIN stores s ON s.id = inv.store_id WHERE inv.variant_id = v.id AND s.city_id = ? AND s.enabled = 1 AND inv.in_stock = 1) as qty,
        (SELECT GROUP_CONCAT(c.name, ' > ') FROM product_categories pc JOIN categories c ON c.id = pc.category_id AND c.enabled = 1 WHERE pc.product_id = p.id) as productType
      FROM products p
      JOIN variants v ON v.id = (
        SELECT v2.id FROM variants v2
        LEFT JOIN city_prices cp2 ON cp2.variant_id = v2.id AND cp2.city_id = ?
        WHERE v2.product_id = p.id AND v2.enabled = 1
        ORDER BY COALESCE(cp2.price_paise, v2.price_paise), v2.id
        LIMIT 1
      )
      LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
      WHERE p.enabled = 1 AND p.deleted_at IS NULL
      ORDER BY p.id`,
    )
    .all(cityId, cityId, cityId) as RawFeedRow[];
  const withImages = rows.map((row) => ({
    ...row,
    image: (row.image || "").trim() || resolveProductPrimaryImage(row.id),
  }));
  return selectFeedRows(withImages);
}

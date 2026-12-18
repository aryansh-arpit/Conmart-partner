import type { MetadataRoute } from "next";
import { getSqlite } from "@/lib/db";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  bootstrap();
  const base = process.env.APP_BASE_URL || "https://conmart.in";
  const products = getSqlite().prepare("SELECT slug FROM products WHERE enabled = 1 AND deleted_at IS NULL").all() as { slug: string }[];
  const categories = getSqlite().prepare("SELECT slug FROM categories WHERE enabled = 1").all() as { slug: string }[];
  const policies = ["privacy", "terms", "refunds", "shipping"].map((slug) => ({
    url: `${base}/policies/${slug}`,
    changeFrequency: "monthly" as const,
    priority: 0.3,
  }));
  return [
    { url: base, changeFrequency: "daily", priority: 1 },
    { url: `${base}/search`, changeFrequency: "weekly", priority: 0.4 },
    ...policies,
    { url: `${base}/image-credits`, changeFrequency: "monthly" as const, priority: 0.3 },
    ...categories.map((category) => ({ url: `${base}/c/${category.slug}`, changeFrequency: "daily" as const, priority: 0.8 })),
    ...products.map((product) => ({ url: `${base}/p/${product.slug}`, changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}

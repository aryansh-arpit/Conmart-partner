import type { MetadataRoute } from "next";
import { loadSitemapEntries } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return loadSitemapEntries();
}

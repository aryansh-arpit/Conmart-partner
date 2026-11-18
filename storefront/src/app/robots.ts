import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = process.env.APP_BASE_URL || "https://conmart.in";
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/ops", "/rider", "/api", "/account"] },
    sitemap: `${base}/sitemap.xml`,
  };
}

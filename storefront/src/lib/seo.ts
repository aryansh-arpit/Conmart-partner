import type { Metadata } from "next";

/** Public production origin. Canonicals, sitemap URLs, and social tags use this host. */
export const SITE_ORIGIN = "https://www.conmart.in";

export const OG_IMAGE = "https://www.conmart.in/uploads/banners/conmart-banner-2-cement-essentials-20261219.webp";

export const HOME_TITLE = "Construction Materials in Lucknow, 60-Min Delivery | Conmart";

export const HOME_DESCRIPTION =
  "Order cement, CPVC pipes, plumbing, electrical, paints, plywood & hardware online in Lucknow. GST invoice. *In serviceable Lucknow pincodes, for in-stock items.";

export const PRIVATE_ROBOTS = { index: false, follow: true } as const;

/** Leaf that should stay out of the index even when it has products. */
export const NOINDEX_CATEGORY_SLUG = "general-construction-materials-uncategorized";

export const SITEMAP_POLICY_SLUGS = ["about", "contact", "privacy", "terms", "refunds", "shipping"] as const;

export const SITEMAP_ALWAYS_CATEGORY_SLUGS = ["customize-your-stuff"] as const;

const LONG_SUFFIX = " | Buy Online in Lucknow | Conmart";
const SHORT_SUFFIX = " | Conmart Lucknow";
export const PRODUCT_TITLE_LIMIT = 65;

const GENERIC_VARIANT = /^(standard|default|variant|na|n\/a|none|-|regular)$/i;

export type SeoCopy = { title: string; description: string };

export type RobotsDirective = { index: false; follow: true };

/** Hand-written titles and descriptions. Keys are clean paths. */
export const SEO_OVERRIDES: Record<string, SeoCopy> = {
  "/": { title: HOME_TITLE, description: HOME_DESCRIPTION },
  "/categories": {
    title: "All Building Material Categories in Lucknow | Conmart",
    description:
      "Browse every Conmart category: cement, plumbing, electrical, paints, plywood, hardware, waterproofing and more, delivered across Lucknow.",
  },
  "/c/cement-and-binders": {
    title: "Cement in Lucknow | OPC, PPC & White Cement Online | Conmart",
    description:
      "Check cement prices in Lucknow and buy UltraTech, Ambuja, ACC, Maha & more cement bags, POP and plaster online with GST invoice and site delivery.",
  },
  "/c/general-construction-materials": {
    title: "Building & Construction Materials Online in Lucknow | Conmart",
    description:
      "Shop general construction materials in Lucknow: plaster, false ceiling, kitchen sinks, fittings and site supplies with GST invoice and site delivery.",
  },
  "/c/tiling-and-adhesives": {
    title: "Tile Adhesive, Grout & Spacers in Lucknow | Conmart",
    description:
      "Buy tile adhesives, epoxy grouts, tile spacers and tile cleaners from Roff, MYK Laticrete & more online in Lucknow with site delivery.",
  },
  "/c/paints-and-finishes": {
    title: "Paint Online in Lucknow | Asian Paints & More | Conmart",
    description:
      "Order Asian Paints interior & exterior emulsions, primers, wall putty, thinners and painting tools online in Lucknow with site delivery.",
  },
  "/c/plywood-and-boards": {
    title: "Plywood, HDHMR & MDF Boards in Lucknow | Conmart",
    description:
      "Buy plywood, BWP marine ply, HDHMR, MDF, laminates and doors online in Lucknow from Action Tesa, Century, Greenply & more.",
  },
  "/c/plumbing-and-sanitary": {
    title: "Plumbing & Sanitary Items Online in Lucknow | Conmart",
    description:
      "Shop CPVC & PVC pipes and fittings, SWR drainage, taps, showers, WC, basins and water tanks online in Lucknow with site delivery.",
  },
  "/c/electrical-and-lighting": {
    title: "Electrical Items & Lighting Online in Lucknow | Conmart",
    description:
      "Buy FR wires, switches & sockets, conduits, MCBs, panel lights and fans online in Lucknow with GST invoice and site delivery.",
  },
  "/c/cctv-and-networking": {
    title: "CCTV Cameras & Networking Products in Lucknow | Conmart",
    description: "Order IP dome & bullet CCTV cameras, DVR/NVR, routers and LAN accessories online in Lucknow with site delivery.",
  },
  "/c/hand-tools-and-hardware": {
    title: "Hardware & Hand Tools Online in Lucknow | Conmart",
    description: "Shop hand tools, screws, bolts, nails, anchors, cutting blades and site hardware online in Lucknow with site delivery.",
  },
  "/c/power-tools": {
    title: "Power Tools Online in Lucknow | Drills & Grinders | Conmart",
    description: "Buy angle grinders, cutters, drills, drivers and power-tool batteries online in Lucknow with GST invoice and site delivery.",
  },
  "/c/adhesives-and-tapes": {
    title: "Adhesives & Tapes Online in Lucknow | Fevicol & More | Conmart",
    description: "Order Fevicol wood adhesives, super glues, construction adhesives and tapes online in Lucknow with site delivery.",
  },
  "/c/waterproofing-and-sealants": {
    title: "Waterproofing Chemicals & Sealants in Lucknow | Conmart",
    description:
      "Buy waterproofing coatings, crack-fill compounds, damp-proof coatings and silicone sealants from Dr. Fixit & more in Lucknow.",
  },
  "/c/door-and-glass-hardware": {
    title: "Door Locks & Glass Hardware Online in Lucknow | Conmart",
    description: "Shop deadbolt & latch locks, cylindrical locks, door closers and glass patch fittings online in Lucknow with site delivery.",
  },
  "/c/furniture-and-cabinet-hardware": {
    title: "Modular Kitchen & Cabinet Hardware in Lucknow | Conmart",
    description: "Buy cabinet hinges, drawer channels, wardrobe fittings, pullouts and handles from Ebco, Hettich & more online in Lucknow.",
  },
  "/c/safety-and-ppe": {
    title: "Safety Shoes, Jackets & PPE in Lucknow | Conmart",
    description: "Order safety shoes, reflective safety jackets, safety harnesses and site safety gear online in Lucknow with site delivery.",
  },
  "/c/cleaning-and-chemicals": {
    title: "Construction Chemicals & Cleaners in Lucknow | Conmart",
    description: "Buy chemical anchors and surface cleaners online in Lucknow with GST invoice and site delivery.",
  },
  "/c/services-and-charges": {
    title: "Site Services & Add-on Charges | Conmart Lucknow",
    description: "See Conmart site service add-ons such as the order unloading helper for Lucknow deliveries.",
  },
  "/c/customize-your-stuff": {
    title: "Custom Doors, Chaukhat & Grills in Lucknow | Conmart",
    description: "Get made-to-measure doors, chaukhat and grills for your Lucknow site. Share your sizes and get a quote from Conmart.",
  },
  "/c/electrical-and-lighting-wiring-accessories": {
    title: "Electrical Wiring Accessories in Lucknow | Conmart",
    description:
      "Buy electrical wiring accessories online in Lucknow from Conmart: insulation tape, cable ties, batten holders and more. GST invoice and site delivery.",
  },
  "/c/general-construction-materials-wiring-accessories": {
    title: "Wiring Accessories Lucknow | Conmart",
    description: "Buy wiring accessories online in Lucknow from Conmart. Genuine brands, GST invoice and site delivery across Lucknow.",
  },
};

export function canonicalPath(input: string): string {
  const noHash = (input || "/").split("#")[0] || "/";
  const noQuery = noHash.split("?")[0] || "/";
  let path = noQuery;
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname || "/";
    } catch {
      path = "/";
    }
  }
  if (!path.startsWith("/")) path = `/${path}`;
  if (path !== "/") path = path.replace(/\/+$/, "");
  return path || "/";
}

/** Absolute canonical with no query string and no trailing slash. Homepage is the bare origin. */
export function canonicalUrl(input: string): string {
  const path = canonicalPath(input);
  return path === "/" ? SITE_ORIGIN : `${SITE_ORIGIN}${path}`;
}

export function subcategoryTitle(name: string): string {
  const withIn = `${name} in Lucknow | Conmart`;
  if (withIn.length > 60) return `${name} Lucknow | Conmart`;
  return withIn;
}

export function subcategoryDescription(name: string): string {
  return `Buy ${name} online in Lucknow from Conmart. Genuine brands, GST invoice and site delivery across Lucknow.`;
}

export function categorySeo(input: {
  slug: string;
  name: string;
  parentSlug?: string | null;
  activeProducts: number;
}): SeoCopy & { robots?: RobotsDirective } {
  const override = SEO_OVERRIDES[`/c/${input.slug}`];
  const copy = override || { title: subcategoryTitle(input.name), description: subcategoryDescription(input.name) };
  const robots =
    input.slug === NOINDEX_CATEGORY_SLUG || input.activeProducts <= 0 ? PRIVATE_ROBOTS : undefined;
  return robots ? { ...copy, robots } : copy;
}

export function pageMetadata(input: {
  title: string;
  description: string;
  path: string;
  robots?: RobotsDirective;
  image?: string | null;
  social?: boolean;
}): Metadata {
  const url = canonicalUrl(input.path);
  const image = (input.image || "").trim() || OG_IMAGE;
  const metadata: Metadata = {
    title: { absolute: input.title },
    description: input.description,
    alternates: { canonical: url },
  };
  if (input.robots) {
    metadata.robots =
      input.robots.index === false && input.robots.follow === true ? "noindex,follow" : input.robots;
  }
  if (input.social !== false) {
    metadata.openGraph = {
      type: "website",
      title: input.title,
      description: input.description,
      url,
      siteName: "Conmart",
      images: [{ url: image }],
    };
    metadata.twitter = {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
      images: [image],
    };
  }
  return metadata;
}

export type ProductTitleInput = {
  slug: string;
  name: string;
  sku?: string | null;
  brand?: string | null;
  categoryName?: string | null;
  size?: string | null;
  grade?: string | null;
  variantName?: string | null;
  summary?: string | null;
};

export function cleanProductName(name: string): string {
  const cleaned = (name || "").replace(/\s*\[[^\]]*\]\s*/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "Product";
}

function packHint(product: ProductTitleInput): string {
  const blob = [product.variantName, product.size, product.grade].filter(Boolean).join(" ");
  const match = blob.match(/\b\d+\s*(?:pcs|pc|pk|pack|nos|pieces|piece|set|box|boxes)\b/i);
  return match ? match[0].replace(/\s+/g, " ") : "";
}

function meaningfulVariant(name?: string | null): string {
  const text = (name || "").replace(/\s+/g, " ").trim();
  if (!text || GENERIC_VARIANT.test(text)) return "";
  return text;
}

/** Size, then finish, then pack, then SKU, then variant — skipping values already in the name. */
export function preferredSpec(product: ProductTitleInput): string {
  const clean = cleanProductName(product.name).toLowerCase();
  const ordered = [product.size, product.grade, packHint(product), product.sku, meaningfulVariant(product.variantName)];
  for (const value of ordered) {
    const text = (value || "").replace(/\s+/g, " ").trim();
    if (!text || GENERIC_VARIANT.test(text)) continue;
    if (clean.includes(text.toLowerCase())) continue;
    return text;
  }
  const sku = (product.sku || "").trim();
  if (sku) return sku;
  return product.slug;
}

function disambiguatedSpecs(group: ProductTitleInput[]): Map<string, string> {
  const preferred = group.map((product) => ({
    slug: product.slug,
    spec: preferredSpec(product),
    sku: (product.sku || "").trim(),
  }));
  const counts = new Map<string, number>();
  for (const row of preferred) counts.set(row.spec.toLowerCase(), (counts.get(row.spec.toLowerCase()) || 0) + 1);
  const specs = new Map<string, string>();
  for (const row of preferred) {
    let spec = row.spec;
    if ((counts.get(spec.toLowerCase()) || 0) > 1) {
      if (row.sku && !spec.toLowerCase().includes(row.sku.toLowerCase())) spec = `${spec} ${row.sku}`;
      else if (!spec.toLowerCase().includes(row.slug.toLowerCase())) spec = `${spec} ${row.slug}`;
    }
    specs.set(row.slug, spec);
  }
  const finalCounts = new Map<string, number>();
  for (const spec of specs.values()) finalCounts.set(spec.toLowerCase(), (finalCounts.get(spec.toLowerCase()) || 0) + 1);
  for (const [slug, spec] of specs) {
    if ((finalCounts.get(spec.toLowerCase()) || 0) > 1 && !spec.toLowerCase().includes(slug.toLowerCase())) {
      specs.set(slug, `${spec} ${slug}`);
    }
  }
  return specs;
}

/** Long Lucknow title when it fits in 65 characters, otherwise the short Conmart Lucknow title. */
export function formatProductTitle(cleanName: string, spec = ""): string {
  const distinguished = spec ? `${cleanName} - ${spec}` : cleanName;
  const longTitle = `${distinguished}${LONG_SUFFIX}`;
  if (longTitle.length <= PRODUCT_TITLE_LIMIT) return longTitle;
  return `${cleanName}${SHORT_SUFFIX}`;
}

export function assignProductTitles(products: ProductTitleInput[]): Map<string, string> {
  const groups = new Map<string, ProductTitleInput[]>();
  for (const product of products) {
    const key = cleanProductName(product.name).toLowerCase();
    const bucket = groups.get(key) || [];
    bucket.push(product);
    groups.set(key, bucket);
  }
  const titles = new Map<string, string>();
  for (const group of groups.values()) {
    const clean = cleanProductName(group[0].name);
    if (group.length === 1) {
      titles.set(group[0].slug, formatProductTitle(clean));
      continue;
    }
    const specs = disambiguatedSpecs(group);
    const draft = new Map<string, string>();
    for (const product of group) {
      draft.set(product.slug, formatProductTitle(clean, specs.get(product.slug) || product.slug));
    }
    const counts = new Map<string, number>();
    for (const title of draft.values()) counts.set(title, (counts.get(title) || 0) + 1);
    for (const product of group) {
      const title = draft.get(product.slug) || formatProductTitle(clean);
      if ((counts.get(title) || 0) === 1) {
        titles.set(product.slug, title);
        continue;
      }
      const spec = specs.get(product.slug) || product.slug;
      titles.set(product.slug, `${clean} - ${spec}${SHORT_SUFFIX}`);
    }
  }
  return titles;
}

function keyDetail(product: ProductTitleInput, cleanName: string): string {
  const clean = cleanName.toLowerCase();
  const tags = [...(product.name || "").matchAll(/\[([^\]]+)\]/g)].map((match) => match[1].trim());
  const candidates = [product.size, product.grade, product.brand, product.categoryName, ...tags];
  for (const value of candidates) {
    const text = (value || "").replace(/\s+/g, " ").trim();
    if (!text || GENERIC_VARIANT.test(text)) continue;
    if (clean.includes(text.toLowerCase())) continue;
    return text;
  }
  return "";
}

/** Replaces manufacturer blurbs. Other summaries are kept. */
export function productMetaDescription(product: ProductTitleInput): string {
  const summary = (product.summary || "").trim();
  if (summary && !/manufacturer\s*:/i.test(summary)) return summary;
  const clean = cleanProductName(product.name);
  const detail = keyDetail(product, clean);
  const extra = detail ? ` ${detail}.` : "";
  return `${clean} - buy online in Lucknow from Conmart.${extra} GST invoice and site delivery.`;
}

export type Crumb = { name: string; path: string };

export function breadcrumbJsonLd(crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: canonicalUrl(crumb.path),
    })),
  };
}

export function categoryCrumbs(category: {
  name: string;
  slug: string;
  parentName?: string | null;
  parentSlug?: string | null;
}): Crumb[] {
  const crumbs: Crumb[] = [{ name: "Home", path: "/" }];
  if (category.parentSlug && category.parentName) {
    crumbs.push({ name: category.parentName, path: `/c/${category.parentSlug}` });
  }
  crumbs.push({ name: category.name, path: `/c/${category.slug}` });
  return crumbs;
}

export function productCrumbs(product: {
  name: string;
  slug: string;
  categoryName?: string | null;
  categorySlug?: string | null;
  parentName?: string | null;
  parentSlug?: string | null;
}): Crumb[] {
  const crumbs: Crumb[] = [{ name: "Home", path: "/" }];
  if (product.parentSlug && product.parentName) {
    crumbs.push({ name: product.parentName, path: `/c/${product.parentSlug}` });
  }
  if (product.categorySlug && product.categoryName && product.categorySlug !== product.parentSlug) {
    crumbs.push({ name: product.categoryName, path: `/c/${product.categorySlug}` });
  }
  crumbs.push({ name: cleanProductName(product.name), path: `/p/${product.slug}` });
  return crumbs;
}

/** WebSite + SearchAction only. No Organization or HardwareStore, and no blank business placeholders. */
export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Conmart",
    url: SITE_ORIGIN,
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_ORIGIN}/search?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function bannerImageAlt(banner: { title?: string | null; subtitle?: string | null }): string {
  const title = (banner.title || "").replace(/\s+/g, " ").trim();
  if (!title) return "Conmart fast site delivery in Lucknow - cement to CPVC";
  if (/lucknow/i.test(title)) return title;
  return `${title} - Conmart site delivery in Lucknow`;
}

export function parseTimestamp(value: string | null | undefined): Date | undefined {
  const trimmed = (value || "").trim();
  if (!trimmed) return undefined;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed) ? trimmed.replace(" ", "T") : trimmed;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

export type SitemapCategoryInput = { slug: string; activeProducts: number; updatedAt?: string | null };
export type SitemapProductInput = { slug: string; updatedAt?: string | null };
export type SitemapPolicyInput = { slug: string; updatedAt?: string | null };

export type SitemapEntry = {
  url: string;
  lastModified?: Date;
  changeFrequency: "daily" | "weekly" | "monthly";
  priority: number;
};

export function includeCategoryInSitemap(category: SitemapCategoryInput): boolean {
  if (category.slug === NOINDEX_CATEGORY_SLUG) return false;
  if ((SITEMAP_ALWAYS_CATEGORY_SLUGS as readonly string[]).includes(category.slug)) return true;
  return category.activeProducts > 0;
}

export function buildSitemap(input: {
  categories: SitemapCategoryInput[];
  products: SitemapProductInput[];
  policies?: SitemapPolicyInput[];
  homepageUpdatedAt?: string | null;
  categoriesUpdatedAt?: string | null;
}): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  const seen = new Set<string>();
  const push = (path: string, extras: { changeFrequency: SitemapEntry["changeFrequency"]; priority: number; updatedAt?: string | null }) => {
    const url = canonicalUrl(path);
    if (seen.has(url)) return;
    seen.add(url);
    const lastModified = parseTimestamp(extras.updatedAt);
    entries.push({
      url,
      changeFrequency: extras.changeFrequency,
      priority: extras.priority,
      ...(lastModified ? { lastModified } : {}),
    });
  };

  push("/", { changeFrequency: "daily", priority: 1, updatedAt: input.homepageUpdatedAt });
  push("/categories", { changeFrequency: "daily", priority: 0.9, updatedAt: input.categoriesUpdatedAt });

  const policyBySlug = new Map((input.policies || []).map((policy) => [policy.slug, policy]));
  for (const slug of SITEMAP_POLICY_SLUGS) {
    push(`/policies/${slug}`, { changeFrequency: "monthly", priority: 0.3, updatedAt: policyBySlug.get(slug)?.updatedAt });
  }

  for (const category of input.categories) {
    if (!includeCategoryInSitemap(category)) continue;
    push(`/c/${category.slug}`, { changeFrequency: "daily", priority: 0.8, updatedAt: category.updatedAt });
  }

  for (const product of input.products) {
    if (!product.slug) continue;
    push(`/p/${product.slug}`, { changeFrequency: "weekly", priority: 0.6, updatedAt: product.updatedAt });
  }

  return entries;
}

export function activeProductCounts(
  categories: { id: number; parentId: number | null }[],
  links: { productId: number; categoryId: number }[],
): Map<number, number> {
  const children = new Map<number, number[]>();
  for (const category of categories) {
    if (category.parentId == null) continue;
    const list = children.get(category.parentId) || [];
    list.push(category.id);
    children.set(category.parentId, list);
  }
  const direct = new Map<number, Set<number>>();
  for (const link of links) {
    const set = direct.get(link.categoryId) || new Set<number>();
    set.add(link.productId);
    direct.set(link.categoryId, set);
  }
  const memo = new Map<number, Set<number>>();
  const collect = (id: number, stack: Set<number>): Set<number> => {
    const cached = memo.get(id);
    if (cached) return cached;
    if (stack.has(id)) return new Set();
    stack.add(id);
    const set = new Set(direct.get(id) || []);
    for (const child of children.get(id) || []) {
      for (const productId of collect(child, stack)) set.add(productId);
    }
    stack.delete(id);
    memo.set(id, set);
    return set;
  };
  const counts = new Map<number, number>();
  for (const category of categories) counts.set(category.id, collect(category.id, new Set()).size);
  return counts;
}

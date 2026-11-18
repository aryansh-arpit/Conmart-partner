export type CatalogCategory = {
  hyperzodId: string;
  name: string;
  slug: string;
  sortOrder: number;
  gstRateBps: number;
};

export type CatalogProduct = {
  hyperzodId: string;
  sku: string;
  name: string;
  slug: string;
  summary: string;
  detailsHtml: string;
  brand: string;
  size: string;
  grade: string;
  tags: string[];
  pricePaise: number;
  comparePaise: number | null;
  inStock: boolean;
  openingQty: number;
  featured: boolean;
  enabled: boolean;
  categoryIds: string[];
  images: { url: string; thumbUrl: string | null; isCover: boolean }[];
  faqs: { question: string; answer: string }[];
  gstRateBps: number;
  weightGrams: number;
  searchText: string;
};

export type CatalogFile = {
  fetchedAt: string;
  source: string;
  tenant: string;
  categories: CatalogCategory[];
  products: CatalogProduct[];
};

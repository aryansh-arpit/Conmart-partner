import { priceForCity } from "./cities";

type ProductVariant = {
  id: string;
  sku: string;
  name: string;
  size: string;
  unit: string;
  pricePaise: number;
  comparePaise: number | null;
  weightKg: number;
  inStock: boolean;
};

type Product = {
  id: string;
  slug: string;
  title: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  summary: string;
  image: string | null;
  images: string[];
  specs: { label: string; value: string }[];
  gstRateBps: number;
  madeToOrder: boolean;
  variants: ProductVariant[];
};

type ProductSummary = {
  id: string;
  slug: string;
  title: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  image: string | null;
  pricePaise: number;
  comparePaise: number | null;
  unit: string;
  weightKg: number;
  inStock: boolean;
  madeToOrder: boolean;
};

type ProductSort = "relevance" | "price_asc" | "price_desc" | "name";

type ProductQuery = {
  citySlug: string;
  categorySlug?: string;
  q?: string;
  sort?: ProductSort;
  page?: number;
  pageSize?: number;
  brand?: string;
  inStock?: boolean;
};

type ProductPage = {
  items: ProductSummary[];
  page: number;
  pageSize: number;
  total: number;
  brands: string[];
};

type Category = {
  id: string;
  slug: string;
  name: string;
  productCount: number;
  gstRateBps: number;
};

type Family = {
  slug: string;
  name: string;
  gstRateBps: number;
  unit: string;
  baseWeightKg: number;
  basePaise: number;
  stepPaise: number;
  brands: readonly string[];
  nouns: readonly string[];
  sizes: readonly [string, string];
  aliases: readonly string[];
  specLabel: string;
  madeToOrder: boolean;
  titlePrefix?: string;
};

const FAMILIES: readonly Family[] = [
  {
    slug: "cement-and-binders",
    name: "Cement & Binders",
    gstRateBps: 2800,
    unit: "bag",
    baseWeightKg: 50,
    basePaise: 36000,
    stepPaise: 1500,
    brands: ["UltraTech", "Ambuja", "ACC", "JK Lakshmi", "Birla"],
    nouns: ["OPC 43 Cement", "OPC 53 Cement", "PPC Cement", "PSC Cement", "White Cement", "Ready-mix Plaster", "Block Jointing Mortar", "Tile Adhesive"],
    sizes: ["25 kg", "50 kg"],
    aliases: ["cement", "siment"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "general-construction-materials",
    name: "General Construction Materials",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 12,
    basePaise: 72000,
    stepPaise: 4000,
    brands: ["Tata Tiscon", "JSW Neosteel", "SAIL", "Jindal Panther", "Kamdhenu"],
    nouns: ["TMT Fe500D 8mm", "TMT Fe500D 10mm", "TMT Fe500D 12mm", "TMT Fe500D 16mm", "TMT Fe550D 12mm", "Binding Wire", "Cover Block", "River Sand"],
    sizes: ["12 m bar", "bundle"],
    aliases: ["sariya", "tmt", "steel", "rebar"],
    specLabel: "Grade",
    madeToOrder: false,
  },
  {
    slug: "tiling-and-adhesives",
    name: "Tiling & Adhesives",
    gstRateBps: 1800,
    unit: "box",
    baseWeightKg: 28,
    basePaise: 84000,
    stepPaise: 3500,
    brands: ["Kajaria", "Somany", "Johnson", "Orientbell", "Nitco"],
    nouns: ["Vitrified Tile 600x600", "Vitrified Tile 800x800", "Ceramic Wall Tile", "Parking Tile", "Wooden Plank Tile", "Tile Adhesive", "Epoxy Grout", "Tile Spacer"],
    sizes: ["1 box", "2 boxes"],
    aliases: ["tiles", "tile"],
    specLabel: "Finish",
    madeToOrder: false,
  },
  {
    slug: "paints-and-finishes",
    name: "Paints & Finishes",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 6,
    basePaise: 45000,
    stepPaise: 2500,
    brands: ["Asian Paints", "Berger", "Nerolac", "Dulux", "Birla White"],
    nouns: ["Interior Emulsion", "Exterior Emulsion", "Primer", "Enamel", "Distemper", "Wall Putty", "Wood Polish", "Waterproof Coating"],
    sizes: ["1 L", "10 L"],
    aliases: ["paint", "rang", "putty"],
    specLabel: "Finish",
    madeToOrder: false,
  },
  {
    slug: "plywood-and-boards",
    name: "Plywood & Boards",
    gstRateBps: 1800,
    unit: "sheet",
    baseWeightKg: 22,
    basePaise: 185000,
    stepPaise: 8000,
    brands: ["Century", "Greenply", "Kitply", "Austin", "National"],
    nouns: ["MR Plywood 18mm", "BWR Plywood 19mm", "BWP Plywood 19mm", "Block Board 19mm", "MDF 12mm", "Particle Board 18mm", "Laminate 1mm", "WPC Sheet"],
    sizes: ["8x4 sheet", "8x4 sheet premium"],
    aliases: ["plywood", "board"],
    specLabel: "Thickness",
    madeToOrder: false,
  },
  {
    slug: "plumbing-and-sanitary",
    name: "Plumbing & Sanitary",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 2.4,
    basePaise: 18500,
    stepPaise: 1200,
    brands: ["Ashirvad", "Supreme", "Astral", "Finolex", "Prince"],
    nouns: ["CPVC Pipe 1 inch", "CPVC Pipe 3/4 inch", "PVC Pipe 1 inch", "Ball Valve", "Elbow", "Bib Tap", "Connection Pipe", "Nahani Trap"],
    sizes: ["1 length", "1 piece"],
    aliases: ["nal", "pipe", "cpvc", "plumbing"],
    specLabel: "Size",
    madeToOrder: false,
  },
  {
    slug: "electrical-and-lighting",
    name: "Electrical & Lighting",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 4,
    basePaise: 22000,
    stepPaise: 1800,
    brands: ["Polycab", "Havells", "Finolex", "RR Kabel", "Anchor"],
    nouns: ["Copper Wire 1.5 sq mm", "Copper Wire 2.5 sq mm", "Copper Wire 4 sq mm", "MCB 16A", "Switch", "Socket", "LED Batten", "Distribution Board"],
    sizes: ["90 m coil", "1 piece"],
    aliases: ["taar", "wire", "cable"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "cctv-and-networking",
    name: "CCTV & Networking",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 1.2,
    basePaise: 249000,
    stepPaise: 15000,
    brands: ["CP Plus", "Hikvision", "Dahua", "Prama", "Godrej"],
    nouns: ["2MP Dome Camera", "4MP Bullet Camera", "DVR 4 Channel", "DVR 8 Channel", "Cat6 Box", "SMPS 12V", "BNC Connector", "Hard Disk 1TB"],
    sizes: ["1 piece", "kit"],
    aliases: ["cctv", "camera"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "hand-tools-and-hardware",
    name: "Hand Tools & Hardware",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.8,
    basePaise: 27500,
    stepPaise: 2000,
    brands: ["Taparia", "Stanley", "Bosch", "JCB", "Venus"],
    nouns: ["Claw Hammer", "Screwdriver Set", "Adjustable Spanner", "Spirit Level", "Measuring Tape", "Plier", "Chisel", "Hacksaw"],
    sizes: ["1 piece", "set"],
    aliases: ["tool", "hardware"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "power-tools",
    name: "Power Tools",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 3.5,
    basePaise: 349000,
    stepPaise: 20000,
    brands: ["Bosch", "DeWalt", "Makita", "Black+Decker", "Ingco"],
    nouns: ["Hammer Drill", "Angle Grinder", "Circular Saw", "Impact Driver", "Rotary Hammer", "Marble Cutter", "Heat Gun", "Blower"],
    sizes: ["1 piece", "kit"],
    aliases: ["drill", "grinder"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "adhesives-and-tapes",
    name: "Adhesives & Tapes",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 0.6,
    basePaise: 9500,
    stepPaise: 700,
    brands: ["Fevicol", "Pidilite", "Araldite", "3M", "Astral"],
    nouns: ["PVA Adhesive", "Epoxy", "Masking Tape", "Insulation Tape", "Silicone Sealant", "Construction Adhesive", "Wood Glue", "Thread Seal Tape"],
    sizes: ["100 g", "500 g"],
    aliases: ["fevicol", "tape"],
    specLabel: "Pack",
    madeToOrder: false,
  },
  {
    slug: "waterproofing-and-sealants",
    name: "Waterproofing & Sealants",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 10,
    basePaise: 65000,
    stepPaise: 4000,
    brands: ["Dr. Fixit", "Sika", "Fosroc", "Asian Paints", "Berger"],
    nouns: ["Roof Coat", "Integral Waterproof Compound", "Crack Filler", "Bathroom Coat", "Bitumen Paint", "Joint Tape", "PU Sealant", "Elastomeric Coating"],
    sizes: ["1 kg", "10 kg"],
    aliases: ["waterproof", "sealant"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "door-and-glass-hardware",
    name: "Door & Glass Hardware",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.9,
    basePaise: 89000,
    stepPaise: 6000,
    brands: ["Godrej", "Europa", "Dorset", "Yale", "Hafele"],
    nouns: ["Main Door Lock", "Mortise Lock", "Tower Bolt", "Door Closer", "Hinge", "Door Stopper", "Handle", "Glass Patch Fitting"],
    sizes: ["1 piece", "pair"],
    aliases: ["lock", "darwaza"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "furniture-and-cabinet-hardware",
    name: "Furniture & Cabinet Hardware",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.4,
    basePaise: 18000,
    stepPaise: 1500,
    brands: ["Hettich", "Hafele", "Ebco", "Godrej", "Blum"],
    nouns: ["Drawer Channel", "Soft Close Hinge", "Cabinet Handle", "Modular Leg", "Mini Fix", "Shelf Pin", "Wardrobe Tube", "Cupboard Lock"],
    sizes: ["1 piece", "set"],
    aliases: ["hinge", "channel"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "safety-and-ppe",
    name: "Safety & PPE",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 0.5,
    basePaise: 24900,
    stepPaise: 1800,
    brands: ["Karam", "Udyogi", "3M", "Hillson", "Venus"],
    nouns: ["Safety Helmet", "Safety Shoe", "Reflective Jacket", "Cut Glove", "Goggle", "Ear Plug", "Harness", "Dust Mask"],
    sizes: ["1 piece", "pair"],
    aliases: ["helmet", "ppe"],
    specLabel: "Type",
    madeToOrder: false,
  },
  {
    slug: "cleaning-and-chemicals",
    name: "Cleaning & Chemicals",
    gstRateBps: 1800,
    unit: "pack",
    baseWeightKg: 1.5,
    basePaise: 16000,
    stepPaise: 900,
    brands: ["Roff", "Pidilite", "WD-40", "3M", "Fosroc"],
    nouns: ["Tile Cleaner", "Rust Remover", "Thinner", "Cement Remover", "Hand Cleaner", "Floor Cleaner", "Wire Brush", "Sponge Pack"],
    sizes: ["500 ml", "1 L"],
    aliases: ["cleaner", "chemical"],
    specLabel: "Pack",
    madeToOrder: false,
  },
  {
    slug: "services-and-charges",
    name: "Services & Charges",
    gstRateBps: 1800,
    unit: "visit",
    baseWeightKg: 0,
    basePaise: 49900,
    stepPaise: 10000,
    brands: ["Helper", "Mason", "Electrician", "Plumber", "Carpenter"],
    nouns: ["Half-day visit", "Full-day visit", "Point fixing", "Unloading", "Core cut", "Floor cutting", "Fitting", "Site measure"],
    sizes: ["1 visit", "return visit"],
    aliases: ["service", "fitting"],
    specLabel: "Crew",
    madeToOrder: false,
    titlePrefix: "Conmart",
  },
  {
    slug: "customize-your-stuff",
    name: "Customize Your Stuff",
    gstRateBps: 1800,
    unit: "piece",
    baseWeightKg: 20,
    basePaise: 250000,
    stepPaise: 15000,
    brands: ["3 ft", "4 ft", "5 ft", "6 ft", "7 ft"],
    nouns: ["Door", "Window", "Chaukhat", "Loft", "Wardrobe", "TV unit", "Mandir unit", "Shoe rack"],
    sizes: ["made to size", "site measure"],
    aliases: ["chaukhat", "darwaza", "custom"],
    specLabel: "Width",
    madeToOrder: true,
    titlePrefix: "Custom",
  },
];

const PER_CATEGORY = 40;

type StoredProduct = Product & { searchText: string };

function variantWeight(family: Family, size: string): number {
  const kg = /^(\d+(?:\.\d+)?)\s*kg\b/i.exec(size);
  if (kg) return Number(kg[1]);
  const litre = /^(\d+(?:\.\d+)?)\s*l\b/i.exec(size);
  if (litre) return Math.round(Number(litre[1]) * 13) / 10;
  if (/bundle/i.test(size)) return 80;
  if (/coil/i.test(size)) return Math.max(family.baseWeightKg, 6);
  if (/premium/i.test(size)) return Math.round(family.baseWeightKg * 1.15 * 10) / 10;
  if (/2 boxes/i.test(size)) return family.baseWeightKg * 2;
  return family.baseWeightKg;
}

function buildVariant(input: {
  slug: string;
  index: number;
  variantIndex: number;
  size: string;
  unit: string;
  pricePaise: number;
  weightKg: number;
  inStock: boolean;
  compare: boolean;
}): ProductVariant {
  return {
    id: `${input.slug}-v${input.variantIndex + 1}`,
    sku: `CM-${input.index}-${input.variantIndex + 1}`,
    name: input.size,
    size: input.size,
    unit: input.unit,
    pricePaise: input.pricePaise,
    comparePaise: input.compare ? Math.round((input.pricePaise * 1.12) / 100) * 100 : null,
    weightKg: input.weightKg,
    inStock: input.inStock,
  };
}

function buildCatalog(): StoredProduct[] {
  const products: StoredProduct[] = [];
  FAMILIES.forEach((family, familyIndex) => {
    for (let i = 0; i < PER_CATEGORY; i += 1) {
      const brand = family.brands[i % family.brands.length] ?? family.brands[0] ?? "Conmart";
      const noun = family.nouns[Math.floor(i / family.brands.length) % family.nouns.length] ?? family.nouns[0] ?? "Material";
      const slug = `${family.slug}-${String(i + 1).padStart(2, "0")}`;
      const title = family.titlePrefix ? `${family.titlePrefix} ${brand} ${noun}` : `${brand} ${noun}`;
      const soldOut = i % 17 === 0;
      const primaryWeight = variantWeight(family, family.sizes[0]);
      const secondaryWeight = variantWeight(family, family.sizes[1]);
      const primaryPrice = family.basePaise + (i % 9) * family.stepPaise;
      const ratio = primaryWeight > 0 ? Math.max(secondaryWeight / primaryWeight, 1) : family.sizes[1] === family.sizes[0] ? 1 : 1.4;
      const secondaryPrice = Math.round((primaryPrice * ratio) / 100) * 100;
      const compare = i % 4 === 0;
      const variants = [
        buildVariant({
          slug,
          index: familyIndex * PER_CATEGORY + i + 1,
          variantIndex: 0,
          size: family.sizes[0],
          unit: family.unit,
          pricePaise: primaryPrice,
          weightKg: primaryWeight,
          inStock: !soldOut,
          compare,
        }),
        buildVariant({
          slug,
          index: familyIndex * PER_CATEGORY + i + 1,
          variantIndex: 1,
          size: family.sizes[1],
          unit: family.unit,
          pricePaise: secondaryPrice,
          weightKg: secondaryWeight,
          inStock: !soldOut && i % 7 !== 0,
          compare,
        }),
      ];
      const searchText = [title, brand, noun, family.name, family.slug, ...family.aliases, ...family.sizes].join(" ").toLowerCase();
      products.push({
        id: `p_${slug}`,
        slug,
        title,
        brand: family.titlePrefix === "Conmart" || family.titlePrefix === "Custom" ? "Conmart" : brand,
        categorySlug: family.slug,
        categoryName: family.name,
        summary: `${title} for ${family.name.toLowerCase()} work. ${family.sizes[0]} is the usual site pack.`,
        image: null,
        images: [],
        specs: [
          { label: "Brand", value: family.titlePrefix === "Custom" ? "Conmart" : brand },
          { label: family.specLabel, value: family.titlePrefix === "Custom" ? brand : noun },
          { label: "Pack", value: family.sizes[0] },
          { label: "GST", value: `${family.gstRateBps / 100}% included` },
        ],
        gstRateBps: family.gstRateBps,
        madeToOrder: family.madeToOrder,
        variants,
        searchText,
      });
    }
  });
  return products;
}

const PRODUCTS = buildCatalog();

function presentVariant(variant: ProductVariant, citySlug: string): ProductVariant {
  return {
    ...variant,
    pricePaise: priceForCity(variant.pricePaise, citySlug),
    comparePaise: variant.comparePaise == null ? null : priceForCity(variant.comparePaise, citySlug),
  };
}

function presentProduct(product: StoredProduct, citySlug: string): Product {
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    categorySlug: product.categorySlug,
    categoryName: product.categoryName,
    summary: product.summary,
    image: product.image,
    images: product.images,
    specs: product.specs,
    gstRateBps: product.gstRateBps,
    madeToOrder: product.madeToOrder,
    variants: product.variants.map((variant) => presentVariant(variant, citySlug)),
  };
}

function offerVariant(product: Product): ProductVariant {
  return product.variants.find((variant) => variant.inStock) ?? product.variants[0] ?? {
    id: product.id,
    sku: product.slug,
    name: "Standard",
    size: "Standard",
    unit: "piece",
    pricePaise: 0,
    comparePaise: null,
    weightKg: 0,
    inStock: false,
  };
}

function summarize(product: Product): ProductSummary {
  const variant = offerVariant(product);
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    categorySlug: product.categorySlug,
    categoryName: product.categoryName,
    image: product.image,
    pricePaise: variant.pricePaise,
    comparePaise: variant.comparePaise,
    unit: variant.unit,
    weightKg: variant.weightKg,
    inStock: product.variants.some((item) => item.inStock),
    madeToOrder: product.madeToOrder,
  };
}

function compareProducts(sort: ProductSort, query: string) {
  const needle = query.trim().toLowerCase();
  return (left: ProductSummary, right: ProductSummary) => {
    if (sort === "price_asc") return left.pricePaise - right.pricePaise || left.title.localeCompare(right.title);
    if (sort === "price_desc") return right.pricePaise - left.pricePaise || left.title.localeCompare(right.title);
    if (sort === "name") return left.title.localeCompare(right.title);
    const leftHit = needle && left.title.toLowerCase().startsWith(needle) ? 0 : 1;
    const rightHit = needle && right.title.toLowerCase().startsWith(needle) ? 0 : 1;
    return leftHit - rightHit || left.title.localeCompare(right.title);
  };
}

export function catalogProductCount(): number {
  return PRODUCTS.length;
}

export function listCatalogCategories(): Category[] {
  return FAMILIES.map((family) => ({
    id: `cat_${family.slug}`,
    slug: family.slug,
    name: family.name,
    productCount: PRODUCTS.filter((product) => product.categorySlug === family.slug).length,
    gstRateBps: family.gstRateBps,
  }));
}

export function getCatalogProduct(slug: string, citySlug: string): Product | null {
  const found = PRODUCTS.find((product) => product.slug === slug);
  if (!found) return null;
  return presentProduct(found, citySlug);
}

export function queryCatalog(input: ProductQuery): ProductPage {
  const citySlug = input.citySlug || "lucknow";
  const q = (input.q ?? "").trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  let rows = PRODUCTS.filter((product) => !input.categorySlug || product.categorySlug === input.categorySlug);
  if (terms.length) {
    rows = rows.filter((product) => terms.every((term) => product.searchText.includes(term)));
  }
  const brands = [...new Set(rows.map((product) => product.brand))].sort((a, b) => a.localeCompare(b));
  if (input.brand) rows = rows.filter((product) => product.brand === input.brand);
  if (input.inStock) rows = rows.filter((product) => product.variants.some((variant) => variant.inStock));
  const items = rows.map((product) => summarize(presentProduct(product, citySlug))).sort(compareProducts(input.sort ?? "relevance", q));
  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 20));
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(Math.max(1, input.page ?? 1), pageCount);
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    pageSize,
    total: items.length,
    brands,
  };
}

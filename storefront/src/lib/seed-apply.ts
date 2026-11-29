import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { facetConfigFor } from "./facet-config";
import { buildCatalog, buildCustomCatalog, type BuiltCatalog, type CatalogSourceRow, type CustomSourceProduct } from "./catalog-import";
import { getDb } from "./db";
import {
  categories,
  facetDefs,
  inventory,
  productCategories,
  productFacets,
  productImages,
  products,
  stores,
  variants,
} from "./db/schema";
import { uniqueSlug } from "./slug";

export function loadBuiltCatalog(): BuiltCatalog & { custom: ReturnType<typeof buildCustomCatalog> } {
  const filePath = path.join(process.cwd(), "data", "seed", "catalog-source.json");
  const file = JSON.parse(fs.readFileSync(filePath, "utf8")) as { rows: CatalogSourceRow[] };
  const built = buildCatalog(file.rows);
  const customPath = path.join(process.cwd(), "data", "seed", "custom-source.json");
  const customFile = JSON.parse(fs.readFileSync(customPath, "utf8")) as { products: CustomSourceProduct[] };
  const used = new Set(built.categories.map((category) => category.slug).concat(built.products.map((product) => product.slug)));
  return { ...built, custom: buildCustomCatalog(customFile.products, used) };
}

export function applyBuiltSeed(): { products: number; categories: number; custom: number; locationFlags: number } {
  const built = loadBuiltCatalog();
  const db = getDb();
  const lucknow = db.select().from(stores).where(eq(stores.slug, "lucknow-dark-store")).get();
  const categoryIds = new Map<string, number>();

  db.transaction((tx) => {
    const parents = built.categories.filter((category) => !category.parentName);
    const children = built.categories.filter((category) => category.parentName);
    for (const category of [...parents, ...children]) {
      const parentId = category.parentName ? categoryIds.get(category.parentName) || null : null;
      const inserted = tx
        .insert(categories)
        .values({
          hyperzodId: `seed:${category.slug}`,
          slug: category.slug,
          name: category.name,
          sortOrder: category.sortOrder,
          gstRateBps: category.gstRateBps,
          description: "",
          enabled: true,
          parentId,
        })
        .run();
      categoryIds.set(category.parentName ? `${category.parentName}::${category.name}` : category.name, Number(inserted.lastInsertRowid));
    }

    for (const category of parents) {
      const categoryId = categoryIds.get(category.name);
      if (!categoryId) continue;
      facetConfigFor(category.name).forEach((facet, index) => {
        tx.insert(facetDefs)
          .values({
            categoryId,
            facetKey: facet.key,
            label: facet.label,
            kind: facet.kind,
            sortOrder: index,
            enabled: true,
          })
          .run();
      });
    }

    for (const product of built.products) {
      const inserted = tx
        .insert(products)
        .values({
          hyperzodId: product.hyperzodId,
          slug: product.slug,
          sku: product.sku,
          name: product.name,
          summary: product.summary,
          detailsHtml: product.detailsHtml,
          brand: product.brand,
          unit: product.size,
          enabled: true,
          featured: false,
          gstRateBps: product.gstRateBps,
          weightGrams: product.weightGrams,
          searchText: product.searchText,
          listing: "priced",
          locationFlag: product.locationFlag,
        })
        .run();
      const productId = Number(inserted.lastInsertRowid);
      const childKey = product.subcategoryName ? `${product.categoryName}::${product.subcategoryName}` : "";
      const categoryId = (childKey && categoryIds.get(childKey)) || categoryIds.get(product.categoryName);
      if (categoryId) tx.insert(productCategories).values({ productId, categoryId }).run();
      product.images.forEach((url, index) => {
        tx.insert(productImages).values({ productId, url, thumbUrl: url, sortOrder: index, isCover: index === 0 }).run();
      });
      for (const [key, values] of Object.entries(product.facets)) {
        for (const value of values) tx.insert(productFacets).values({ productId, facetKey: key, facetValue: value }).run();
      }
      const variant = tx
        .insert(variants)
        .values({
          productId,
          sku: product.sku,
          name: product.size || "Standard",
          brand: product.brand,
          size: product.size,
          grade: product.grade,
          pricePaise: product.pricePaise,
          comparePaise: product.comparePaise,
          enabled: true,
        })
        .run();
      if (lucknow) {
        tx.insert(inventory)
          .values({
            variantId: Number(variant.lastInsertRowid),
            storeId: lucknow.id,
            qty: product.openingQty,
            inStock: product.inStock && product.openingQty > 0,
          })
          .run();
      }
    }

    const customSlugs = new Set(tx.select().from(categories).all().map((category) => category.slug));
    const customCategory = tx
      .insert(categories)
      .values({
        hyperzodId: "seed:customize-your-stuff",
        slug: uniqueSlug("Customize Your Stuff", customSlugs),
        name: "Customize Your Stuff",
        sortOrder: 50,
        gstRateBps: 1800,
        description: "Made to order in Lucknow. Default rates must be confirmed before launch. Fitting is extra.",
        enabled: true,
      })
      .run();
    const customCategoryId = Number(customCategory.lastInsertRowid);
    facetConfigFor("Customize Your Stuff").forEach((facet, index) => {
      tx.insert(facetDefs)
        .values({
          categoryId: customCategoryId,
          facetKey: facet.key,
          label: facet.label,
          kind: facet.kind,
          sortOrder: index,
          enabled: true,
        })
        .run();
    });

    for (const product of built.custom) {
      const inserted = tx
        .insert(products)
        .values({
          hyperzodId: `custom:${product.sku}`,
          slug: product.slug,
          sku: product.sku,
          name: product.name,
          summary: product.summary,
          detailsHtml: `<p>${product.summary.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`,
          brand: "",
          enabled: true,
          featured: false,
          gstRateBps: 1800,
          weightGrams: 0,
          searchText: `${product.name} ${product.sku} customize custom`.toLowerCase(),
          listing: "custom",
          customConfig: JSON.stringify(product.config),
        })
        .run();
      const productId = Number(inserted.lastInsertRowid);
      tx.insert(productCategories).values({ productId, categoryId: customCategoryId }).run();
      tx.insert(productFacets).values({ productId, facetKey: "type", facetValue: "Made to order" }).run();
      const variant = tx
        .insert(variants)
        .values({
          productId,
          sku: product.sku,
          name: "Custom size",
          pricePaise: product.minPaise || 0,
          enabled: true,
        })
        .run();
      if (lucknow) {
        tx.insert(inventory)
          .values({ variantId: Number(variant.lastInsertRowid), storeId: lucknow.id, qty: 100, inStock: true })
          .run();
      }
    }
  });

  if (built.locationFlags.length) {
    console.info(`Catalog location flags: ${built.locationFlags.length} products still mention Bangalore outside obvious delivery copy.`);
  }
  return { products: built.products.length, categories: built.categories.length, custom: built.custom.length, locationFlags: built.locationFlags.length };
}

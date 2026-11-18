import { eq } from "drizzle-orm";
import type { CatalogFile } from "./catalog-types";
import { getDb } from "./db";
import {
  categories,
  faqs,
  inventory,
  productCategories,
  productImages,
  products,
  stores,
  variants,
} from "./db/schema";

export function applyCatalog(file: CatalogFile, stock: "init" | "skip"): { products: number; categories: number } {
  const db = getDb();
  const lucknow = db.select().from(stores).where(eq(stores.slug, "lucknow-dark-store")).get();
  const categoryIds = new Map<string, number>();

  db.transaction((tx) => {
    for (const category of file.categories) {
      const existing = tx.select().from(categories).where(eq(categories.hyperzodId, category.hyperzodId)).get();
      if (existing) {
        tx.update(categories)
          .set({
            name: category.name,
            sortOrder: category.sortOrder,
            gstRateBps: category.gstRateBps,
          })
          .where(eq(categories.id, existing.id))
          .run();
        categoryIds.set(category.hyperzodId, existing.id);
      } else {
        const inserted = tx
          .insert(categories)
          .values({
            hyperzodId: category.hyperzodId,
            slug: category.slug,
            name: category.name,
            sortOrder: category.sortOrder,
            gstRateBps: category.gstRateBps,
            description: "",
            enabled: true,
          })
          .run();
        categoryIds.set(category.hyperzodId, Number(inserted.lastInsertRowid));
      }
    }

    for (const product of file.products) {
      const existing = tx.select().from(products).where(eq(products.hyperzodId, product.hyperzodId)).get();
      let productId: number;
      if (existing) {
        productId = existing.id;
        tx.update(products)
          .set({
            name: product.name,
            sku: product.sku,
            summary: product.summary,
            detailsHtml: product.detailsHtml,
            brand: product.brand,
            enabled: product.enabled,
            featured: product.featured,
            gstRateBps: product.gstRateBps,
            weightGrams: product.weightGrams || existing.weightGrams,
            searchText: product.searchText,
          })
          .where(eq(products.id, productId))
          .run();
      } else {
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
            enabled: product.enabled,
            featured: product.featured,
            gstRateBps: product.gstRateBps,
            weightGrams: product.weightGrams,
            searchText: product.searchText,
          })
          .run();
        productId = Number(inserted.lastInsertRowid);
      }

      tx.delete(productCategories).where(eq(productCategories.productId, productId)).run();
      for (const hyperzodId of product.categoryIds) {
        const categoryId = categoryIds.get(hyperzodId);
        if (!categoryId) continue;
        tx.insert(productCategories).values({ productId, categoryId }).run();
      }

      tx.delete(productImages).where(eq(productImages.productId, productId)).run();
      product.images.forEach((image, index) => {
        tx.insert(productImages)
          .values({
            productId,
            url: image.url,
            thumbUrl: image.thumbUrl,
            sortOrder: index,
            isCover: image.isCover,
          })
          .run();
      });

      if (product.faqs.length) {
        tx.delete(faqs).where(eq(faqs.productId, productId)).run();
        product.faqs.forEach((faq, index) => {
          tx.insert(faqs)
            .values({
              productId,
              question: faq.question,
              answer: faq.answer,
              sortOrder: index,
            })
            .run();
        });
      }

      const variant = tx.select().from(variants).where(eq(variants.productId, productId)).get();
      let variantId: number;
      const variantName = product.size || "Standard";
      if (variant) {
        variantId = variant.id;
        tx.update(variants)
          .set({
            sku: product.sku,
            name: variantName,
            brand: product.brand,
            size: product.size,
            grade: product.grade,
            pricePaise: product.pricePaise,
            comparePaise: product.comparePaise,
            enabled: product.enabled,
          })
          .where(eq(variants.id, variantId))
          .run();
      } else {
        const inserted = tx
          .insert(variants)
          .values({
            productId,
            sku: product.sku,
            name: variantName,
            brand: product.brand,
            size: product.size,
            grade: product.grade,
            pricePaise: product.pricePaise,
            comparePaise: product.comparePaise,
            enabled: product.enabled,
          })
          .run();
        variantId = Number(inserted.lastInsertRowid);
      }

      if (stock === "init" && lucknow) {
        const current = tx
          .select()
          .from(inventory)
          .where(eq(inventory.variantId, variantId))
          .all()
          .find((row) => row.storeId === lucknow.id);
        if (!current) {
          tx.insert(inventory)
            .values({
              variantId,
              storeId: lucknow.id,
              qty: product.openingQty,
              inStock: product.inStock && product.openingQty > 0,
            })
            .run();
        }
      }
    }
  });

  return { products: file.products.length, categories: file.categories.length };
}

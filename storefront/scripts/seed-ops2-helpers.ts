import type Database from "better-sqlite3";

export type DemoVariant = { id: number; sku: string; label: string; pricePaise: number };

/** Enabled, priced storefront variants that have stock in the given store. */
export function checkoutLinesForDemo(sqlite: Database.Database, storeId: number, limit: number): DemoVariant[] {
  return sqlite
    .prepare(
      `SELECT v.id, CASE WHEN v.sku <> '' THEN v.sku ELSE p.sku END as sku,
        CASE WHEN v.name <> '' AND v.name <> 'Standard' THEN p.name || ' · ' || v.name ELSE p.name END as label, v.price_paise as pricePaise
       FROM variants v JOIN products p ON p.id = v.product_id JOIN inventory i ON i.variant_id = v.id AND i.store_id = ?
       WHERE v.enabled = 1 AND p.enabled = 1 AND p.listing <> 'custom' AND i.in_stock = 1 AND i.qty >= 20 AND v.price_paise > 0
       ORDER BY CASE WHEN p.name LIKE '%cement%' THEN 0 WHEN p.name LIKE '%tmt%' OR p.name LIKE '%steel%' THEN 1 ELSE 2 END, v.id
       LIMIT ?`,
    )
    .all(storeId, limit) as DemoVariant[];
}

import { getSqlite } from "./db";

export type SnapshotSource = {
  variantId: number | null;
  productId?: number | null;
  sku?: string;
  hsn?: string;
  gstRateBps: number;
  unitPaise: number;
  qty: number;
};

export function lookupLineCatalog(variantId: number | null, productId?: number | null): { sku: string; hsn: string; gstRateBps: number } {
  const sqlite = getSqlite();
  if (variantId) {
    const row = sqlite
      .prepare(
        `SELECT COALESCE(NULLIF(v.sku, ''), p.sku, '') as sku, COALESCE(p.hsn, '') as hsn, COALESCE(p.gst_rate_bps, 1800) as gstRateBps
         FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`,
      )
      .get(variantId) as { sku: string; hsn: string; gstRateBps: number } | undefined;
    if (row) return row;
  }
  if (productId) {
    const row = sqlite.prepare("SELECT COALESCE(sku, '') as sku, COALESCE(hsn, '') as hsn, COALESCE(gst_rate_bps, 1800) as gstRateBps FROM products WHERE id = ?").get(productId) as
      | { sku: string; hsn: string; gstRateBps: number }
      | undefined;
    if (row) return row;
  }
  return { sku: "", hsn: "", gstRateBps: 1800 };
}

export function allocateLineDiscounts(lines: { unitPaise: number; qty: number }[], discountPaise: number): number[] {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const discount = Math.max(0, Math.min(discountPaise || 0, subtotal));
  if (!lines.length) return [];
  let allocated = 0;
  return lines.map((line, index) => {
    const gross = line.unitPaise * line.qty;
    const share = index === lines.length - 1 ? discount - allocated : subtotal ? Math.round((gross * discount) / subtotal) : 0;
    allocated += share;
    return Math.max(0, share);
  });
}

export function snapshotFields(source: SnapshotSource, discountPaise: number) {
  const catalog = lookupLineCatalog(source.variantId, source.productId);
  return {
    sku: (source.sku || catalog.sku || "").slice(0, 80),
    hsn: (source.hsn || catalog.hsn || "").slice(0, 16),
    gstRateBps: source.gstRateBps || catalog.gstRateBps || 1800,
    discountPaise: Math.max(0, discountPaise || 0),
  };
}

import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "../db";
import { opsSuppliers } from "../db/schema";
import { reservedInWarehouse, storefrontQty } from "./reservations";
import { incomingForVariant } from "./stock";

export type SupplierRow = { id: number; name: string };
export type OpenPoRow = { id: number; number: string; supplierId: number; supplierName: string; status: string };
export type LocationRow = { id: number; code: string; name: string; kind: string; sortKey: number; parentCode: string };

export function listSuppliers(): SupplierRow[] {
  return getDb()
    .select({ id: opsSuppliers.id, name: opsSuppliers.name })
    .from(opsSuppliers)
    .where(eq(opsSuppliers.active, true))
    .all()
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function listOpenPos(warehouseId: number): OpenPoRow[] {
  return getSqlite()
    .prepare(
      `SELECT po.id, po.number, po.supplier_id as supplierId, s.name as supplierName, po.status
       FROM ops_purchase_orders po
       JOIN ops_suppliers s ON s.id = po.supplier_id
       WHERE po.warehouse_id = ? AND po.status IN ('open', 'partial') AND s.active = 1
       ORDER BY po.id DESC
       LIMIT 30`,
    )
    .all(warehouseId) as OpenPoRow[];
}

export function listLocations(warehouseId: number): LocationRow[] {
  return getSqlite()
    .prepare(
      `SELECT l.id, l.code, l.name, l.kind, l.sort_key as sortKey, COALESCE(p.code, '') as parentCode
       FROM ops_locations l
       LEFT JOIN ops_locations p ON p.id = l.parent_id
       WHERE l.warehouse_id = ? AND l.active = 1
       ORDER BY l.sort_key, l.code`,
    )
    .all(warehouseId) as LocationRow[];
}

export type ProductHit = {
  id: number;
  name: string;
  sku: string;
  brand: string;
  unit: string;
  variantId: number | null;
  variantCount: number;
};

export function searchOpsProducts(raw: string): ProductHit[] {
  const term = raw.trim().slice(0, 40).replace(/[%_]/g, "");
  if (term.length < 1) return [];
  const like = `%${term}%`;
  return getSqlite()
    .prepare(
      `SELECT p.id, p.name, p.sku, p.brand, p.unit,
        (SELECT COUNT(*) FROM variants v WHERE v.product_id = p.id AND v.enabled = 1) as variantCount,
        (SELECT v.id FROM variants v WHERE v.product_id = p.id AND v.enabled = 1 ORDER BY v.id LIMIT 1) as variantId
       FROM products p
       WHERE p.enabled = 1 AND (
         p.name LIKE ? COLLATE NOCASE OR p.sku LIKE ? COLLATE NOCASE OR p.brand LIKE ? COLLATE NOCASE OR p.search_text LIKE ? COLLATE NOCASE
       )
       ORDER BY p.name
       LIMIT 24`,
    )
    .all(like, like, like, like) as ProductHit[];
}

export function productsInCategory(categoryId: number): ProductHit[] {
  if (!Number.isInteger(categoryId) || categoryId <= 0) return [];
  return getSqlite()
    .prepare(
      `SELECT p.id, p.name, p.sku, p.brand, p.unit,
        (SELECT COUNT(*) FROM variants v WHERE v.product_id = p.id AND v.enabled = 1) as variantCount,
        (SELECT v.id FROM variants v WHERE v.product_id = p.id AND v.enabled = 1 ORDER BY v.id LIMIT 1) as variantId
       FROM products p
       JOIN product_categories pc ON pc.product_id = p.id
       WHERE p.enabled = 1 AND pc.category_id = ?
       ORDER BY p.name
       LIMIT 40`,
    )
    .all(categoryId) as ProductHit[];
}

export type VariantChoice = { id: number; sku: string; name: string; size: string; grade: string };

export function variantsForProduct(productId: number): VariantChoice[] {
  return getSqlite()
    .prepare(`SELECT id, sku, name, size, grade FROM variants WHERE product_id = ? AND enabled = 1 ORDER BY id`)
    .all(productId) as VariantChoice[];
}

export type BarcodeHit = { ok: true; productId: number; variantId: number | null; name: string; sku: string } | { ok: false };

export function lookupBarcode(raw: string): BarcodeHit {
  const code = raw.trim().slice(0, 64);
  if (!code) return { ok: false };
  const sqlite = getSqlite();
  const variant = sqlite
    .prepare(
      `SELECT v.id as variantId, p.id as productId, p.name as name, v.sku as sku
       FROM variants v JOIN products p ON p.id = v.product_id
       WHERE v.enabled = 1 AND p.enabled = 1 AND v.sku != '' AND lower(v.sku) = lower(?)
       LIMIT 1`,
    )
    .get(code) as { variantId: number; productId: number; name: string; sku: string } | undefined;
  if (variant) return { ok: true, ...variant };
  const product = sqlite
    .prepare(
      `SELECT p.id as productId, p.name as name, p.sku as sku
       FROM products p
       WHERE p.enabled = 1 AND p.sku != '' AND lower(p.sku) = lower(?)
       LIMIT 1`,
    )
    .get(code) as { productId: number; name: string; sku: string } | undefined;
  if (!product) return { ok: false };
  const choices = variantsForProduct(product.productId);
  return {
    ok: true,
    productId: product.productId,
    variantId: choices.length === 1 ? choices[0].id : null,
    name: product.name,
    sku: product.sku,
  };
}

export type VariantBrief = { id: number; sku: string; name: string; size: string; grade: string; productName: string; unit: string };

export function variantBrief(variantId: number): VariantBrief | null {
  const row = getSqlite()
    .prepare(
      `SELECT v.id, v.sku, v.name, v.size, v.grade, p.name as productName, p.unit as unit
       FROM variants v JOIN products p ON p.id = v.product_id
       WHERE v.id = ? AND v.enabled = 1 AND p.enabled = 1`,
    )
    .get(variantId) as VariantBrief | undefined;
  return row || null;
}

export type StockLocation = { code: string; name: string; kind: string; sortKey: number; onHand: number; reserved: number };

export type VariantStock = {
  id: number;
  sku: string;
  name: string;
  size: string;
  grade: string;
  /** Storefront inventory.qty for this warehouse's store. The website uses this same row. */
  onHand: number;
  linked: boolean;
  /** Sum of bin on-hand. A location breakdown, not a second stock total. */
  binOnHand: number;
  reserved: number;
  incomingPo: number;
  incomingTransit: number;
  incoming: number;
  locations: StockLocation[];
};

export type ProductStockReport = {
  id: number;
  name: string;
  sku: string;
  brand: string;
  unit: string;
  variants: VariantStock[];
};

export function productStockReport(productId: number, warehouseId: number): ProductStockReport | null {
  const product = getSqlite()
    .prepare(`SELECT id, name, sku, brand, unit FROM products WHERE id = ? AND enabled = 1`)
    .get(productId) as Omit<ProductStockReport, "variants"> | undefined;
  if (!product) return null;
  const rows = getSqlite()
    .prepare(
      `SELECT v.id as variantId, v.sku, v.name, v.size, v.grade,
        l.code as code, l.name as locationName, l.kind as kind, l.sort_key as sortKey,
        COALESCE(s.on_hand, 0) as onHand, COALESCE(s.reserved, 0) as reserved
       FROM variants v
       LEFT JOIN ops_locations l ON l.warehouse_id = ? AND l.active = 1
       LEFT JOIN ops_stock s ON s.location_id = l.id AND s.variant_id = v.id
       WHERE v.product_id = ? AND v.enabled = 1
       ORDER BY v.id, l.sort_key`,
    )
    .all(warehouseId, productId) as {
    variantId: number;
    sku: string;
    name: string;
    size: string;
    grade: string;
    code: string | null;
    locationName: string | null;
    kind: string | null;
    sortKey: number | null;
    onHand: number;
    reserved: number;
  }[];
  const byVariant = new Map<number, VariantStock>();
  for (const row of rows) {
    let variant = byVariant.get(row.variantId);
    if (!variant) {
      const incoming = incomingForVariant(row.variantId, warehouseId);
      variant = {
        id: row.variantId,
        sku: row.sku,
        name: row.name,
        size: row.size,
        grade: row.grade,
        onHand: 0,
        linked: false,
        binOnHand: 0,
        reserved: 0,
        incomingPo: incoming.po,
        incomingTransit: incoming.transit,
        incoming: incoming.total,
        locations: [],
      };
      byVariant.set(row.variantId, variant);
    }
    if (row.code) {
      variant.locations.push({
        code: row.code,
        name: row.locationName || row.code,
        kind: row.kind || "",
        sortKey: row.sortKey || 0,
        onHand: row.onHand,
        reserved: row.reserved,
      });
      variant.binOnHand += row.onHand;
    }
  }
  for (const variant of byVariant.values()) {
    const website = storefrontQty(warehouseId, variant.id);
    variant.linked = website.linked;
    variant.onHand = website.qty;
    variant.reserved += reservedInWarehouse(warehouseId, variant.id);
  }
  return { ...product, variants: [...byVariant.values()] };
}

export function warehousesForStaff(ids: number[]): { id: number; code: string; name: string }[] {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(", ");
  return getSqlite()
    .prepare(`SELECT id, code, name FROM ops_warehouses WHERE active = 1 AND id IN (${placeholders}) ORDER BY name`)
    .all(...ids) as { id: number; code: string; name: string }[];
}

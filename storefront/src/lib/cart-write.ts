import { and, eq } from "drizzle-orm";
import { getDb, nowIso } from "./db";
import { cartItems, carts, inventory, products, stores, variants } from "./db/schema";
import { resolveShadeChoice, type ShadeChoice } from "./paint-shades";

export type CartWriteResult =
  | { ok: true; itemId: number; qty: number }
  | { ok: false; error: string; itemId?: number; qty?: number };

export type CartShadeInput = {
  shadeId?: number | null;
  shadeCode?: string | null;
  shadeName?: string | null;
  shadeHex?: string | null;
};

function stockFor(variantId: number, cityId: number): number {
  const db = getDb();
  const rows = db
    .select({ qty: inventory.qty, inStock: inventory.inStock, enabled: stores.enabled, cityId: stores.cityId })
    .from(inventory)
    .innerJoin(stores, eq(stores.id, inventory.storeId))
    .where(eq(inventory.variantId, variantId))
    .all();
  return rows
    .filter((row) => row.cityId === cityId && row.enabled && row.inStock)
    .reduce((sum, row) => sum + Number(row.qty || 0), 0);
}

function ensureCart(cartId: string, customerId?: number | null) {
  const db = getDb();
  const existing = db.select().from(carts).where(eq(carts.id, cartId)).get();
  if (!existing) {
    db.insert(carts).values({ id: cartId, customerId: customerId ?? null, updatedAt: nowIso() }).run();
  }
}

function shadeForVariant(variantId: number, input: CartShadeInput): { ok: true; shade: ShadeChoice } | { ok: false; error: string } {
  const db = getDb();
  const variant = db.select().from(variants).where(eq(variants.id, variantId)).get();
  if (!variant) return { ok: false, error: "This product is unavailable." };
  const product = db.select().from(products).where(eq(products.id, variant.productId)).get();
  if (!product) return { ok: false, error: "This product is unavailable." };
  return resolveShadeChoice({
    productId: product.id,
    shadeId: input.shadeId,
    shadeCode: input.shadeCode,
    shadeName: input.shadeName,
    shadeHex: input.shadeHex,
  });
}

function findLine(cartId: string, variantId: number, shadeCode: string) {
  return getDb()
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId), eq(cartItems.shadeCode, shadeCode)))
    .get();
}

export function addCartVariant(input: {
  cartId: string;
  variantId: number;
  qty?: number;
  cityId: number;
  customerId?: number | null;
} & CartShadeInput): CartWriteResult {
  const db = getDb();
  const variant = db.select().from(variants).where(eq(variants.id, input.variantId)).get();
  if (!variant || !variant.enabled) return { ok: false, error: "This product is unavailable." };
  const resolved = shadeForVariant(input.variantId, input);
  if (!resolved.ok) return resolved;
  const amount = Math.min(999, Math.max(1, Math.floor(input.qty || 1)));
  const stock = stockFor(input.variantId, input.cityId);
  if (stock <= 0) return { ok: false, error: "Out of stock" };
  ensureCart(input.cartId, input.customerId);
  const existing = findLine(input.cartId, input.variantId, resolved.shade.shadeCode);
  const nextQty = Math.min(999, (existing?.qty || 0) + amount);
  if (nextQty > stock) return { ok: false, error: "Out of stock", itemId: existing?.id, qty: existing?.qty || 0 };
  if (existing) {
    db.update(cartItems).set({ qty: nextQty }).where(eq(cartItems.id, existing.id)).run();
    db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
    return { ok: true, itemId: existing.id, qty: nextQty };
  }
  const inserted = db
    .insert(cartItems)
    .values({
      cartId: input.cartId,
      variantId: input.variantId,
      qty: nextQty,
      shadeId: resolved.shade.shadeId,
      shadeCode: resolved.shade.shadeCode,
      shadeName: resolved.shade.shadeName,
      shadeHex: resolved.shade.shadeHex,
    })
    .run();
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
  return { ok: true, itemId: Number(inserted.lastInsertRowid), qty: nextQty };
}

export function setCartQtyByItem(input: { cartId: string; itemId: number; qty: number; cityId: number }): CartWriteResult {
  const db = getDb();
  const item = db.select().from(cartItems).where(eq(cartItems.id, input.itemId)).get();
  if (!item || item.cartId !== input.cartId) return { ok: false, error: "Cart line not found." };
  return setCartQtyByVariant({
    cartId: input.cartId,
    variantId: item.variantId,
    qty: input.qty,
    cityId: input.cityId,
    shadeCode: item.shadeCode,
    itemId: item.id,
  });
}

export function setCartQtyByVariant(input: {
  cartId: string;
  variantId: number;
  qty: number;
  cityId: number;
  shadeCode?: string;
  itemId?: number;
}): CartWriteResult {
  const db = getDb();
  const item = input.itemId
    ? db.select().from(cartItems).where(eq(cartItems.id, input.itemId)).get()
    : findLine(input.cartId, input.variantId, input.shadeCode || "");
  if (!item || item.cartId !== input.cartId) return { ok: true, itemId: 0, qty: 0 };
  const qty = Math.floor(input.qty);
  if (!Number.isFinite(qty) || qty <= 0) {
    db.delete(cartItems).where(eq(cartItems.id, item.id)).run();
    db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
    return { ok: true, itemId: item.id, qty: 0 };
  }
  const stock = stockFor(input.variantId, input.cityId);
  if (qty > stock) return { ok: false, error: "Out of stock", itemId: item.id, qty: item.qty };
  const next = Math.min(999, qty);
  db.update(cartItems).set({ qty: next }).where(eq(cartItems.id, item.id)).run();
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
  return { ok: true, itemId: item.id, qty: next };
}

export function decrementCartByVariant(input: { cartId: string; variantId: number; cityId: number; shadeCode?: string }): CartWriteResult {
  const item = findLine(input.cartId, input.variantId, input.shadeCode || "");
  if (!item) return { ok: true, itemId: 0, qty: 0 };
  return setCartQtyByVariant({ cartId: input.cartId, variantId: input.variantId, qty: item.qty - 1, cityId: input.cityId, shadeCode: item.shadeCode, itemId: item.id });
}

export type CartSnapshotLine = {
  variantId: number;
  qty: number;
  shadeId?: number | null;
  shadeCode?: string;
  shadeName?: string;
  shadeHex?: string;
};

export function snapshotCartItems(cartId: string): CartSnapshotLine[] {
  return getDb()
    .select({
      variantId: cartItems.variantId,
      qty: cartItems.qty,
      shadeId: cartItems.shadeId,
      shadeCode: cartItems.shadeCode,
      shadeName: cartItems.shadeName,
      shadeHex: cartItems.shadeHex,
    })
    .from(cartItems)
    .where(eq(cartItems.cartId, cartId))
    .all()
    .map((row) => ({
      variantId: row.variantId,
      qty: row.qty,
      shadeId: row.shadeId,
      shadeCode: row.shadeCode || "",
      shadeName: row.shadeName || "",
      shadeHex: row.shadeHex || "",
    }))
    .sort((a, b) => a.variantId - b.variantId || (a.shadeCode || "").localeCompare(b.shadeCode || ""));
}

/** Snapshot every line, then delete them so Undo can restore the exact cart. */
export function clearCartItems(cartId: string): CartSnapshotLine[] {
  const db = getDb();
  const snapshot = snapshotCartItems(cartId);
  db.delete(cartItems).where(eq(cartItems.cartId, cartId)).run();
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, cartId)).run();
  return snapshot;
}

export function restoreCartItems(input: {
  cartId: string;
  lines: CartSnapshotLine[];
  customerId?: number | null;
}): { ok: true; lines: CartSnapshotLine[] } | { ok: false; error: string } {
  const db = getDb();
  const cleaned = input.lines
    .map((line) => ({
      variantId: Math.floor(Number(line.variantId)),
      qty: Math.floor(Number(line.qty)),
      shadeId: line.shadeId ?? null,
      shadeCode: String(line.shadeCode || ""),
      shadeName: String(line.shadeName || ""),
      shadeHex: String(line.shadeHex || ""),
    }))
    .filter((line) => Number.isFinite(line.variantId) && line.variantId > 0 && Number.isFinite(line.qty) && line.qty > 0)
    .map((line) => ({ ...line, qty: Math.min(999, line.qty) }));
  ensureCart(input.cartId, input.customerId);
  db.delete(cartItems).where(eq(cartItems.cartId, input.cartId)).run();
  for (const line of cleaned) {
    const variant = db.select().from(variants).where(eq(variants.id, line.variantId)).get();
    if (!variant || !variant.enabled) continue;
    db.insert(cartItems)
      .values({
        cartId: input.cartId,
        variantId: line.variantId,
        qty: line.qty,
        shadeId: line.shadeId,
        shadeCode: line.shadeCode,
        shadeName: line.shadeName,
        shadeHex: line.shadeHex,
      })
      .run();
  }
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
  return { ok: true, lines: snapshotCartItems(input.cartId) };
}

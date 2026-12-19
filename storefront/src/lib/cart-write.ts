import { and, eq } from "drizzle-orm";
import { getDb, nowIso } from "./db";
import { cartItems, carts, inventory, stores, variants } from "./db/schema";

export type CartWriteResult =
  | { ok: true; itemId: number; qty: number }
  | { ok: false; error: string; itemId?: number; qty?: number };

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

export function addCartVariant(input: {
  cartId: string;
  variantId: number;
  qty?: number;
  cityId: number;
  customerId?: number | null;
}): CartWriteResult {
  const db = getDb();
  const variant = db.select().from(variants).where(eq(variants.id, input.variantId)).get();
  if (!variant || !variant.enabled) return { ok: false, error: "This product is unavailable." };
  const amount = Math.min(999, Math.max(1, Math.floor(input.qty || 1)));
  const stock = stockFor(input.variantId, input.cityId);
  if (stock <= 0) return { ok: false, error: "Out of stock" };
  ensureCart(input.cartId, input.customerId);
  const existing = db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, input.cartId), eq(cartItems.variantId, input.variantId)))
    .get();
  const nextQty = Math.min(999, (existing?.qty || 0) + amount);
  if (nextQty > stock) return { ok: false, error: "Out of stock", itemId: existing?.id, qty: existing?.qty || 0 };
  if (existing) {
    db.update(cartItems).set({ qty: nextQty }).where(eq(cartItems.id, existing.id)).run();
    db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
    return { ok: true, itemId: existing.id, qty: nextQty };
  }
  const inserted = db.insert(cartItems).values({ cartId: input.cartId, variantId: input.variantId, qty: nextQty }).run();
  db.update(carts).set({ updatedAt: nowIso() }).where(eq(carts.id, input.cartId)).run();
  return { ok: true, itemId: Number(inserted.lastInsertRowid), qty: nextQty };
}

export function setCartQtyByItem(input: { cartId: string; itemId: number; qty: number; cityId: number }): CartWriteResult {
  const db = getDb();
  const item = db.select().from(cartItems).where(eq(cartItems.id, input.itemId)).get();
  if (!item || item.cartId !== input.cartId) return { ok: false, error: "Cart line not found." };
  return setCartQtyByVariant({ cartId: input.cartId, variantId: item.variantId, qty: input.qty, cityId: input.cityId });
}

export function setCartQtyByVariant(input: { cartId: string; variantId: number; qty: number; cityId: number }): CartWriteResult {
  const db = getDb();
  const item = db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, input.cartId), eq(cartItems.variantId, input.variantId)))
    .get();
  if (!item) return { ok: true, itemId: 0, qty: 0 };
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

export function decrementCartByVariant(input: { cartId: string; variantId: number; cityId: number }): CartWriteResult {
  const db = getDb();
  const item = db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, input.cartId), eq(cartItems.variantId, input.variantId)))
    .get();
  if (!item) return { ok: true, itemId: 0, qty: 0 };
  return setCartQtyByVariant({ cartId: input.cartId, variantId: input.variantId, qty: item.qty - 1, cityId: input.cityId });
}

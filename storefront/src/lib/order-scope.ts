import { getSqlite } from "./db";
import { ORDER_SCOPE_DENIED } from "./api-messages";
import type { LangMessages } from "./api-errors";

export type OrderScopeStaff = {
  storeId?: number | null;
  role?: string | null;
};

export type OrderScopeOrder = {
  id?: number;
  storeId?: number | null;
};

export function orderStoreId(orderId: number): number | null {
  const row = getSqlite().prepare("SELECT store_id as storeId FROM orders WHERE id = ?").get(orderId) as { storeId: number | null } | undefined;
  return row ? row.storeId : null;
}

/** Store-scoped staff can only reach orders for their own store. Unscoped staff pass. */
export function assertOrderScope(
  staff: OrderScopeStaff | null | undefined,
  order: OrderScopeOrder | number | null | undefined,
): { ok: true } | { ok: false; code: "not_found" | "forbidden"; messages: LangMessages } {
  if (!staff?.storeId) return { ok: true };
  const storeId = typeof order === "number" ? orderStoreId(order) : order?.storeId ?? (order?.id ? orderStoreId(order.id) : null);
  if (storeId == null && (typeof order === "number" || order?.id)) {
    return { ok: false, code: "not_found", messages: ORDER_SCOPE_DENIED };
  }
  if (storeId !== staff.storeId) {
    return { ok: false, code: "forbidden", messages: ORDER_SCOPE_DENIED };
  }
  return { ok: true };
}

export function staffCanAccessOrder(staff: OrderScopeStaff | null | undefined, orderId: number): boolean {
  return assertOrderScope(staff, orderId).ok;
}

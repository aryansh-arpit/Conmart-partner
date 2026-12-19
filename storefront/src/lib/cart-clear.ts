export const CART_COUNT_EVENT = "conmart:cart-count";
export const CART_CLEARED_EVENT = "conmart:cart-cleared";
export const CART_RESTORED_EVENT = "conmart:cart-restored";
export const CART_CLEAR_FAILED_EVENT = "conmart:cart-clear-failed";
export const CART_CLEAR_TOAST_MS = 5000;

export type CartSnapshotLine = { variantId: number; qty: number };

export function shouldShowClearCart(count: number): boolean {
  return Number.isFinite(count) && count >= 1;
}

export function cartCountFromSnapshot(lines: CartSnapshotLine[]): number {
  return lines.reduce((sum, line) => sum + Math.max(0, Math.floor(line.qty) || 0), 0);
}

export function snapshotsMatch(a: CartSnapshotLine[], b: CartSnapshotLine[]): boolean {
  const left = [...a].map((line) => ({ variantId: line.variantId, qty: line.qty })).sort((x, y) => x.variantId - y.variantId);
  const right = [...b].map((line) => ({ variantId: line.variantId, qty: line.qty })).sort((x, y) => x.variantId - y.variantId);
  if (left.length !== right.length) return false;
  return left.every((line, index) => line.variantId === right[index]?.variantId && line.qty === right[index]?.qty);
}

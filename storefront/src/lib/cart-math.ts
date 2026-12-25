export const MAX_LINE_QTY = 999;

export type MinOrderState = {
  /** Minimum order (paise) configured for the city; null when the city is unknown. */
  minPaise: number | null;
  subtotalPaise: number;
  shortfallPaise: number;
  /** 0-100 progress toward the minimum. */
  percent: number;
  below: boolean;
};

/** Pure shortfall maths for the cart page. The minimum always comes from the per-city config. */
export function minOrderState(subtotalPaise: number, minPaise: number | null | undefined): MinOrderState {
  const subtotal = Math.max(0, Math.floor(Number.isFinite(subtotalPaise) ? subtotalPaise : 0));
  if (minPaise == null || !Number.isFinite(minPaise) || minPaise <= 0) {
    return { minPaise: null, subtotalPaise: subtotal, shortfallPaise: 0, percent: 100, below: false };
  }
  const min = Math.floor(minPaise);
  const shortfall = Math.max(0, min - subtotal);
  const percent = Math.max(0, Math.min(100, Math.floor((subtotal * 100) / min)));
  return { minPaise: min, subtotalPaise: subtotal, shortfallPaise: shortfall, percent, below: shortfall > 0 };
}

/** Highest quantity a customer may set on a line: stock-capped, never above 999. */
export function maxQtyFor(stock: number): number {
  if (!Number.isFinite(stock) || stock <= 0) return 0;
  return Math.min(MAX_LINE_QTY, Math.floor(stock));
}

/** Clamp a requested quantity. 0 (or less) means remove the line. */
export function clampQty(requested: number, stock: number, current: number): number {
  if (!Number.isFinite(requested) || requested <= 0) return 0;
  let next = Math.floor(requested);
  // Growing is limited by stock; shrinking is always allowed.
  if (next > current) next = Math.min(next, Math.max(maxQtyFor(stock), current));
  return Math.min(next, MAX_LINE_QTY);
}

export type CartLineLite = { itemId: number; qty: number; unitPaise: number };

export function setLineQty<T extends CartLineLite>(lines: T[], itemId: number, qty: number): T[] {
  if (qty <= 0) return lines.filter((line) => line.itemId !== itemId);
  return lines.map((line) => (line.itemId === itemId ? { ...line, qty } : line));
}

export function cartTotals(lines: CartLineLite[]): { count: number; subtotalPaise: number } {
  return lines.reduce(
    (sum, line) => ({ count: sum.count + line.qty, subtotalPaise: sum.subtotalPaise + line.qty * line.unitPaise }),
    { count: 0, subtotalPaise: 0 },
  );
}

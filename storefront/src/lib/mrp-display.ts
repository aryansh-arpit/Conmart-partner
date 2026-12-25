/** MRP this many times the selling price is treated as a pack/unit mismatch, not a real discount. */
export const INCONSISTENT_MRP_RATIO = 8;

export function isInconsistentMrp(pricePaise: number, comparePaise: number | null | undefined): boolean {
  if (comparePaise == null || comparePaise <= 0 || pricePaise <= 0) return false;
  return comparePaise / pricePaise >= INCONSISTENT_MRP_RATIO;
}

/** Customer-facing MRP: drop pack-size / unit mismatches so a 1L price never shows a 20L MRP. */
export function consistentComparePaise(pricePaise: number, comparePaise: number | null | undefined): number | null {
  if (comparePaise == null) return null;
  if (isInconsistentMrp(pricePaise, comparePaise)) return null;
  return comparePaise;
}

export function discountPercent(pricePaise: number, comparePaise: number | null | undefined): number {
  const compare = consistentComparePaise(pricePaise, comparePaise);
  if (!compare || compare <= pricePaise) return 0;
  return Math.round((1 - pricePaise / compare) * 100);
}

/**
 * Idempotent MRP repair for pack/unit mismatches.
 *
 * Default is dry-run. Pass --apply to write. Never points at production unless
 * DATABASE_URL is set by the operator; this script does not choose a prod URL.
 *
 * A variant is inconsistent when compare_paise / price_paise >= 8.
 * If a same-group or Base White sibling has a sane MRP ratio (1.05 .. 2.5),
 * copy that ratio onto this variant. Otherwise clear compare_paise.
 */
import { getSqlite } from "../src/lib/db";
import { bootstrap } from "../src/lib/bootstrap";
import { INCONSISTENT_MRP_RATIO } from "../src/lib/mrp-display";

const APPLY = process.argv.includes("--apply");
const SANE_MIN = 1.05;
const SANE_MAX = 2.5;

type VariantRow = {
  variantId: number;
  productId: number;
  sku: string;
  name: string;
  pricePaise: number;
  comparePaise: number | null;
  groupId: number | null;
};

function ratio(price: number, compare: number | null): number {
  if (!compare || price <= 0) return 0;
  return compare / price;
}

function isSane(price: number, compare: number | null): boolean {
  const value = ratio(price, compare);
  return value >= SANE_MIN && value <= SANE_MAX;
}

function counterpartName(name: string): string | null {
  if (/ — Colour$/i.test(name)) return name.replace(/ — Colour$/i, " — Base White");
  if (/ - Colour$/i.test(name)) return name.replace(/ - Colour$/i, " - Base White");
  if (/ luxury emulsion paint$/i.test(name) && !/base white/i.test(name)) return `${name} — Base White`;
  return null;
}

function main() {
  bootstrap();
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT v.id as variantId, p.id as productId, COALESCE(v.sku, p.sku) as sku, p.name,
              v.price_paise as pricePaise, v.compare_paise as comparePaise,
              (SELECT m.group_id FROM product_group_members m WHERE m.product_id = p.id) as groupId
       FROM variants v
       JOIN products p ON p.id = v.product_id
       WHERE p.deleted_at IS NULL AND v.enabled = 1`,
    )
    .all() as VariantRow[];

  const byGroup = new Map<number, VariantRow[]>();
  const byName = new Map<string, VariantRow>();
  for (const row of rows) {
    byName.set(row.name, row);
    if (!row.groupId) continue;
    const list = byGroup.get(row.groupId) || [];
    list.push(row);
    byGroup.set(row.groupId, list);
  }

  const update = sqlite.prepare(`UPDATE variants SET compare_paise = ? WHERE id = ?`);
  const changes: { sku: string; name: string; from: number | null; to: number | null; reason: string }[] = [];

  const tx = sqlite.transaction(() => {
    for (const row of rows) {
      if (!row.comparePaise || row.pricePaise <= 0) continue;
      if (row.comparePaise / row.pricePaise < INCONSISTENT_MRP_RATIO) continue;

      let next: number | null = null;
      let reason = "cleared inconsistent pack MRP";
      const siblings = (row.groupId ? byGroup.get(row.groupId) || [] : []).filter((item) => item.variantId !== row.variantId);
      const saneSibling = siblings.find((item) => isSane(item.pricePaise, item.comparePaise));
      const counterpart = counterpartName(row.name);
      const named = counterpart ? byName.get(counterpart) : undefined;
      const source = saneSibling || (named && isSane(named.pricePaise, named.comparePaise) ? named : undefined);
      if (source && source.comparePaise) {
        next = Math.round((row.pricePaise * source.comparePaise) / source.pricePaise);
        if (next <= row.pricePaise) next = null;
        else reason = `copied MRP ratio from ${source.sku} ${source.name}`;
      }
      if (row.comparePaise === next) continue;
      changes.push({ sku: row.sku, name: row.name, from: row.comparePaise, to: next, reason });
      if (APPLY) update.run(next, row.variantId);
    }
  });
  tx();

  console.log(APPLY ? "Applied pack MRP repair." : "Dry run. Re-run with --apply to write.");
  console.log(`Affected variants: ${changes.length}`);
  for (const change of changes) {
    const from = change.from == null ? "null" : `₹${(change.from / 100).toFixed(0)}`;
    const to = change.to == null ? "null" : `₹${(change.to / 100).toFixed(0)}`;
    console.log(`${change.sku}\t${change.name}\t${from} -> ${to}\t${change.reason}`);
  }
}

main();

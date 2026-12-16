/**
 * Compare ops bin totals with storefront inventory and print the diffs.
 * Dry-run by default. Does not run on server startup.
 *
 *   npm run ops:reconcile
 *   npm run ops:reconcile -- --apply
 *
 * --apply raises website qty up to (bin on hand − reservations) for linked warehouses.
 * It never lowers website qty and never deletes ops bin rows.
 * Unlinked warehouses are printed and skipped. Review the dry-run before --apply.
 * If the two counts are the same physical stock, do not apply a raise.
 */
import { applyReconciliation, formatReconciliation, planReconciliation } from "../src/lib/ops/reconcile";

const apply = process.argv.includes("--apply");
const lines = planReconciliation();
console.log(formatReconciliation(lines));
if (!apply) {
  console.log("Dry run. No inventory rows were written. Re-run with --apply only after reviewing the diffs.");
  process.exit(0);
}
const result = applyReconciliation(lines);
console.log(`Applied. Raised ${result.raised}. Kept ${result.kept}. Unlinked skipped ${result.unlinked}. Already matched ${result.matched}.`);

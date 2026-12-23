/**
 * One-time repair for orders whose commerce status and delivery_status disagree.
 * Dry-run by default. Does not run on server startup.
 *
 *   node --import tsx scripts/repair-status-sync.ts
 *   node --import tsx scripts/repair-status-sync.ts --apply
 *
 * --apply writes status/delivery_status, order_events, delivery_events, and audit_log.
 * delivered + FAILED rows are listed for a human decision and are not auto-fixed.
 * Review the dry-run. Do not apply against live data until Arpit approves.
 */
import { bootstrap } from "../src/lib/bootstrap";
import { applyStatusRepair, formatRepairPlan, planStatusRepair } from "../src/lib/order-status-sync";

bootstrap();

const apply = process.argv.includes("--apply");
const plan = planStatusRepair();
console.log(formatRepairPlan(plan, apply));
if (!apply) {
  console.log("Dry run. No order rows were written. Re-run with --apply only after reviewing the diffs and getting approval.");
  process.exit(0);
}
const result = applyStatusRepair(plan);
console.log(`Applied ${result.applied}. Flagged for review ${result.reviewed}.`);

import { requireStaff } from "@/lib/auth";
import { dailyReconciliation } from "@/lib/finance-reports";
import { formatInr } from "@/lib/money";

export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await requireStaff("finance.read");
  const query = await searchParams;
  const day = query.day || new Date().toISOString().slice(0, 10);
  const report = dailyReconciliation(day);
  const rows: [string, string][] = [
    ["Ordered GMV", formatInr(report.orderedGmvPaise)],
    ["Delivered", formatInr(report.deliveredPaise)],
    ["COD collected", formatInr(report.codCollectedPaise)],
    ["COD deposited", formatInr(report.codDepositedPaise)],
    ["COD pending", formatInr(report.codPendingPaise)],
    ["COD mismatches", String(report.mismatchCount)],
    ["Refunds", formatInr(report.refundPaise)],
    ["Delivery fees waived", `${formatInr(report.waivedPaise)} · ${report.waivedCount}`],
    ["Original delivery fees", formatInr(report.originalDeliveryPaise)],
  ];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Daily reconciliation</h1>
      <p className="text-sm text-steel">Read-only. This page writes nothing.</p>
      <form className="flex gap-2">
        <input type="date" name="day" defaultValue={day} className="h-11 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg bg-navy px-4 text-sm text-white">Run</button>
      </form>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <tbody>
            {rows.map(([label, value]) => (
              <tr key={label} className="border-b border-line"><td className="p-2 font-semibold">{label}</td><td>{value}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

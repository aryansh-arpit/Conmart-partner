import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";

export default async function PaymentsPage() {
  await requireStaff("finance.read");
  const rows = getSqlite()
    .prepare(`SELECT c.name as city, o.payment_method as method, o.payment_status as status, COUNT(*) as n, COALESCE(SUM(o.total_paise),0) as total, COALESCE(SUM(o.refund_paise),0) as refunds
      FROM orders o JOIN cities c ON c.id = o.city_id WHERE COALESCE(o.is_test, 0) = 0 GROUP BY c.name, o.payment_method, o.payment_status ORDER BY c.name`)
    .all() as { city: string; method: string; status: string; n: number; total: number; refunds: number }[];
  const sqlite = getSqlite();
  const cols = sqlite.pragma("table_info(orders)") as { name: string }[];
  const collectedExpr = cols.some((col) => col.name === "cod_collected_paise") ? "COALESCE(cod_collected_paise, total_paise)" : "total_paise";
  const codDue = sqlite.prepare(`SELECT COALESCE(SUM(${collectedExpr}),0) as n FROM orders WHERE payment_method = 'cod' AND status = 'delivered' AND payment_status IN ('paid', 'collected') AND COALESCE(is_test, 0) = 0`).get() as { n: number };
  const codPending = sqlite.prepare("SELECT COALESCE(SUM(COALESCE(cod_collected_paise, total_paise)),0) as n FROM orders WHERE payment_method = 'cod' AND payment_status = 'collected' AND COALESCE(is_test, 0) = 0").get() as { n: number };
  const online = getSqlite().prepare("SELECT COALESCE(SUM(total_paise),0) as n FROM orders WHERE payment_method = 'razorpay' AND payment_status = 'paid' AND COALESCE(is_test, 0) = 0").get() as { n: number };
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Payments</h1>
      <p className="text-sm text-steel">These are takings recorded in Conmart, not a bank settlement file.</p>
      <p>COD collected on delivery: {formatInr(codDue.n)}</p>
      <p>COD cash still with riders: {formatInr(codPending.n)}</p>
      <p>Razorpay marked paid: {formatInr(online.n)}</p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2">City</th><th>Method</th><th>Status</th><th>Orders</th><th>Total</th><th>Refunds</th></tr></thead>
          <tbody>
            {rows.map((row) => <tr key={`${row.city}${row.method}${row.status}`} className="border-b border-line"><td className="p-2">{row.city}</td><td>{row.method}</td><td>{row.status}</td><td>{row.n}</td><td>{formatInr(row.total)}</td><td>{formatInr(row.refunds)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

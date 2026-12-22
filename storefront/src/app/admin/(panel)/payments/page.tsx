import { Tx } from "@/components/language";
import { adminPayStatus } from "@/components/admin-ui";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr } from "@/lib/money";

export default async function PaymentsPage() {
  await requireStaff("finance.read");
  const lang = await readStaffLang("admin");
  const rows = getSqlite()
    .prepare(`SELECT c.name as city, o.payment_method as method, o.payment_status as status, COUNT(*) as n, COALESCE(SUM(o.total_paise),0) as total, COALESCE(SUM(o.refund_paise),0) as refunds
      FROM orders o JOIN cities c ON c.id = o.city_id WHERE COALESCE(o.is_test, 0) = 0 GROUP BY c.name, o.payment_method, o.payment_status ORDER BY c.name`)
    .all() as { city: string; method: string; status: string; n: number; total: number; refunds: number }[];
  const codDue = getSqlite().prepare("SELECT COALESCE(SUM(total_paise),0) as n FROM orders WHERE payment_method = 'cod' AND status = 'delivered' AND payment_status = 'paid' AND COALESCE(is_test, 0) = 0").get() as { n: number };
  const online = getSqlite().prepare("SELECT COALESCE(SUM(total_paise),0) as n FROM orders WHERE payment_method = 'razorpay' AND payment_status = 'paid' AND COALESCE(is_test, 0) = 0").get() as { n: number };
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_payments" /></h1>
      <p className="text-sm text-steel"><Tx k="admin_payments_help" /></p>
      <p>{t(lang, "admin_cod_collected", { amount: formatInr(codDue.n) })}</p>
      <p>{t(lang, "admin_razorpay_paid", { amount: formatInr(online.n) })}</p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2 font-medium"><Tx k="admin_city" /></th><th className="font-medium"><Tx k="admin_method" /></th><th className="font-medium"><Tx k="admin_status" /></th><th className="font-medium"><Tx k="admin_orders" /></th><th className="font-medium"><Tx k="total" /></th><th className="font-medium"><Tx k="admin_refunds" /></th></tr></thead>
          <tbody>
            {rows.map((row) => <tr key={`${row.city}${row.method}${row.status}`} className="border-b border-line"><td className="p-2">{row.city}</td><td>{row.method}</td><td>{adminPayStatus(lang, row.status)}</td><td>{row.n}</td><td>{formatInr(row.total)}</td><td>{formatInr(row.refunds)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

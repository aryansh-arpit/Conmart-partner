import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";
import { displayPhone } from "@/lib/phone";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff("customers.read");
  const { q = "" } = await searchParams;
  const rows = getSqlite()
    .prepare("SELECT id, name, phone, gstin, khata_balance_paise as balance, khata_limit_paise as limitPaise FROM customers WHERE phone LIKE @q OR name LIKE @q OR gstin LIKE @q ORDER BY id DESC LIMIT 100")
    .all({ q: `%${q}%` }) as { id: number; name: string; phone: string; gstin: string; balance: number; limitPaise: number }[];
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Customers</h1>
      <form><input name="q" defaultValue={q} placeholder="Phone, name, GSTIN" className="h-11 w-full rounded-lg border border-line px-3" /></form>
      {rows.map((row) => (
        <Link key={row.id} href={`/admin/customers/${row.id}`} className="block rounded-2xl border border-line bg-white p-3 text-sm">
          <p className="font-semibold">{row.name || "Unnamed"} · {row.phone ? displayPhone(row.phone) : "No phone"}</p>
          <p className="text-steel">{row.gstin || "No GSTIN"} · Khata {formatInr(row.balance)} / {formatInr(row.limitPaise)}</p>
        </Link>
      ))}
    </div>
  );
}

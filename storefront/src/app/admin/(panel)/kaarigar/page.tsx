import Link from "next/link";
import { payKaarigar, savePartner } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { kaarigarRows } from "@/lib/phase23-data";
import { formatInr } from "@/lib/money";

const field = "h-11 rounded-lg border border-line px-2";

export default async function KaarigarPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("kaarigar.manage");
  const query = await searchParams;
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const rows = kaarigarRows();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl">Kaarigar partners</h1>
        <div className="flex gap-3 text-sm">
          <Link className="underline" href="/admin/kaarigar/export?format=csv">CSV</Link>
          <Link className="underline" href="/admin/kaarigar/export?format=xlsx">Excel</Link>
        </div>
      </div>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <p className="text-sm text-steel">Customer discount defaults to 1.5% and partner commission to 1% of goods value after discount. Commission is pending when the order is placed and approved after delivery. Saving a partner also keeps a matching coupon. Quote links live at /q/… and referral links at /k/CODE.</p>
      {rows.map((row) => (
        <article key={String(row.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <form action={savePartner} className="grid gap-2 md:grid-cols-4">
            <input type="hidden" name="id" value={String(row.id)} />
            <input name="name" defaultValue={String(row.name)} className={field} />
            <input name="phone" defaultValue={String(row.phone || "")} className={field} />
            <input name="code" defaultValue={String(row.code)} className={field} />
            <select name="cityId" defaultValue={String(row.city_id || "")} className={field}><option value="">All cities</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
            <input name="discount" defaultValue={Number(row.discount_bps) / 100} className={field} />
            <input name="commission" defaultValue={Number(row.commission_bps) / 100} className={field} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> Active</label>
            <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
          </form>
          <p className="text-sm">Earned {formatInr(Number(row.earned || 0))} · Paid {formatInr(Number(row.paid || 0))} · Pending {formatInr(Number(row.pending || 0))}</p>
          <form action={payKaarigar} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={String(row.id)} />
            <input name="amount" placeholder="Payout ₹" className={field} />
            <input name="note" placeholder="Note" className={field} />
            <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Record payout</button>
          </form>
        </article>
      ))}
      <form action={savePartner} className="grid gap-2 md:grid-cols-4">
        <input name="name" required placeholder="Name" className={field} />
        <input name="phone" placeholder="Phone" className={field} />
        <input name="code" required placeholder="Code" className={field} />
        <select name="cityId" className={field}><option value="">All cities</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <input name="discount" defaultValue="1.5" placeholder="Customer discount %" className={field} />
        <input name="commission" defaultValue="1" placeholder="Commission %" className={field} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked /> Active</label>
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add partner</button>
      </form>
    </div>
  );
}

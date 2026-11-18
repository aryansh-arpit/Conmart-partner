import { saveCoupon } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { can } from "@/lib/permissions";

export default async function CouponsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const user = await requireStaff("coupons.read");
  const { ok } = await searchParams;
  const rows = getSqlite().prepare("SELECT * FROM coupons ORDER BY code").all() as Record<string, string | number | null>[];
  const cities = getSqlite().prepare("SELECT id, name FROM cities").all() as { id: number; name: string }[];
  const write = can(user.role, "cities.manage");
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Coupons</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {rows.map((row) => (
        <form key={String(row.id)} action={saveCoupon} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-4">
          <input type="hidden" name="id" value={String(row.id)} />
          <input name="code" defaultValue={String(row.code)} disabled={!write} className="h-11 rounded-lg border border-line px-2" />
          <select name="type" defaultValue={String(row.type)} className="h-11 rounded-lg border border-line px-2"><option value="percent">Percent</option><option value="flat">Flat ₹</option></select>
          <input name="value" defaultValue={row.type === "percent" ? Number(row.value) / 100 : Number(row.value) / 100} className="h-11 rounded-lg border border-line px-2" />
          <input name="min_order" defaultValue={Number(row.min_order_paise) / 100} className="h-11 rounded-lg border border-line px-2" />
          <select name="cityId" defaultValue={String(row.city_id || "")} className="h-11 rounded-lg border border-line px-2"><option value="">All cities</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> Active</label>
          <p className="text-xs text-steel">Used {row.used_count}</p>
          {write ? <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button> : null}
        </form>
      ))}
      {write ? (
        <form action={saveCoupon} className="grid gap-2 md:grid-cols-4">
          <input name="code" placeholder="CODE" required className="h-11 rounded-lg border border-line px-2" />
          <select name="type" className="h-11 rounded-lg border border-line px-2"><option value="percent">Percent</option><option value="flat">Flat ₹</option></select>
          <input name="value" placeholder="1.5 or 50" required className="h-11 rounded-lg border border-line px-2" />
          <input type="hidden" name="active" value="on" />
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add coupon</button>
        </form>
      ) : null}
    </div>
  );
}

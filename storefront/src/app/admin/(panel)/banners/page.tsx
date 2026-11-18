import { saveBanner } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

export default async function BannersPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("content.manage");
  const { ok } = await searchParams;
  const rows = getSqlite().prepare("SELECT * FROM banners ORDER BY sort_order").all() as Record<string, string | number | null>[];
  const cities = getSqlite().prepare("SELECT id, name FROM cities").all() as { id: number; name: string }[];
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Homepage banners</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {rows.map((row) => (
        <form key={String(row.id)} action={saveBanner} className="grid gap-2 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={String(row.id)} />
          <input name="title" defaultValue={String(row.title)} className="h-11 rounded-lg border border-line px-2" />
          <input name="subtitle" defaultValue={String(row.subtitle)} className="h-11 rounded-lg border border-line px-2" />
          <input name="href" defaultValue={String(row.href)} className="h-11 rounded-lg border border-line px-2" />
          <input name="image" defaultValue={String(row.image_url || "")} placeholder="Image URL optional" className="h-11 rounded-lg border border-line px-2" />
          <select name="cityId" defaultValue={String(row.city_id || "")} className="h-11 rounded-lg border border-line px-2"><option value="">All cities</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
          <label className="text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> Active</label>
          <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
        </form>
      ))}
      <form action={saveBanner} className="grid gap-2">
        <input name="title" required placeholder="Title" className="h-11 rounded-lg border border-line px-2" />
        <input name="subtitle" placeholder="Subtitle" className="h-11 rounded-lg border border-line px-2" />
        <input name="href" defaultValue="/" className="h-11 rounded-lg border border-line px-2" />
        <input type="hidden" name="active" value="on" />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add banner</button>
      </form>
    </div>
  );
}

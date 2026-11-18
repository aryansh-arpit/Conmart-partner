import { saveCategory } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("categories.read");
  const { ok } = await searchParams;
  const rows = getSqlite().prepare("SELECT id, name, sort_order as sort, gst_rate_bps as gst, enabled FROM categories ORDER BY sort_order, name").all() as { id: number; name: string; sort: number; gst: number; enabled: number }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Categories</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {rows.map((row) => (
        <form key={row.id} action={saveCategory} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-5">
          <input type="hidden" name="id" value={row.id} />
          <input name="name" defaultValue={row.name} className="h-11 rounded-lg border border-line px-2" />
          <input name="sort" defaultValue={row.sort} className="h-11 rounded-lg border border-line px-2" />
          <input name="gst_rate" defaultValue={row.gst / 100} className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(row.enabled)} /> On</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="apply_gst" /> Apply GST to products</label>
          <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
        </form>
      ))}
      <form action={saveCategory} className="grid gap-2 md:grid-cols-4">
        <input name="name" placeholder="New category" className="h-11 rounded-lg border border-line px-2" />
        <input name="gst_rate" defaultValue="18" className="h-11 rounded-lg border border-line px-2" />
        <input type="hidden" name="enabled" value="on" />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add</button>
      </form>
    </div>
  );
}

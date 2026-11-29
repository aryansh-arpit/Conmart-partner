import { saveFacetDef } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

export default async function FacetsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("settings.manage");
  const { ok } = await searchParams;
  const rows = getSqlite().prepare(`
    SELECT f.id, f.label, f.facet_key as key, f.kind, f.enabled, c.name as category
    FROM facet_defs f JOIN categories c ON c.id = f.category_id
    ORDER BY c.sort_order, c.name, f.sort_order
  `).all() as { id: number; label: string; key: string; kind: string; enabled: number; category: string }[];
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Facets</h1>
      <p className="text-sm text-steel">Each category has its own filters. Turn one off or rename it. Empty filters stay hidden on the shop even when they are on here.</p>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {rows.map((row) => (
        <form key={row.id} action={saveFacetDef} className="grid items-center gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-[1.2fr_1fr_auto_auto]">
          <input type="hidden" name="id" value={row.id} />
          <p className="text-sm"><span className="font-semibold">{row.category}</span> · {row.key} · {row.kind}</p>
          <input name="label" defaultValue={row.label} className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(row.enabled)} /> On</label>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save</button>
        </form>
      ))}
    </div>
  );
}

import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { saveFacetDef } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function FacetsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("settings.manage");
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const rows = getSqlite().prepare(`
    SELECT f.id, f.label, f.facet_key as key, f.kind, f.enabled, c.name as category
    FROM facet_defs f JOIN categories c ON c.id = f.category_id
    ORDER BY c.sort_order, c.name, f.sort_order
  `).all() as { id: number; label: string; key: string; kind: string; enabled: number; category: string }[];
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_facets" /></h1>
      <p className="text-sm text-steel"><Tx k="admin_facets_help" /></p>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      {rows.map((row) => (
        <form key={row.id} action={saveFacetDef} className="grid items-center gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-[1.2fr_1fr_auto_auto]">
          <input type="hidden" name="id" value={row.id} />
          <p className="text-sm"><span className="font-semibold">{row.category}</span> · {row.key} · {row.kind}</p>
          <input name="label" defaultValue={row.label} className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(row.enabled)} /> <Tx k="admin_on" /></label>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_save" /></button>
        </form>
      ))}
    </div>
  );
}

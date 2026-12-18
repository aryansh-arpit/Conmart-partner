import { saveCategory } from "@/lib/actions/admin";
import { buildCategoryTree, descendantIds, flattenCategoryTree, type CategoryNode, type CategoryRow } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("categories.read");
  const { ok, error } = await searchParams;
  const rows = getSqlite()
    .prepare(`SELECT id, parent_id as parentId, name, slug, sort_order as sort, gst_rate_bps as gst, enabled, image_url as imageUrl, description FROM categories ORDER BY sort_order, name`)
    .all() as CategoryRow[];
  const tree = buildCategoryTree(rows);
  return (
    <div className="space-y-4">
      <h1 className="display text-3xl sm:text-4xl">Categories</h1>
      {ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{ok}</p> : null}
      {error ? <p className="text-sm text-bad">{error}</p> : null}
      <CategoryForm rows={rows} title="New category" />
      {tree.map((node) => <CategoryNodeView key={node.id} node={node} rows={rows} />)}
    </div>
  );
}

function CategoryNodeView({ node, rows }: { node: CategoryNode; rows: CategoryRow[] }) {
  return (
    <details open={node.depth === 0} className="rounded-2xl border border-line bg-white" style={{ marginLeft: node.depth ? 16 : 0 }}>
      <summary className="cursor-pointer list-none px-3 py-3 font-semibold">
        <span className="mr-2 inline-block h-8 w-8 overflow-hidden rounded-lg bg-paper align-middle">
          {node.imageUrl ? <img src={node.imageUrl} alt="" className="h-8 w-8 object-cover" /> : null}
        </span>
        {node.name}
        <span className="ml-2 text-xs font-normal text-steel">{node.enabled ? "On" : "Off"} · {node.children.length} sub</span>
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <CategoryForm rows={rows} category={node} />
        <CategoryForm rows={rows} parentId={node.id} title={`Add sub-category under ${node.name}`} />
        {node.children.map((child) => <CategoryNodeView key={child.id} node={child} rows={rows} />)}
      </div>
    </details>
  );
}

function CategoryForm({ rows, category, parentId, title }: { rows: CategoryRow[]; category?: CategoryNode; parentId?: number; title?: string }) {
  const blocked = new Set(category ? descendantIds(rows, category.id) : []);
  const parents = flattenCategoryTree(buildCategoryTree(rows)).filter((row) => !blocked.has(row.id));
  return (
    <form action={saveCategory} className="grid gap-2 rounded-xl border border-line p-3 md:grid-cols-2">
      {title ? <p className="font-semibold md:col-span-2">{title}</p> : null}
      {category ? <input type="hidden" name="id" value={category.id} /> : null}
      <input name="name" required defaultValue={category?.name || ""} placeholder="Name" className="h-11 rounded-lg border border-line px-2 text-base" />
      <input name="slug" defaultValue={category?.slug || ""} placeholder="Slug" className="h-11 rounded-lg border border-line px-2 text-base" />
      <select name="parent_id" defaultValue={String(category?.parentId || parentId || "")} className="h-11 rounded-lg border border-line px-2 text-base">
        <option value="">No parent</option>
        {parents.map((row) => <option key={row.id} value={row.id}>{"— ".repeat(row.depth)}{row.name}</option>)}
      </select>
      <input name="sort" defaultValue={category?.sort ?? 0} aria-label="Sort" className="h-11 rounded-lg border border-line px-2 text-base" />
      <input name="gst_rate" defaultValue={(category ? category.gst / 100 : 18).toString()} aria-label="GST percent" className="h-11 rounded-lg border border-line px-2 text-base" />
      <input name="description" defaultValue={category?.description || ""} placeholder="Description" className="h-11 rounded-lg border border-line px-2 text-base" />
      <input name="image_url" defaultValue={category?.imageUrl || ""} placeholder="Image URL" className="h-11 rounded-lg border border-line px-2 text-base" />
      <input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
      {category ? (
        <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(category.enabled)} /> Enabled</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="apply_gst" /> Apply GST to products</label>
        </>
      ) : <input type="hidden" name="enabled" value="on" />}
      <button className="h-11 rounded-lg bg-navy text-sm font-semibold text-white">{category ? "Save" : "Add"}</button>
    </form>
  );
}

import Link from "next/link";
import { ImportDrop } from "@/components/admin-import";
import { archiveProductAction, autoGroupAction, bulkEditAction, duplicateProductAction, quickSetPrice, quickSetStock, restoreProductAction, toggleProduct } from "@/lib/actions/admin-phase1";
import { adminHref, listAdminProducts, listImportRuns } from "@/lib/admin-phase1";
import { resolveAdminScope } from "@/lib/admin-scope";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";
import { can } from "@/lib/permissions";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireStaff("products.read");
  const query = await searchParams;
  const scope = await resolveAdminScope(query);
  const cityId = user.storeId ? 0 : scope.cityId;
  const storeId = user.storeId || scope.storeId;
  const page = Math.max(1, Number(query.page || 1) || 1);
  const perPage = query.per === "50" ? 50 : 25;
  const listed = listAdminProducts({
    q: query.q || "",
    categoryId: Number(query.category || 0) || 0,
    stock: query.stock || "all",
    enabled: query.enabled || "all",
    images: query.images || "",
    sort: query.sort || "name",
    page,
    perPage,
    cityId,
    storeId,
    archived: query.archived === "1",
  });
  const owner = can(user.role, "cities.manage");
  const stockEditor = can(user.role, "products.stock");
  const categories = getSqlite().prepare(`SELECT id, name, parent_id as parentId FROM categories ORDER BY name`).all() as { id: number; name: string; parentId: number | null }[];
  const stores = getSqlite()
    .prepare(`SELECT id, name, city_id as cityId FROM stores WHERE enabled = 1 AND (? = 0 OR city_id = ?) AND (? = 0 OR id = ?) ORDER BY name`)
    .all(cityId, cityId, storeId, storeId) as { id: number; name: string; cityId: number }[];
  const keep = { city: cityId, store: storeId, q: query.q || "", category: query.category || "", stock: query.stock || "", enabled: query.enabled || "", images: query.images || "", sort: query.sort || "", per: String(perPage), archived: query.archived || "" };
  const here = adminHref("/admin/products", keep, { page: listed.page });
  const pages = Math.max(1, Math.ceil(listed.total / listed.perPage));
  const runs = owner ? listImportRuns() : [];
  const priceRupees = (paise: number) => (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="display text-3xl sm:text-4xl">Products</h1>
        <div className="flex flex-wrap gap-3 text-sm font-semibold">
          <a href={adminHref("/admin/products/export", { city: cityId, store: storeId, category: query.category || "" })}>CSV</a>
          <a href={adminHref("/admin/products/export", { city: cityId, store: storeId, category: query.category || "", format: "xlsx" })}>Excel</a>
          <a href="/admin/products/export?format=xlsx&template=1">Template</a>
          {owner ? <Link href="/admin/products/new">New</Link> : null}
          <Link href={adminHref("/admin/products", keep, { archived: query.archived === "1" ? "" : "1", page: "" })}>{query.archived === "1" ? "Active" : "Archived"}</Link>
        </div>
      </div>
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.ok}</p> : null}
      {query.error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-bad">{query.error}</p> : null}
      <form className="grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="city" value={cityId} />
        <input type="hidden" name="store" value={storeId} />
        {query.archived === "1" ? <input type="hidden" name="archived" value="1" /> : null}
        <input name="q" defaultValue={query.q || ""} placeholder="Name, SKU, brand" className="h-11 rounded-lg border border-line px-3 text-base" />
        <select name="category" defaultValue={query.category || ""} className="h-11 rounded-lg border border-line px-2 text-base">
          <option value="">All categories</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.parentId ? `– ${category.name}` : category.name}</option>)}
        </select>
        <select name="stock" defaultValue={query.stock || "all"} className="h-11 rounded-lg border border-line px-2 text-base">
          <option value="all">All stock</option>
          <option value="in">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </select>
        <select name="enabled" defaultValue={query.enabled || "all"} className="h-11 rounded-lg border border-line px-2 text-base">
          <option value="all">Enabled and disabled</option>
          <option value="on">Enabled</option>
          <option value="off">Disabled</option>
        </select>
        <select name="images" defaultValue={query.images || ""} className="h-11 rounded-lg border border-line px-2 text-base">
          <option value="">All images</option>
          <option value="missing">Missing images</option>
        </select>
        <select name="sort" defaultValue={query.sort || "name"} className="h-11 rounded-lg border border-line px-2 text-base">
          <option value="name">Name</option>
          <option value="price_asc">Price low to high</option>
          <option value="price_desc">Price high to low</option>
          <option value="stock">Stock</option>
          <option value="newest">Newest</option>
        </select>
        <select name="per" defaultValue={String(perPage)} className="h-11 rounded-lg border border-line px-2 text-base">
          <option value="25">25 / page</option>
          <option value="50">50 / page</option>
        </select>
        <button className="h-11 rounded-lg bg-navy text-sm font-semibold text-white">Filter</button>
      </form>
      {owner ? <ImportDrop stores={stores} cityId={cityId} /> : null}
      {owner ? (
        <div className="flex flex-wrap gap-2" data-auto-group>
          <form action={autoGroupAction}>
            <input type="hidden" name="dryRun" value="1" />
            <button className="h-11 rounded-lg border border-line bg-white px-3 text-sm font-semibold">Preview Auto-Group</button>
          </form>
          <form action={autoGroupAction}>
            <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Auto-Group Products</button>
          </form>
          <Link href="/admin/product-analyzer" className="inline-flex h-11 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">Product Analyzer</Link>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/product-analyzer" className="inline-flex h-11 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">Product Analyzer</Link>
        </div>
      )}
      <p className="text-sm text-steel">{listed.total} products · page {listed.page} of {pages}</p>
      <form id="bulk" action={bulkEditAction} />
      <input form="bulk" type="hidden" name="return" value={here} />
      <input form="bulk" type="hidden" name="cityId" value={cityId} />
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <thead className="border-b border-line text-steel">
            <tr>
              <th className="p-2" />
              <th className="p-2">Item</th>
              <th>Category</th>
              <th>Price</th>
              <th>Stock</th>
              <th>Active</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {listed.rows.map((row) => (
              <tr key={row.id} className="border-b border-line align-top">
                <td className="p-2">{owner ? <input form="bulk" type="checkbox" name="ids" value={row.id} aria-label={`Select ${row.name}`} className="mt-3 h-5 w-5" /> : null}</td>
                <td className="p-2">
                  <div className="flex gap-2">
                    {row.image ? <img src={row.image} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-paper text-[10px] text-steel">No image</span>}
                    <div>
                      <Link href={`/admin/products/${row.id}`} className="font-semibold">{row.name}</Link>
                      <p className="text-xs text-steel">{row.sku}{row.brand ? ` · ${row.brand}` : ""}</p>
                    </div>
                  </div>
                </td>
                <td className="p-2">{row.category || "—"}</td>
                <td className="p-2">
                  {owner ? (
                    <form action={quickSetPrice} className="flex gap-1">
                      <input type="hidden" name="return" value={here} />
                      <input type="hidden" name="variantId" value={row.variantId} />
                      <input type="hidden" name="cityId" value={cityId} />
                      <input name="price" defaultValue={priceRupees(row.price)} aria-label={`Price for ${row.name}`} className="h-11 w-24 rounded-lg border border-line px-2 text-base" />
                      <button className="h-11 rounded-lg border border-line px-2">Save</button>
                    </form>
                  ) : formatInr(row.price)}
                </td>
                <td className="p-2">
                  {stockEditor && stores.length ? (
                    <form action={quickSetStock} className="flex flex-wrap gap-1">
                      <input type="hidden" name="return" value={here} />
                      <input type="hidden" name="variantId" value={row.variantId} />
                      {stores.length === 1 ? <input type="hidden" name="storeId" value={stores[0].id} /> : (
                        <select name="storeId" defaultValue={String(stores[0].id)} className="h-11 max-w-32 rounded-lg border border-line px-1 text-base" aria-label={`Store for ${row.name}`}>
                          {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
                        </select>
                      )}
                      <input name="qty" defaultValue={row.qty} aria-label={`Stock for ${row.name}`} className="h-11 w-20 rounded-lg border border-line px-2 text-base" />
                      <button className="h-11 rounded-lg border border-line px-2">Save</button>
                    </form>
                  ) : row.qty}
                </td>
                <td className="p-2">
                  {owner && query.archived !== "1" ? (
                    <form action={toggleProduct}>
                      <input type="hidden" name="return" value={here} />
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="enabled" value={row.enabled ? "0" : "1"} />
                      <button className={`h-11 rounded-lg px-3 text-xs font-semibold ${row.enabled ? "bg-navy text-white" : "border border-line"}`}>{row.enabled ? "On" : "Off"}</button>
                    </form>
                  ) : row.enabled ? "On" : "Off"}
                </td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/admin/products/${row.id}`} className="inline-flex h-11 items-center font-semibold text-navy">Edit</Link>
                    {owner && query.archived !== "1" ? (
                      <form action={duplicateProductAction}><input type="hidden" name="id" value={row.id} /><button className="h-11 font-semibold text-navy">Duplicate</button></form>
                    ) : null}
                    {owner && query.archived !== "1" ? (
                      <form action={archiveProductAction}><input type="hidden" name="return" value={here} /><input type="hidden" name="id" value={row.id} /><button className="h-11 text-bad">Archive</button></form>
                    ) : null}
                    {owner && query.archived === "1" ? (
                      <form action={restoreProductAction}><input type="hidden" name="return" value={here} /><input type="hidden" name="id" value={row.id} /><button className="h-11 font-semibold text-navy">Restore</button></form>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!listed.rows.length ? <p className="text-sm text-steel">No products match these filters.</p> : null}
      <div className="flex flex-wrap gap-2 text-sm font-semibold">
        {listed.page > 1 ? <Link className="inline-flex h-11 items-center rounded-lg border border-line px-3" href={adminHref("/admin/products", keep, { page: listed.page - 1 })}>Previous</Link> : null}
        {listed.page < pages ? <Link className="inline-flex h-11 items-center rounded-lg border border-line px-3" href={adminHref("/admin/products", keep, { page: listed.page + 1 })}>Next</Link> : null}
      </div>
      {owner && query.archived !== "1" ? (
        <div className="z-10 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3 shadow-sm lg:sticky lg:bottom-2">
          <select form="bulk" name="op" className="h-11 rounded-lg border border-line px-2 text-base" aria-label="Bulk action">
            <option value="enable">Enable</option>
            <option value="disable">Disable</option>
            <option value="category">Set category</option>
            <option value="gst">Set GST %</option>
            <option value="price">Adjust price %</option>
            <option value="archive">Archive</option>
          </select>
          <select form="bulk" name="categoryId" className="h-11 max-w-48 rounded-lg border border-line px-2 text-base" aria-label="Bulk category">
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <input form="bulk" name="gst" placeholder="GST %" className="h-11 w-24 rounded-lg border border-line px-2 text-base" />
          <input form="bulk" name="percent" placeholder="Price %" className="h-11 w-24 rounded-lg border border-line px-2 text-base" />
          <button form="bulk" className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Apply to selected</button>
        </div>
      ) : null}
      {owner ? (
        <section className="rounded-2xl border border-line bg-white p-3 text-sm">
          <h2 className="font-semibold">Import history</h2>
          {!runs.length ? <p className="text-steel">No imports yet.</p> : null}
          {runs.map((run) => (
            <p key={run.id} className="mt-1">
              <Link href={`/admin/products/import?run=${run.id}`} className="font-semibold text-navy">{run.filename || `Import ${run.id}`}</Link>
              {" · "}{run.status} · {run.storeName || "no store"} · {run.createdCount} created · {run.updatedCount} updated · {run.errorCount} errors
            </p>
          ))}
        </section>
      ) : null}
    </div>
  );
}

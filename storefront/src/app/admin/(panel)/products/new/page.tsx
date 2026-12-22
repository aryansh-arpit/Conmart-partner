import { Tx } from "@/components/language";
import { saveProduct } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function NewProductPage() {
  await requireStaff("cities.manage");
  const lang = await readStaffLang("admin");
  const categories = getSqlite().prepare(`SELECT id, name, parent_id as parentId FROM categories ORDER BY name`).all() as { id: number; name: string; parentId: number | null }[];
  const stores = getSqlite().prepare(`SELECT id, name FROM stores WHERE enabled = 1 ORDER BY name`).all() as { id: number; name: string }[];
  return (
    <form action={saveProduct} className="max-w-xl space-y-3">
      <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_new_product" /></h1>
      <p className="text-sm text-steel"><Tx k="admin_new_product_help" /></p>
      <input name="name" required placeholder={t(lang, "name")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="sku" placeholder="SKU" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="price" required placeholder={t(lang, "admin_price_rs")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="brand" placeholder={t(lang, "brand")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="size" placeholder={t(lang, "admin_size")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="grade" placeholder={t(lang, "admin_grade")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="hsn" placeholder="HSN" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <textarea name="summary" placeholder={t(lang, "admin_short_summary")} className="w-full rounded-lg border border-line p-3 text-base" />
      <textarea name="details" placeholder={t(lang, "admin_full_details")} className="min-h-32 w-full rounded-lg border border-line p-3 text-base" />
      <select name="categoryId" className="h-11 w-full rounded-lg border border-line px-2 text-base">{categories.map((category) => <option key={category.id} value={category.id}>{category.parentId ? `– ${category.name}` : category.name}</option>)}</select>
      <input name="gst_rate" defaultValue="18" placeholder={t(lang, "admin_gst_pct")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <div className="grid grid-cols-2 gap-2">
        <input name="min_order_qty" defaultValue="1" aria-label={t(lang, "admin_min_qty")} className="h-11 rounded-lg border border-line px-3 text-base" />
        <input name="max_order_qty" placeholder={t(lang, "admin_max_qty_ph")} aria-label={t(lang, "admin_max_qty")} className="h-11 rounded-lg border border-line px-3 text-base" />
      </div>
      <select name="stock_store_id" className="h-11 w-full rounded-lg border border-line px-2 text-base" aria-label={t(lang, "admin_open_stock_store")}>
        <option value="">{t(lang, "admin_no_open_stock")}</option>
        {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
      </select>
      <input name="stock_qty" defaultValue="0" aria-label={t(lang, "admin_open_qty")} className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked /> <Tx k="admin_enabled" /></label>
      <button className="h-11 rounded-lg bg-coral-dk px-4 font-medium text-white"><Tx k="admin_save" /></button>
    </form>
  );
}

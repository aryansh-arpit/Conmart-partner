import { saveProduct } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

export default async function NewProductPage() {
  await requireStaff("cities.manage");
  const categories = getSqlite().prepare(`SELECT id, name, parent_id as parentId FROM categories ORDER BY name`).all() as { id: number; name: string; parentId: number | null }[];
  const stores = getSqlite().prepare(`SELECT id, name FROM stores WHERE enabled = 1 ORDER BY name`).all() as { id: number; name: string }[];
  return (
    <form action={saveProduct} className="max-w-xl space-y-3">
      <h1 className="display text-3xl sm:text-4xl">New product</h1>
      <p className="text-sm text-steel">Stock starts at the quantity you enter for the store you pick. Leave it at 0 until goods are received.</p>
      <input name="name" required placeholder="Name" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="sku" placeholder="SKU" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="price" required placeholder="Price ₹" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="brand" placeholder="Brand" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="size" placeholder="Size" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="grade" placeholder="Grade" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <input name="hsn" placeholder="HSN" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <textarea name="summary" placeholder="Short summary" className="w-full rounded-lg border border-line p-3 text-base" />
      <textarea name="details" placeholder="Full details" className="min-h-32 w-full rounded-lg border border-line p-3 text-base" />
      <select name="categoryId" className="h-11 w-full rounded-lg border border-line px-2 text-base">{categories.map((category) => <option key={category.id} value={category.id}>{category.parentId ? `– ${category.name}` : category.name}</option>)}</select>
      <input name="gst_rate" defaultValue="18" placeholder="GST %" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <div className="grid grid-cols-2 gap-2">
        <input name="min_order_qty" defaultValue="1" aria-label="Minimum order quantity" className="h-11 rounded-lg border border-line px-3 text-base" />
        <input name="max_order_qty" placeholder="Max qty" aria-label="Maximum order quantity" className="h-11 rounded-lg border border-line px-3 text-base" />
      </div>
      <select name="stock_store_id" className="h-11 w-full rounded-lg border border-line px-2 text-base" aria-label="Opening stock store">
        <option value="">No opening stock</option>
        {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
      </select>
      <input name="stock_qty" defaultValue="0" aria-label="Opening quantity" className="h-11 w-full rounded-lg border border-line px-3 text-base" />
      <label className="flex gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked /> Enabled</label>
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save</button>
    </form>
  );
}

import { saveProduct } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { listCategories } from "@/lib/read";

export default async function NewProductPage() {
  await requireStaff("cities.manage");
  const categories = listCategories();
  return (
    <form action={saveProduct} className="max-w-xl space-y-3">
      <h1 className="display text-4xl">New product</h1>
      <input name="name" required placeholder="Name" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="sku" placeholder="SKU" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="price" required placeholder="Price ₹" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="brand" placeholder="Brand" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="size" placeholder="Size" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="grade" placeholder="Grade" className="h-11 w-full rounded-lg border border-line px-3" />
      <textarea name="summary" placeholder="Short summary" className="w-full rounded-lg border border-line p-3" />
      <textarea name="details" placeholder="Full details" className="min-h-32 w-full rounded-lg border border-line p-3" />
      <select name="categoryId" className="h-11 w-full rounded-lg border border-line px-2">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
      <input name="gst_rate" defaultValue="18" placeholder="GST %" className="h-11 w-full rounded-lg border border-line px-3" />
      <label className="flex gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked /> Enabled</label>
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save</button>
    </form>
  );
}

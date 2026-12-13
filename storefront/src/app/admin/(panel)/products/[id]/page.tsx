import { notFound } from "next/navigation";
import { addFaq, addImage, saveCityPrice, saveProduct, saveStock, saveVariant } from "@/lib/actions/admin";
import { uploadProductImage } from "@/lib/actions/phase2";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { can } from "@/lib/permissions";

export default async function EditProduct({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const user = await requireStaff("products.read");
  const { id } = await params;
  const { ok } = await searchParams;
  const product = getSqlite().prepare("SELECT * FROM products WHERE id = ?").get(Number(id)) as Record<string, string | number> | undefined;
  if (!product) notFound();
  const variantRows = getSqlite().prepare("SELECT * FROM variants WHERE product_id = ?").all(product.id) as Record<string, string | number>[];
  const categories = getSqlite().prepare("SELECT id, name FROM categories ORDER BY name").all() as { id: number; name: string }[];
  const selected = getSqlite().prepare("SELECT category_id as id FROM product_categories WHERE product_id = ? LIMIT 1").get(product.id) as { id: number } | undefined;
  const stores = getSqlite().prepare("SELECT id, name FROM stores ORDER BY name").all() as { id: number; name: string }[];
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const faqs = getSqlite().prepare("SELECT question, answer FROM faqs WHERE product_id = ?").all(product.id) as { question: string; answer: string }[];
  const images = getSqlite().prepare("SELECT url FROM product_images WHERE product_id = ?").all(product.id) as { url: string }[];
  const owner = can(user.role, "cities.manage");
  return (
    <div className="space-y-6">
      {ok ? <p className="text-sm">{ok}</p> : null}
      <h1 className="display text-4xl">{product.name}</h1>
      {owner ? (
        <form action={saveProduct} className="grid gap-2 md:grid-cols-2">
          <input type="hidden" name="id" value={String(product.id)} />
          <input name="name" defaultValue={String(product.name)} className="h-11 rounded-lg border border-line px-3" />
          <input name="sku" defaultValue={String(product.sku)} className="h-11 rounded-lg border border-line px-3" />
          <input name="brand" defaultValue={String(product.brand)} className="h-11 rounded-lg border border-line px-3" />
          <input name="hsn" defaultValue={String(product.hsn)} placeholder="HSN" className="h-11 rounded-lg border border-line px-3" />
          <input name="gst_rate" defaultValue={Number(product.gst_rate_bps) / 100} className="h-11 rounded-lg border border-line px-3" />
          <input name="weight_grams" defaultValue={String(product.weight_grams)} className="h-11 rounded-lg border border-line px-3" />
          <textarea name="summary" defaultValue={String(product.summary)} className="md:col-span-2 min-h-20 rounded-lg border border-line p-3" />
          <textarea name="details" defaultValue={String(product.details_html)} className="md:col-span-2 min-h-32 rounded-lg border border-line p-3" />
          <select name="categoryId" defaultValue={String(selected?.id || "")} className="h-11 rounded-lg border border-line px-2">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(product.enabled)} /> Enabled</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="featured" defaultChecked={Boolean(product.featured)} /> Featured</label>
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Save product</button>
        </form>
      ) : null}
      <section className="space-y-3">
        <h2 className="font-semibold">Variants, brand / size / grade</h2>
        {variantRows.map((variant) => (
          <div key={String(variant.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <form action={saveVariant} className="grid gap-2 md:grid-cols-4">
              <input type="hidden" name="id" value={String(variant.id)} />
              <input type="hidden" name="productId" value={String(product.id)} />
              <input type="hidden" name="enabled" value="on" />
              <input name="name" defaultValue={String(variant.name)} className="h-11 rounded-lg border border-line px-2" />
              <input name="brand" defaultValue={String(variant.brand)} placeholder="Brand" className="h-11 rounded-lg border border-line px-2" />
              <input name="size" defaultValue={String(variant.size)} placeholder="Size" className="h-11 rounded-lg border border-line px-2" />
              <input name="grade" defaultValue={String(variant.grade)} placeholder="Grade" className="h-11 rounded-lg border border-line px-2" />
              <input name="price" defaultValue={(Number(variant.price_paise) / 100).toString()} className="h-11 rounded-lg border border-line px-2" />
              {owner ? <button className="h-11 rounded-lg bg-navy text-sm text-white">Save variant</button> : null}
            </form>
            {stores.map((store) => {
              const stock = getSqlite().prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number } | undefined;
              return (
                <form key={store.id} action={saveStock} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="productId" value={String(product.id)} />
                  <input type="hidden" name="variantId" value={String(variant.id)} />
                  <input type="hidden" name="storeId" value={store.id} />
                  <span className="w-48">{store.name}</span>
                  <input name="qty" defaultValue={stock?.qty ?? 0} className="h-11 w-24 rounded-lg border border-line px-2" />
                  <label className="flex items-center gap-1"><input type="checkbox" name="inStock" defaultChecked={(stock?.qty ?? 0) > 0} /> In stock</label>
                  <button className="h-11 rounded-lg border border-line px-3">Save stock</button>
                </form>
              );
            })}
            {owner ? cities.map((city) => {
              const price = getSqlite().prepare("SELECT price_paise as price FROM city_prices WHERE variant_id = ? AND city_id = ?").get(variant.id, city.id) as { price: number } | undefined;
              return (
                <form key={city.id} action={saveCityPrice} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="productId" value={String(product.id)} />
                  <input type="hidden" name="variantId" value={String(variant.id)} />
                  <input type="hidden" name="cityId" value={city.id} />
                  <span className="w-32 text-sm">{city.name} price</span>
                  <input name="price" defaultValue={price ? price.price / 100 : ""} placeholder="Uses base if blank" className="h-11 w-40 rounded-lg border border-line px-2" />
                  <button className="h-11 rounded-lg border border-line px-3 text-sm">Save city price</button>
                </form>
              );
            }) : null}
          </div>
        ))}
        {owner ? (
          <form action={saveVariant} className="grid gap-2 md:grid-cols-4">
            <input type="hidden" name="productId" value={String(product.id)} />
            <input name="name" placeholder="New variant name" className="h-11 rounded-lg border border-line px-2" />
            <input name="size" placeholder="Size" className="h-11 rounded-lg border border-line px-2" />
            <input name="grade" placeholder="Grade" className="h-11 rounded-lg border border-line px-2" />
            <input name="price" placeholder="Price ₹" required className="h-11 rounded-lg border border-line px-2" />
            <input type="hidden" name="enabled" value="on" />
            <button className="h-11 rounded-lg bg-navy text-sm text-white">Add variant</button>
          </form>
        ) : null}
      </section>
      <section>
        <h2 className="font-semibold">Images</h2>
        <ul className="text-xs text-steel">{images.map((image) => <li key={image.url} className="truncate">{image.url}</li>)}</ul>
        {owner ? <form action={uploadProductImage} className="mt-2 flex flex-wrap gap-2"><input type="hidden" name="productId" value={String(product.id)} /><input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" /><button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Upload image</button></form> : null}
        {owner ? <form action={addImage} className="mt-2 flex gap-2"><input type="hidden" name="productId" value={String(product.id)} /><input name="url" placeholder="https:// image URL" className="h-11 flex-1 rounded-lg border border-line px-2" /><button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Add</button></form> : null}
      </section>
      <section>
        <h2 className="font-semibold">FAQs</h2>
        {faqs.map((faq) => <p key={faq.question} className="text-sm"><strong>{faq.question}</strong> {faq.answer}</p>)}
        {owner ? <form action={addFaq} className="mt-2 space-y-2"><input type="hidden" name="productId" value={String(product.id)} /><input name="question" placeholder="Question" className="h-11 w-full rounded-lg border border-line px-2" /><textarea name="answer" placeholder="Answer" className="w-full rounded-lg border border-line p-2" /><button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Add FAQ</button></form> : null}
      </section>
    </div>
  );
}

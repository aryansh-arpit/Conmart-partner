import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { addFaq, saveCityPrice, saveProduct, saveStock, saveVariant } from "@/lib/actions/admin";
import { imageAction, restoreProductAction, uploadProductImages } from "@/lib/actions/admin-phase1";
import { minOrderQtyOf } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { can } from "@/lib/permissions";

export default async function EditProduct({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("products.read");
  const { id } = await params;
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const product = getSqlite().prepare("SELECT * FROM products WHERE id = ?").get(Number(id)) as Record<string, string | number | null> | undefined;
  if (!product) notFound();
  const variantRows = getSqlite().prepare("SELECT * FROM variants WHERE product_id = ? ORDER BY id").all(product.id) as Record<string, string | number | null>[];
  const categories = getSqlite().prepare("SELECT id, name, parent_id as parentId FROM categories ORDER BY name").all() as { id: number; name: string; parentId: number | null }[];
  const selected = getSqlite().prepare("SELECT category_id as id FROM product_categories WHERE product_id = ? LIMIT 1").get(product.id) as { id: number } | undefined;
  const stores = getSqlite().prepare("SELECT id, name FROM stores ORDER BY name").all() as { id: number; name: string }[];
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const faqs = getSqlite().prepare("SELECT question, answer FROM faqs WHERE product_id = ?").all(product.id) as { question: string; answer: string }[];
  const images = getSqlite().prepare("SELECT id, url, sort_order as sortOrder, is_cover as isCover FROM product_images WHERE product_id = ? ORDER BY sort_order, id").all(product.id) as { id: number; url: string; sortOrder: number; isCover: number }[];
  const owner = can(user.role, "cities.manage");
  return (
    <div className="space-y-6">
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <h1 className="display text-3xl font-semibold sm:text-4xl">{product.name}</h1>
      {product.deleted_at ? (
        <form action={restoreProductAction} className="rounded-xl bg-white p-3 text-sm">
          <Tx k="admin_archived_product" />
          {owner ? <><input type="hidden" name="id" value={String(product.id)} /><button className="ml-2 font-medium text-navy"><Tx k="admin_restore" /></button></> : null}
        </form>
      ) : null}
      {owner ? (
        <form action={saveProduct} className="grid gap-2 md:grid-cols-2">
          <input type="hidden" name="id" value={String(product.id)} />
          <input name="name" defaultValue={String(product.name)} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="sku" defaultValue={String(product.sku || "")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="brand" defaultValue={String(product.brand || "")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="hsn" defaultValue={String(product.hsn || "")} placeholder="HSN" className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="gst_rate" defaultValue={Number(product.gst_rate_bps) / 100} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="weight_grams" defaultValue={String(product.weight_grams || 0)} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="min_order_qty" defaultValue={String(minOrderQtyOf(product.min_order_qty == null ? null : Number(product.min_order_qty)))} aria-label={t(lang, "admin_min_qty")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="max_order_qty" defaultValue={product.max_order_qty == null ? "" : String(product.max_order_qty)} placeholder={t(lang, "admin_max_qty_ph")} aria-label={t(lang, "admin_max_qty")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <textarea name="summary" defaultValue={String(product.summary || "")} className="min-h-20 rounded-lg border border-line p-3 text-base md:col-span-2" />
          <textarea name="details" defaultValue={String(product.details_html || "")} className="min-h-32 rounded-lg border border-line p-3 text-base md:col-span-2" />
          <select name="categoryId" defaultValue={String(selected?.id || "")} className="h-11 rounded-lg border border-line px-2 text-base">{categories.map((category) => <option key={category.id} value={category.id}>{category.parentId ? `– ${category.name}` : category.name}</option>)}</select>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(product.enabled)} /> <Tx k="admin_enabled" /></label>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="featured" defaultChecked={Boolean(product.featured)} /> <Tx k="admin_featured" /></label>
          <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_save_product" /></button>
        </form>
      ) : null}
      <section>
        <h2 className="font-semibold"><Tx k="admin_images" /></h2>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((image) => (
            <figure key={image.id} className="rounded-xl border border-line bg-white p-2">
              <img src={image.url} alt="" className="h-28 w-full rounded-lg object-cover" />
              <p className="mt-1 text-xs text-steel">{image.isCover ? t(lang, "admin_cover") : t(lang, "admin_image_order", { n: image.sortOrder })}</p>
              {owner ? (
                <div className="mt-1 flex flex-wrap gap-1 text-xs">
                  <form action={imageAction}><input type="hidden" name="productId" value={String(product.id)} /><input type="hidden" name="imageId" value={image.id} /><input type="hidden" name="op" value="up" /><button className="h-9 rounded border border-line px-2 font-medium"><Tx k="admin_up" /></button></form>
                  <form action={imageAction}><input type="hidden" name="productId" value={String(product.id)} /><input type="hidden" name="imageId" value={image.id} /><input type="hidden" name="op" value="down" /><button className="h-9 rounded border border-line px-2 font-medium"><Tx k="admin_down" /></button></form>
                  <form action={imageAction}><input type="hidden" name="productId" value={String(product.id)} /><input type="hidden" name="imageId" value={image.id} /><input type="hidden" name="op" value="cover" /><button className="h-9 rounded border border-line px-2 font-medium"><Tx k="admin_cover" /></button></form>
                  <form action={imageAction}><input type="hidden" name="productId" value={String(product.id)} /><input type="hidden" name="imageId" value={image.id} /><input type="hidden" name="op" value="delete" /><button className="h-9 rounded border border-bad px-2 font-medium text-bad"><Tx k="admin_delete" /></button></form>
                </div>
              ) : null}
            </figure>
          ))}
        </div>
        {owner ? (
          <form action={uploadProductImages} className="mt-3 space-y-2">
            <input type="hidden" name="productId" value={String(product.id)} />
            <input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple className="text-sm" />
            <input name="url" placeholder={t(lang, "admin_image_url_ph")} className="h-11 w-full rounded-lg border border-line px-2 text-base" />
            <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_add_images" /></button>
          </form>
        ) : null}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold"><Tx k="admin_variants_stock" /></h2>
        {variantRows.map((variant) => (
          <div key={String(variant.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <form action={saveVariant} className="grid gap-2 md:grid-cols-4">
              <input type="hidden" name="id" value={String(variant.id)} />
              <input type="hidden" name="productId" value={String(product.id)} />
              <input type="hidden" name="enabled" value="on" />
              <input name="name" defaultValue={String(variant.name || "")} className="h-11 rounded-lg border border-line px-2 text-base" />
              <input name="sku" defaultValue={String(variant.sku || "")} placeholder="SKU" className="h-11 rounded-lg border border-line px-2 text-base" />
              <input name="brand" defaultValue={String(variant.brand || "")} placeholder={t(lang, "brand")} className="h-11 rounded-lg border border-line px-2 text-base" />
              <input name="size" defaultValue={String(variant.size || "")} placeholder={t(lang, "admin_size")} className="h-11 rounded-lg border border-line px-2 text-base" />
              <input name="grade" defaultValue={String(variant.grade || "")} placeholder={t(lang, "admin_grade")} className="h-11 rounded-lg border border-line px-2 text-base" />
              <input name="price" defaultValue={(Number(variant.price_paise) / 100).toString()} className="h-11 rounded-lg border border-line px-2 text-base" />
              {owner ? <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_variant" /></button> : null}
            </form>
            {stores.map((store) => {
              const stock = getSqlite().prepare("SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?").get(variant.id, store.id) as { qty: number } | undefined;
              return (
                <form key={store.id} action={saveStock} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="productId" value={String(product.id)} />
                  <input type="hidden" name="variantId" value={String(variant.id)} />
                  <input type="hidden" name="storeId" value={store.id} />
                  <span className="w-48">{store.name}</span>
                  <input name="qty" defaultValue={stock?.qty ?? 0} className="h-11 w-24 rounded-lg border border-line px-2 text-base" />
                  <label className="flex items-center gap-1 font-medium"><input type="checkbox" name="inStock" defaultChecked={(stock?.qty ?? 0) > 0} /> <Tx k="in_stock" /></label>
                  <button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_save_stock" /></button>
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
                  <span className="w-40 text-sm">{t(lang, "admin_city_price", { city: city.name })}</span>
                  <input name="price" defaultValue={price ? price.price / 100 : ""} placeholder={t(lang, "admin_base_if_blank")} className="h-11 w-40 rounded-lg border border-line px-2 text-base" />
                  <button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_save_city_price" /></button>
                </form>
              );
            }) : null}
          </div>
        ))}
        {owner ? (
          <form action={saveVariant} className="grid gap-2 md:grid-cols-4">
            <input type="hidden" name="productId" value={String(product.id)} />
            <input name="name" placeholder={t(lang, "admin_new_variant")} className="h-11 rounded-lg border border-line px-2 text-base" />
            <input name="sku" placeholder="SKU" className="h-11 rounded-lg border border-line px-2 text-base" />
            <input name="size" placeholder={t(lang, "admin_size")} className="h-11 rounded-lg border border-line px-2 text-base" />
            <input name="grade" placeholder={t(lang, "admin_grade")} className="h-11 rounded-lg border border-line px-2 text-base" />
            <input name="price" placeholder={t(lang, "admin_price_rs")} required className="h-11 rounded-lg border border-line px-2 text-base" />
            <input type="hidden" name="enabled" value="on" />
            <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_add_variant" /></button>
          </form>
        ) : null}
      </section>
      <section>
        <h2 className="font-semibold"><Tx k="admin_faqs" /></h2>
        {faqs.map((faq) => <p key={faq.question} className="text-sm"><strong>{faq.question}</strong> {faq.answer}</p>)}
        {owner ? <form action={addFaq} className="mt-2 space-y-2"><input type="hidden" name="productId" value={String(product.id)} /><input name="question" placeholder={t(lang, "admin_question")} className="h-11 w-full rounded-lg border border-line px-2 text-base" /><textarea name="answer" placeholder={t(lang, "admin_answer")} className="w-full rounded-lg border border-line p-2 text-base" /><button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_add_faq" /></button></form> : null}
      </section>
    </div>
  );
}

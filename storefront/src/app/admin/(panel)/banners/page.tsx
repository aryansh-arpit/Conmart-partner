import { deleteBanner, moveBanner, saveBanner, saveOfferDisplay } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { linkKindOf } from "@/lib/home-feed";

function localInput(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 16);
}

function selectedSlugs(row: Record<string, string | number | null>, cities: { id: number; slug: string }[]) {
  const raw = String(row.city_slugs || "").trim();
  if (raw) return new Set(raw.split(",").map((part) => part.trim()).filter(Boolean));
  if (row.city_id) {
    const city = cities.find((item) => item.id === Number(row.city_id));
    return new Set(city ? [city.slug] : []);
  }
  return new Set<string>();
}

export default async function BannersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("content.manage");
  const { ok, error } = await searchParams;
  const sqlite = getSqlite();
  const banners = sqlite.prepare("SELECT * FROM banners ORDER BY sort_order, id").all() as Record<string, string | number | null>[];
  const offers = sqlite.prepare("SELECT * FROM coupons ORDER BY code").all() as Record<string, string | number | null>[];
  const cities = sqlite.prepare("SELECT id, slug, name FROM cities ORDER BY name").all() as { id: number; slug: string; name: string }[];
  return (
    <div className="space-y-8">
      <div>
        <h1 className="display text-4xl">Banners & Offers</h1>
        <p className="mt-1 text-sm text-steel">The website and the mobile apps read the same banners and home offers. Coupon discounts stay on the Coupons page.</p>
        {ok ? <p className="mt-2 text-sm">{ok}</p> : null}
        {error ? <p className="mt-2 text-sm text-bad">{error}</p> : null}
      </div>
      <section className="space-y-3">
        <h2 className="text-2xl font-extrabold">Banners</h2>
        {banners.map((row, index) => {
          const link = linkKindOf(String(row.href || "/"));
          const slugs = selectedSlugs(row, cities);
          const allCities = slugs.size === 0;
          return (
            <form key={String(row.id)} action={saveBanner} className="grid gap-2 rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="id" value={String(row.id)} />
              <input name="title" defaultValue={String(row.title)} required className="h-11 rounded-lg border border-line px-2" />
              <input name="subtitle" defaultValue={String(row.subtitle || "")} placeholder="Subtitle" className="h-11 rounded-lg border border-line px-2" />
              <input name="ctaLabel" defaultValue={String(row.cta_label || "")} placeholder="CTA label" className="h-11 rounded-lg border border-line px-2" />
              <div className="grid gap-2 md:grid-cols-[10rem_1fr]">
                <select name="linkKind" defaultValue={link.kind} className="h-11 rounded-lg border border-line px-2">
                  <option value="category">Category</option>
                  <option value="product">Product</option>
                  <option value="url">URL</option>
                </select>
                <input name="linkValue" defaultValue={link.value} placeholder="slug or https:// or /path" className="h-11 rounded-lg border border-line px-2" />
              </div>
              {row.image_url ? <img src={String(row.image_url)} alt="" className="h-24 w-40 rounded-lg object-cover" /> : null}
              <input name="image" defaultValue={String(row.image_url || "")} placeholder="Image URL, or upload a file" className="h-11 rounded-lg border border-line px-2" />
              <input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="allCities" defaultChecked={allCities} /> All cities</label>
                {cities.map((city) => (
                  <label key={city.id} className="flex items-center gap-2">
                    <input type="checkbox" name="citySlug" value={city.slug} defaultChecked={!allCities && slugs.has(city.slug)} /> {city.name}
                  </label>
                ))}
              </div>
              <div className="grid gap-2 md:grid-cols-4">
                <input name="startsAt" type="datetime-local" defaultValue={localInput(row.starts_at)} className="h-11 rounded-lg border border-line px-2" />
                <input name="endsAt" type="datetime-local" defaultValue={localInput(row.ends_at)} className="h-11 rounded-lg border border-line px-2" />
                <input name="sort" type="number" defaultValue={Number(row.sort_order || 0)} className="h-11 rounded-lg border border-line px-2" />
                <select name="platform" defaultValue={String(row.platform || "both")} className="h-11 rounded-lg border border-line px-2">
                  <option value="both">Web and app</option>
                  <option value="web">Web only</option>
                  <option value="app">App only</option>
                </select>
              </div>
              <label className="text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> Active</label>
              <div className="flex flex-wrap gap-2">
                <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save</button>
              </div>
              <div className="flex gap-2">
                <button formAction={moveBanner} name="dir" value="up" disabled={index === 0} className="h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40">Move up</button>
                <button formAction={moveBanner} name="dir" value="down" disabled={index === banners.length - 1} className="h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40">Move down</button>
                <button formAction={deleteBanner} className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Delete</button>
              </div>
            </form>
          );
        })}
        <form action={saveBanner} className="grid gap-2 rounded-2xl border border-dashed border-line p-3">
          <input name="title" required placeholder="New banner title" className="h-11 rounded-lg border border-line px-2" />
          <input name="subtitle" placeholder="Subtitle" className="h-11 rounded-lg border border-line px-2" />
          <input name="ctaLabel" placeholder="CTA label" className="h-11 rounded-lg border border-line px-2" />
          <div className="grid gap-2 md:grid-cols-[10rem_1fr]">
            <select name="linkKind" defaultValue="url" className="h-11 rounded-lg border border-line px-2">
              <option value="category">Category</option>
              <option value="product">Product</option>
              <option value="url">URL</option>
            </select>
            <input name="linkValue" defaultValue="/" className="h-11 rounded-lg border border-line px-2" />
          </div>
          <input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
          <label className="text-sm"><input type="checkbox" name="allCities" defaultChecked /> All cities</label>
          <input type="hidden" name="active" value="on" />
          <input type="hidden" name="platform" value="both" />
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add banner</button>
        </form>
      </section>
      <section className="space-y-3">
        <h2 className="text-2xl font-extrabold">Offers</h2>
        <p className="text-sm text-steel">Includes Kaarigar Partner codes. Showing one here does not change how the discount is calculated.</p>
        {offers.map((row) => {
          const slugs = selectedSlugs(row, cities);
          const allCities = slugs.size === 0;
          return (
            <form key={String(row.id)} action={saveOfferDisplay} className="grid gap-2 rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="id" value={String(row.id)} />
              <p className="font-extrabold">{row.code} · {row.type} {row.value} · min {Number(row.min_order_paise || 0) / 100}</p>
              <input name="displayTitle" defaultValue={String(row.display_title || "")} placeholder="Display title" className="h-11 rounded-lg border border-line px-2" />
              <input name="description" defaultValue={String(row.description || "")} placeholder="Short description" className="h-11 rounded-lg border border-line px-2" />
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="allCities" defaultChecked={allCities} /> All cities</label>
                {cities.map((city) => (
                  <label key={city.id} className="flex items-center gap-2">
                    <input type="checkbox" name="citySlug" value={city.slug} defaultChecked={!allCities && slugs.has(city.slug)} /> {city.name}
                  </label>
                ))}
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                <input name="startsAt" type="datetime-local" defaultValue={localInput(row.starts_at)} className="h-11 rounded-lg border border-line px-2" />
                <input name="endsAt" type="datetime-local" defaultValue={localInput(row.ends_at)} className="h-11 rounded-lg border border-line px-2" />
              </div>
              <label className="text-sm"><input type="checkbox" name="showOnHome" defaultChecked={Boolean(row.show_on_home)} /> Show on home and app</label>
              <button className="h-11 rounded-lg bg-navy text-sm text-white">Save offer</button>
            </form>
          );
        })}
      </section>
    </div>
  );
}

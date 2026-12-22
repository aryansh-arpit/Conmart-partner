import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { deleteBanner, moveBanner, saveBanner, saveOfferDisplay } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { linkKindOf } from "@/lib/home-feed";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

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
  const lang = await readStaffLang("admin");
  const sqlite = getSqlite();
  const banners = sqlite.prepare("SELECT * FROM banners ORDER BY sort_order, id").all() as Record<string, string | number | null>[];
  const offers = sqlite.prepare("SELECT * FROM coupons ORDER BY code").all() as Record<string, string | number | null>[];
  const cities = sqlite.prepare("SELECT id, slug, name FROM cities ORDER BY name").all() as { id: number; slug: string; name: string }[];
  return (
    <div className="space-y-8">
      <div>
        <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_banners" /></h1>
        <p className="mt-1 text-sm text-steel"><Tx k="admin_banners_help" /></p>
        {ok ? <p className="mt-2 text-sm">{adminFlash(lang, ok)}</p> : null}
        {error ? <p className="mt-2 text-sm text-bad">{adminFlash(lang, error)}</p> : null}
      </div>
      <section className="space-y-3">
        <h2 className="text-2xl font-semibold"><Tx k="admin_banners" /></h2>
        {banners.map((row, index) => {
          const link = linkKindOf(String(row.href || "/"));
          const slugs = selectedSlugs(row, cities);
          const allCities = slugs.size === 0;
          return (
            <form key={String(row.id)} action={saveBanner} className="grid gap-2 rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="id" value={String(row.id)} />
              <input name="title" defaultValue={String(row.title)} required className="h-11 rounded-lg border border-line px-2" />
              <input name="subtitle" defaultValue={String(row.subtitle || "")} placeholder={t(lang, "admin_subtitle")} className="h-11 rounded-lg border border-line px-2" />
              <input name="ctaLabel" defaultValue={String(row.cta_label || "")} placeholder={t(lang, "admin_cta")} className="h-11 rounded-lg border border-line px-2" />
              <div className="grid gap-2 md:grid-cols-[10rem_1fr]">
                <select name="linkKind" defaultValue={link.kind} className="h-11 rounded-lg border border-line px-2">
                  <option value="category">{t(lang, "admin_category")}</option>
                  <option value="product">{t(lang, "admin_product")}</option>
                  <option value="url">{t(lang, "admin_url")}</option>
                </select>
                <input name="linkValue" defaultValue={link.value} placeholder={t(lang, "admin_slug_or_url")} className="h-11 rounded-lg border border-line px-2" />
              </div>
              {row.image_url ? <img src={String(row.image_url)} alt="" className="h-24 w-40 rounded-lg object-cover" /> : null}
              <input name="image" defaultValue={String(row.image_url || "")} placeholder={t(lang, "admin_image_or_upload")} className="h-11 rounded-lg border border-line px-2" />
              <input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2 font-medium"><input type="checkbox" name="allCities" defaultChecked={allCities} /> <Tx k="admin_all_cities_chk" /></label>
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
                  <option value="both">{t(lang, "admin_web_app")}</option>
                  <option value="web">{t(lang, "admin_web_only")}</option>
                  <option value="app">{t(lang, "admin_app_only")}</option>
                </select>
              </div>
              <label className="text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> <Tx k="admin_active" /></label>
              <div className="flex flex-wrap gap-2">
                <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_save" /></button>
              </div>
              <div className="flex gap-2">
                <button formAction={moveBanner} name="dir" value="up" disabled={index === 0} className="h-11 rounded-lg border border-line px-3 text-sm font-medium disabled:opacity-40"><Tx k="admin_move_up" /></button>
                <button formAction={moveBanner} name="dir" value="down" disabled={index === banners.length - 1} className="h-11 rounded-lg border border-line px-3 text-sm font-medium disabled:opacity-40"><Tx k="admin_move_down" /></button>
                <button formAction={deleteBanner} className="h-11 rounded-lg border border-bad px-3 text-sm font-medium text-bad"><Tx k="admin_delete" /></button>
              </div>
            </form>
          );
        })}
        <form action={saveBanner} className="grid gap-2 rounded-2xl border border-dashed border-line p-3">
          <input name="title" required placeholder={t(lang, "admin_new_banner")} className="h-11 rounded-lg border border-line px-2" />
          <input name="subtitle" placeholder={t(lang, "admin_subtitle")} className="h-11 rounded-lg border border-line px-2" />
          <input name="ctaLabel" placeholder={t(lang, "admin_cta")} className="h-11 rounded-lg border border-line px-2" />
          <div className="grid gap-2 md:grid-cols-[10rem_1fr]">
            <select name="linkKind" defaultValue="url" className="h-11 rounded-lg border border-line px-2">
              <option value="category">{t(lang, "admin_category")}</option>
              <option value="product">{t(lang, "admin_product")}</option>
              <option value="url">{t(lang, "admin_url")}</option>
            </select>
            <input name="linkValue" defaultValue="/" className="h-11 rounded-lg border border-line px-2" />
          </div>
          <input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
          <label className="text-sm font-medium"><input type="checkbox" name="allCities" defaultChecked /> <Tx k="admin_all_cities_chk" /></label>
          <input type="hidden" name="active" value="on" />
          <input type="hidden" name="platform" value="both" />
          <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_banner" /></button>
        </form>
      </section>
      <section className="space-y-3">
        <h2 className="text-2xl font-semibold"><Tx k="admin_offers" /></h2>
        <p className="text-sm text-steel"><Tx k="admin_offers_help" /></p>
        {offers.map((row) => {
          const slugs = selectedSlugs(row, cities);
          const allCities = slugs.size === 0;
          return (
            <form key={String(row.id)} action={saveOfferDisplay} className="grid gap-2 rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="id" value={String(row.id)} />
              <p className="font-semibold">{t(lang, "admin_offer_min", { code: String(row.code), type: String(row.type), value: String(row.value), min: Number(row.min_order_paise || 0) / 100 })}</p>
              <input name="displayTitle" defaultValue={String(row.display_title || "")} placeholder={t(lang, "admin_display_title")} className="h-11 rounded-lg border border-line px-2" />
              <input name="description" defaultValue={String(row.description || "")} placeholder={t(lang, "admin_short_desc")} className="h-11 rounded-lg border border-line px-2" />
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2 font-medium"><input type="checkbox" name="allCities" defaultChecked={allCities} /> <Tx k="admin_all_cities_chk" /></label>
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
              <label className="text-sm font-medium"><input type="checkbox" name="showOnHome" defaultChecked={Boolean(row.show_on_home)} /> <Tx k="admin_show_home" /></label>
              <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_offer" /></button>
            </form>
          );
        })}
      </section>
    </div>
  );
}

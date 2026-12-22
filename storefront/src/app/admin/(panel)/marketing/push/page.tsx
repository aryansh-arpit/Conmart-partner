import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { sendPush } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { pushEnabled } from "@/lib/push";
import { getSqlite } from "@/lib/db";
import { deviceCount, listCampaigns } from "@/lib/phase23-data";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatWhen } from "@/lib/money";

const field = "h-11 w-full rounded-lg border border-line px-2";

export default async function PushPage({ searchParams }: { searchParams: Promise<{ ok?: string; city?: string }> }) {
  await requireStaff("content.manage");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const cities = getSqlite().prepare("SELECT slug, name FROM cities ORDER BY name").all() as { slug: string; name: string }[];
  const city = query.city || "";
  const devices = deviceCount(city);
  const history = listCampaigns();
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_push_title" /></h1>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      <p className="text-sm">{t(lang, "admin_push_state", { state: pushEnabled() ? t(lang, "admin_enabled_word") : t(lang, "admin_not_enabled") })}</p>
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-medium"><Tx k="admin_preview_city" />
          <select name="city" defaultValue={city} className="mt-1 h-11 rounded-lg border border-line px-2 font-normal">
            <option value="">{t(lang, "admin_all_cities")}</option>
            {cities.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
          </select>
        </label>
        <button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_count_devices" /></button>
        <p className="text-sm">{t(lang, devices === 1 ? "admin_devices_n" : "admin_devices_ns", { n: devices })}</p>
      </form>
      <form action={sendPush} className="grid max-w-xl gap-2">
        <input name="title" required placeholder={t(lang, "admin_title")} className={field} />
        <textarea name="body" required placeholder={t(lang, "admin_body")} className="min-h-24 rounded-lg border border-line p-2" />
        <select name="city" defaultValue={city} className={field}><option value="">{t(lang, "admin_all_cities")}</option>{cities.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select>
        <select name="targetKind" className={field}><option value="url">URL</option><option value="category">{t(lang, "admin_cat_slug")}</option><option value="product">{t(lang, "admin_product_slug")}</option></select>
        <input name="targetValue" placeholder={t(lang, "admin_deep_link")} className={field} />
        <input name="testToken" placeholder={t(lang, "admin_test_token")} className={field} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="dryRun" defaultChecked /> <Tx k="admin_dry_run" /></label>
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_log_campaign" /></button>
      </form>
      <section className="space-y-2">
        <h2 className="font-semibold"><Tx k="admin_history" /></h2>
        {history.map((row) => (
          <p key={String(row.id)} className="rounded-xl border border-line bg-white p-3 text-sm">
            {formatWhen(String(row.created_at), lang)} · {row.status} · {row.title} · {row.city_slug || t(lang, "admin_all_cities_word")} · {row.device_count} · {row.sent_count} · {row.deep_link} · {row.note}
          </p>
        ))}
      </section>
    </div>
  );
}

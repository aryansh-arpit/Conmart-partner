import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { saveCoupon } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { can } from "@/lib/permissions";

function dt(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default async function CouponsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const user = await requireStaff("coupons.read");
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const rows = getSqlite().prepare("SELECT * FROM coupons ORDER BY code").all() as Record<string, string | number | null>[];
  const cities = getSqlite().prepare("SELECT id, name FROM cities").all() as { id: number; name: string }[];
  const write = can(user.role, "cities.manage");
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_coupons" /></h1>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      {rows.map((row) => (
        <form key={String(row.id)} action={saveCoupon} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-4">
          <input type="hidden" name="id" value={String(row.id)} />
          <input name="code" defaultValue={String(row.code)} disabled={!write} className="h-11 rounded-lg border border-line px-2" />
          <select name="type" defaultValue={String(row.type)} className="h-11 rounded-lg border border-line px-2"><option value="percent">{t(lang, "admin_percent")}</option><option value="flat">{t(lang, "admin_flat")}</option></select>
          <input name="value" defaultValue={row.type === "percent" ? Number(row.value) / 100 : Number(row.value) / 100} className="h-11 rounded-lg border border-line px-2" />
          <input name="min_order" defaultValue={Number(row.min_order_paise) / 100} className="h-11 rounded-lg border border-line px-2" />
          <select name="cityId" defaultValue={String(row.city_id || "")} className="h-11 rounded-lg border border-line px-2"><option value="">{t(lang, "admin_all_cities")}</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
          <input name="usage_limit" defaultValue={row.usage_limit == null ? "" : String(row.usage_limit)} placeholder={t(lang, "admin_total_uses")} className="h-11 rounded-lg border border-line px-2" />
          <input name="per_customer_limit" defaultValue={row.per_customer_limit == null ? "" : String(row.per_customer_limit)} placeholder={t(lang, "admin_per_customer")} className="h-11 rounded-lg border border-line px-2" />
          <input name="max_discount" defaultValue={row.max_discount_paise == null ? "" : Number(row.max_discount_paise) / 100} placeholder={t(lang, "admin_max_discount")} className="h-11 rounded-lg border border-line px-2" />
          <input type="datetime-local" name="starts_at" defaultValue={dt(row.starts_at == null ? null : String(row.starts_at))} className="h-11 rounded-lg border border-line px-2" />
          <input type="datetime-local" name="ends_at" defaultValue={dt(row.ends_at == null ? null : String(row.ends_at))} className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> <Tx k="admin_active" /></label>
          <p className="text-xs text-steel">{t(lang, "admin_used_n", { n: Number(row.used_count || 0) })}</p>
          {write ? <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button> : null}
        </form>
      ))}
      {write ? (
        <form action={saveCoupon} className="grid gap-2 md:grid-cols-4">
          <input name="code" placeholder="CODE" required className="h-11 rounded-lg border border-line px-2" />
          <select name="type" className="h-11 rounded-lg border border-line px-2"><option value="percent">{t(lang, "admin_percent")}</option><option value="flat">{t(lang, "admin_flat")}</option></select>
          <input name="value" placeholder={t(lang, "admin_value_ph")} required className="h-11 rounded-lg border border-line px-2" />
          <input name="starts_at" type="datetime-local" className="h-11 rounded-lg border border-line px-2" />
          <input name="ends_at" type="datetime-local" className="h-11 rounded-lg border border-line px-2" />
          <input name="per_customer_limit" placeholder={t(lang, "admin_per_cust_limit")} className="h-11 rounded-lg border border-line px-2" />
          <input type="hidden" name="active" value="on" />
          <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_coupon" /></button>
        </form>
      ) : null}
    </div>
  );
}

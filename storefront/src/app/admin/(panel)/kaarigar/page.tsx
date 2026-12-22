import Link from "next/link";
import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { payKaarigar, savePartner } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { kaarigarRows } from "@/lib/phase23-data";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr } from "@/lib/money";

const field = "h-11 rounded-lg border border-line px-2";

export default async function KaarigarPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("kaarigar.manage");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const rows = kaarigarRows();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl font-semibold"><Tx k="admin_kaarigar_title" /></h1>
        <div className="flex gap-3 text-sm font-medium">
          <Link className="underline" href="/admin/kaarigar/export?format=csv"><Tx k="admin_csv" /></Link>
          <Link className="underline" href="/admin/kaarigar/export?format=xlsx"><Tx k="admin_excel" /></Link>
        </div>
      </div>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <p className="text-sm text-steel"><Tx k="admin_kaarigar_help" /></p>
      {rows.map((row) => (
        <article key={String(row.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <form action={savePartner} className="grid gap-2 md:grid-cols-4">
            <input type="hidden" name="id" value={String(row.id)} />
            <input name="name" defaultValue={String(row.name)} className={field} />
            <input name="phone" defaultValue={String(row.phone || "")} className={field} />
            <input name="code" defaultValue={String(row.code)} className={field} />
            <select name="cityId" defaultValue={String(row.city_id || "")} className={field}><option value="">{t(lang, "admin_all_cities")}</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
            <input name="discount" defaultValue={Number(row.discount_bps) / 100} className={field} />
            <input name="commission" defaultValue={Number(row.commission_bps) / 100} className={field} />
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(row.active)} /> <Tx k="admin_active" /></label>
            <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
          </form>
          <p className="text-sm">{t(lang, "admin_earned_paid", { earned: formatInr(Number(row.earned || 0)), paid: formatInr(Number(row.paid || 0)), pending: formatInr(Number(row.pending || 0)) })}</p>
          <form action={payKaarigar} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={String(row.id)} />
            <input name="amount" placeholder={t(lang, "admin_payout_rs")} className={field} />
            <input name="note" placeholder={t(lang, "admin_note")} className={field} />
            <button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_record_payout" /></button>
          </form>
        </article>
      ))}
      <form action={savePartner} className="grid gap-2 md:grid-cols-4">
        <input name="name" required placeholder={t(lang, "name")} className={field} />
        <input name="phone" placeholder={t(lang, "phone")} className={field} />
        <input name="code" required placeholder={t(lang, "admin_code")} className={field} />
        <select name="cityId" className={field}><option value="">{t(lang, "admin_all_cities")}</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <input name="discount" defaultValue="1.5" placeholder={t(lang, "admin_cust_disc")} className={field} />
        <input name="commission" defaultValue="1" placeholder={t(lang, "admin_commission")} className={field} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked /> <Tx k="admin_active" /></label>
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_partner_k" /></button>
      </form>
    </div>
  );
}

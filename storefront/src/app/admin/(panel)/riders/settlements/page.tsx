import Link from "next/link";
import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { handoverCash, payPartner, saveRate } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { settlementRows, codLedger } from "@/lib/phase23-data";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";

const field = "h-11 rounded-lg border border-line px-2";

export default async function SettlementsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("riders.manage");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const rows = settlementRows(0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl font-semibold"><Tx k="admin_settlements" /></h1>
        <Link className="text-sm font-medium underline" href="/admin/riders"><Tx k="admin_nav_riders" /></Link>
      </div>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <p className="text-sm text-steel"><Tx k="admin_settle_help" /></p>
      {rows.map((rider) => {
        const ledger = codLedger(rider.id);
        return (
          <article key={rider.id} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">{rider.name} · {rider.city} · {t(lang, "admin_deliveries_n", { n: rider.deliveries })}</p>
            <p>{t(lang, "admin_cash_line", { collected: formatInr(rider.collected), handed: formatInr(rider.handed), cash: formatInr(rider.pendingCash) })}</p>
            <p>{t(lang, "admin_earn_line", { earned: formatInr(rider.earned), base: formatInr(rider.earnedParts.base), distance: formatInr(rider.earnedParts.distance), time: formatInr(rider.earnedParts.time), tier: formatInr(rider.earnedParts.tier), paid: formatInr(rider.paid), due: formatInr(rider.due) })}</p>
            <form action={saveRate} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="rate" defaultValue={rider.baseRate / 100} placeholder={t(lang, "admin_per_delivery")} className={field} />
              <button className="h-11 rounded-lg bg-navy px-3 font-medium text-white"><Tx k="admin_save_base" /></button>
            </form>
            <form action={handoverCash} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="amount" placeholder={t(lang, "admin_cash_handed")} className={field} />
              <input name="note" placeholder={t(lang, "admin_note")} className={field} />
              <button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_record_handover" /></button>
            </form>
            <form action={payPartner} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="amount" placeholder={t(lang, "admin_payout_rs")} className={field} />
              <input name="note" placeholder={t(lang, "admin_utr_note")} className={field} />
              <button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_record_payout" /></button>
            </form>
            <ul className="text-xs text-steel">{ledger.map((entry) => <li key={entry.createdAt + entry.kind + entry.amount}>{formatWhen(entry.createdAt, lang)} · {entry.kind} · {formatInr(entry.amount)} · {entry.note} · {entry.actor}</li>)}</ul>
          </article>
        );
      })}
    </div>
  );
}

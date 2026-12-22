import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { saveCustomRates } from "@/lib/actions/admin";
import type { CustomConfig } from "@/lib/catalog-import";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { readStaffLang } from "@/lib/lang-cookie";
import { eq } from "drizzle-orm";

export default async function CustomRatesPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("settings.manage");
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const rows = getDb().select().from(products).where(eq(products.listing, "custom")).all();
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_custom_rates" /></h1>
      <p className="rounded-xl border border-amber bg-white px-3 py-2 text-sm"><Tx k="admin_custom_help" /></p>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      {rows.map((row) => {
        const config = JSON.parse(row.customConfig || "{}") as CustomConfig;
        return (
          <form key={row.id} action={saveCustomRates} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <input type="hidden" name="id" value={row.id} />
            <h2 className="text-lg font-semibold">{row.name}</h2>
            <p className="text-xs text-steel">{config.internalNote} · {config.measure}</p>
            {config.rates?.map((rate) => (
              <label key={rate.code} className="grid gap-1 text-sm font-medium md:grid-cols-[1fr_8rem]">
                <span>{rate.label}</span>
                <input name={`rate:${rate.code}`} defaultValue={(rate.ratePaise / 100).toString()} className="h-11 rounded-lg border border-line px-2" />
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={config.formulaEnabled} /> <Tx k="admin_formula_on" /></label>
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="confirmed" defaultChecked={config.confirmed} /> <Tx k="admin_arpit_ok" /></label>
            <button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_save_rates" /></button>
          </form>
        );
      })}
    </div>
  );
}

import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { createTransferAction } from "@/lib/ops/floor-actions";
import { transferDestinations } from "@/lib/ops/transfers";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function NewTransferPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("transfer");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const destinations = transferDestinations(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_new_transfer" /></h1>
        <TapLink href="/ops/transfers"><Tx k="ops_list" /></TapLink>
      </div>
      <p className="text-base">{t(lang, "ops_where", { code: session.warehouseCode })}</p>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!destinations.length ? <p className="text-base"><Tx k="ops_no_dest" /></p> : null}
      <form action={createTransferAction} className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {destinations.map((wh, index) => (
            <label key={wh.id} className="flex min-h-20 items-center gap-3 rounded-xl border border-line bg-white px-4 py-3">
              <input type="radio" name="toWarehouseId" value={wh.id} defaultChecked={index === 0} className="h-7 w-7" />
              <span>
                <span className="block text-xl font-semibold">{wh.code}</span>
                <span className="block text-base">
                  {wh.name} · {wh.cityName}
                </span>
              </span>
            </label>
          ))}
        </div>
        <label className="block text-base font-medium">
          <Tx k="ops_note_optional" />
          <input name="note" maxLength={200} className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base" />
        </label>
        {destinations.length ? <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_make_transfer" /></button> : null}
      </form>
    </PageMain>
  );
}

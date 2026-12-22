import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { SelectAll } from "@/components/ops/select-all";
import { dispatchAction } from "@/lib/ops/floor-actions";
import { listDispatches, listFulfilments } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { formatInr, formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function DispatchPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("dispatch");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const ready = listFulfilments(session.warehouseId, "packed");
  const recent = listDispatches(session.warehouseId);
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_dispatch" /></h1>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!ready.length ? <p className="text-base"><Tx k="ops_no_packed" /></p> : null}
      {ready.length ? (
        <form action={dispatchAction} className="space-y-3">
          <div className="grid gap-2">
            {ready.map((row) => (
              <label key={row.id} className="flex min-h-16 items-center gap-4 rounded-xl border border-line bg-white px-4 py-3">
                <input type="checkbox" name="fulfilmentId" value={row.id} defaultChecked={ready.length === 1} className="h-8 w-8 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xl font-semibold">{row.orderNumber}<TestTag on={row.isTest} /></span>
                  <span className="block text-base">
                    {row.name} · {row.area || row.pincode} · {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <SelectAll name="fulfilmentId" />
          <fieldset className="grid gap-3 rounded-xl border border-line bg-white p-4 md:grid-cols-3">
            <legend className="px-1 text-base font-semibold"><Tx k="ops_who" /></legend>
            <label className="block text-base font-medium">
              <Tx k="ops_driver" />
              <input name="driverName" required minLength={2} maxLength={60} autoComplete="off" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
            </label>
            <label className="block text-base font-medium">
              <Tx k="ops_driver_phone" />
              <input name="driverPhone" required inputMode="tel" maxLength={16} autoComplete="off" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
            </label>
            <label className="block text-base font-medium">
              <Tx k="ops_vehicle_no" />
              <input name="vehicleNo" maxLength={15} placeholder="UP32 AB 1234" autoCapitalize="characters" autoComplete="off" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium uppercase" />
            </label>
          </fieldset>
          <p className="text-base"><Tx k="ops_dispatch_help" /></p>
          <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_handover" /></button>
        </form>
      ) : null}
      {recent.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold"><Tx k="ops_past_dispatch" /></h2>
          {recent.map((row) => (
            <TapLink key={row.id} href={`/ops/dispatch/${row.id}`} className="h-auto min-h-11 w-full justify-start px-4 text-left text-base">
              {row.number} · {row.driverName}
              {row.vehicleNo ? ` · ${row.vehicleNo}` : ""} · {t(lang, "ops_orders_n", { n: row.orderCount })} · {formatWhen(row.createdAt, lang)}
            </TapLink>
          ))}
        </section>
      ) : null}
    </PageMain>
  );
}

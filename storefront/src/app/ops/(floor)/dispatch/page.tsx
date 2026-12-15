import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { SelectAll } from "@/components/ops/select-all";
import { dispatchAction } from "@/lib/ops/floor-actions";
import { listDispatches, listFulfilments } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { formatInr, formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function DispatchPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("dispatch");
  const query = await searchParams;
  const ready = listFulfilments(session.warehouseId, "packed");
  const recent = listDispatches(session.warehouseId);
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Dispatch</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!ready.length ? <p className="text-xl">Koi packed order dispatch ke liye nahi.</p> : null}
      {ready.length ? (
        <form action={dispatchAction} className="space-y-3">
          <div className="grid gap-2">
            {ready.map((row) => (
              <label key={row.id} className="flex min-h-16 items-center gap-4 rounded-2xl border-2 border-black bg-white px-4 py-3">
                <input type="checkbox" name="fulfilmentId" value={row.id} defaultChecked={ready.length === 1} className="h-8 w-8 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-2xl font-extrabold">{row.orderNumber}<TestTag on={row.isTest} /></span>
                  <span className="block text-lg font-semibold">
                    {row.name} · {row.area || row.pincode} · {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <SelectAll name="fulfilmentId" />
          <fieldset className="grid gap-3 rounded-2xl border-2 border-black bg-white p-4 md:grid-cols-3">
            <legend className="px-1 text-xl font-extrabold">Kisko de rahe ho</legend>
            <label className="block text-lg font-bold">
              Driver naam
              <input name="driverName" required minLength={2} maxLength={60} autoComplete="off" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl font-bold" />
            </label>
            <label className="block text-lg font-bold">
              Driver phone
              <input name="driverPhone" required inputMode="tel" maxLength={16} autoComplete="off" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl font-bold" />
            </label>
            <label className="block text-lg font-bold">
              Gaadi number
              <input name="vehicleNo" maxLength={15} placeholder="UP32 AB 1234" autoCapitalize="characters" autoComplete="off" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl font-bold uppercase" />
            </label>
          </fieldset>
          <p className="text-lg">Dispatch par stock ghatega aur order &quot;out for delivery&quot; ho jayega. Customer ko koi message nahi jayega.</p>
          <button className={tapClass("primary", "h-16 w-full text-2xl")}>Handover / dispatch</button>
        </form>
      ) : null}
      {recent.length ? (
        <section className="space-y-2">
          <h2 className="text-2xl font-extrabold">Pichhle dispatch</h2>
          {recent.map((row) => (
            <TapLink key={row.id} href={`/ops/dispatch/${row.id}`} className="h-auto min-h-14 w-full justify-start px-4 text-left text-lg">
              {row.number} · {row.driverName}
              {row.vehicleNo ? ` · ${row.vehicleNo}` : ""} · {row.orderCount} order · {formatWhen(row.createdAt)}
            </TapLink>
          ))}
        </section>
      ) : null}
    </PageMain>
  );
}

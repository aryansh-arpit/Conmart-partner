import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { createTransferAction } from "@/lib/ops/floor-actions";
import { transferDestinations } from "@/lib/ops/transfers";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function NewTransferPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("transfer");
  const query = await searchParams;
  const destinations = transferDestinations(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Naya transfer</h1>
        <TapLink href="/ops/transfers">List</TapLink>
      </div>
      <p className="text-xl">{session.warehouseCode} se maal kahan bhejna hai?</p>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!destinations.length ? <p className="text-xl">Doosra active warehouse nahi hai.</p> : null}
      <form action={createTransferAction} className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {destinations.map((wh, index) => (
            <label key={wh.id} className="flex min-h-20 items-center gap-3 rounded-2xl border-2 border-black bg-white px-4 py-3">
              <input type="radio" name="toWarehouseId" value={wh.id} defaultChecked={index === 0} className="h-7 w-7" />
              <span>
                <span className="block text-2xl font-extrabold">{wh.code}</span>
                <span className="block text-lg font-semibold">
                  {wh.name} · {wh.cityName}
                </span>
              </span>
            </label>
          ))}
        </div>
        <label className="block text-lg font-bold">
          Note (optional)
          <input name="note" maxLength={200} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl" />
        </label>
        {destinations.length ? <button className={tapClass("primary", "h-16 w-full text-2xl")}>Transfer banao</button> : null}
      </form>
    </PageMain>
  );
}

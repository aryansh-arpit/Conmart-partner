import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { SelectAll } from "@/components/ops/select-all";
import { createPickListAction } from "@/lib/ops/floor-actions";
import { listOrdersToPick } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { warehouseLink } from "@/lib/ops/reservations";
import { formatInr, formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function OrderQueuePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("lookup");
  const query = await searchParams;
  const canCreate = opsCan(session.role, "picklist");
  const link = warehouseLink(session.warehouseId);
  const rows = listOrdersToPick(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Naye orders</h1>
        <TapLink href="/ops/pick">Pick lists</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!link ? <ErrorBanner message={opsErrorText("no_store")} /> : null}
      {link && !rows.length ? <p className="text-xl">Abhi koi naya order nahi hai.</p> : null}
      {rows.length ? (
        <form action={createPickListAction} className="space-y-3">
          <div className="grid gap-2">
            {rows.map((row) => (
              <label
                key={row.id}
                className={`flex min-h-16 items-center gap-4 rounded-2xl border-2 bg-white px-4 py-3 ${row.payable ? "border-black" : "border-dashed border-[#9d2c1a]"}`}
              >
                <input type="checkbox" name="orderId" value={row.id} disabled={!row.payable || !canCreate} className="h-8 w-8 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-2xl font-extrabold">
                    {row.number}<TestTag on={row.isTest} /> <span className="text-lg font-semibold">· {row.itemCount} item · {row.qty} qty</span>
                  </span>
                  <span className="block text-lg font-semibold">
                    {row.name} · {row.area || row.pincode} · {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)}
                  </span>
                  <span className="block text-base">
                    {formatWhen(row.createdAt)} · {row.status}
                    {row.payable ? "" : " · online payment pending"}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {canCreate ? (
            <div className="flex flex-wrap gap-2">
              <SelectAll name="orderId" />
              <button className={tapClass("primary", "h-16 flex-1 text-2xl")}>Pick list banao</button>
            </div>
          ) : null}
        </form>
      ) : null}
    </PageMain>
  );
}

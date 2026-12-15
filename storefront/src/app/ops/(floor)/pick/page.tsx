import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listPickLists, opsCounts } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function PickListsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("lookup");
  const query = await searchParams;
  const open = listPickLists(session.warehouseId, ["open"]);
  const done = listPickLists(session.warehouseId, ["done"]).slice(0, 10);
  const counts = opsCounts(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Pick</h1>
        <TapLink href="/ops/orders" tone="primary">
          Naye orders ({counts.toPick})
        </TapLink>
      </div>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!open.length ? <p className="text-xl">Koi pick list khuli nahi hai.</p> : null}
      <div className="grid gap-3">
        {open.map((row) => (
          <TapLink key={row.id} href={`/ops/pick/${row.id}`} className="h-auto min-h-20 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-3xl">{row.number}</span>
              <span className="block text-lg font-semibold">
                {row.orderCount} order · {row.total - row.open}/{row.total} line done{row.assignedName ? ` · ${row.assignedName}` : ""}
              </span>
              <span className="block text-base font-semibold">{formatWhen(row.createdAt)}</span>
            </span>
            <span className="text-4xl">{row.open}</span>
          </TapLink>
        ))}
      </div>
      {done.length ? (
        <section className="space-y-2">
          <h2 className="text-2xl font-extrabold">Ho gayi</h2>
          {done.map((row) => (
            <TapLink key={row.id} href={`/ops/pick/${row.id}`} className="h-auto min-h-14 w-full justify-start px-4 text-left text-lg">
              {row.number} · {row.orderCount} order · {formatWhen(row.createdAt)}
            </TapLink>
          ))}
        </section>
      ) : null}
    </PageMain>
  );
}

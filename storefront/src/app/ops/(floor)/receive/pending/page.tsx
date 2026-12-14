import { formatWhen } from "@/lib/money";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function PendingGrnPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("approve");
  const query = await searchParams;
  const rows = listGrns(session.warehouseId, ["submitted"]);
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Pending GRN</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!rows.length ? <p className="text-xl">Approve karne ko kuch nahi hai.</p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink key={row.id} href={`/ops/receive/${row.id}`} tone="primary" className="h-auto min-h-16 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-2xl">{row.number}</span>
              <span className="block text-lg font-semibold">
                {row.supplierName} · {row.qty} achha · {row.createdByName}
              </span>
              <span className="block text-base font-semibold">{formatWhen(row.createdAt)}</span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}

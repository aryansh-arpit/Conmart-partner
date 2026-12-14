import { formatWhen } from "@/lib/money";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function ReceiveListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("receive");
  const query = await searchParams;
  const rows = listGrns(session.warehouseId, ["draft", "submitted", "approved", "rejected"]);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Maal receive</h1>
        <TapLink href="/ops/receive/new" tone="primary">
          Naya GRN
        </TapLink>
      </div>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!rows.length ? <p className="text-xl">Abhi koi GRN nahi hai.</p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink key={row.id} href={`/ops/receive/${row.id}`} className="h-auto min-h-16 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-2xl">{row.number}</span>
              <span className="block text-lg font-semibold">
                {row.supplierName} · {row.status} · {row.lineCount} line · {row.qty} achha
              </span>
              <span className="block text-base font-semibold">{row.createdByName} · {formatWhen(row.createdAt)}</span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}

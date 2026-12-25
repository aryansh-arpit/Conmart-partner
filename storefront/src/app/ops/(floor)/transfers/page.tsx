import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listTransfers } from "@/lib/ops/transfers";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

const LABEL: Record<string, string> = { draft: "draft", in_transit: "raste mein", received: "receive ho gaya", cancelled: "cancel" };

export default async function TransfersPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("lookup");
  const query = await searchParams;
  const rows = listTransfers(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Transfer</h1>
        {opsCan(session.role, "transfer") ? (
          <TapLink href="/ops/transfers/new" tone="primary">
            Naya transfer
          </TapLink>
        ) : null}
      </div>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!rows.length ? <p className="text-xl">Abhi koi transfer nahi.</p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink
            key={row.id}
            href={`/ops/transfers/${row.id}`}
            tone={row.status === "in_transit" && row.direction === "in" ? "primary" : "ghost"}
            className="h-auto min-h-16 w-full justify-between px-4 py-3 text-left"
          >
            <span>
              <span className="block text-2xl">
                {row.number} · {row.direction === "out" ? "→" : "←"} {row.otherCode}
              </span>
              <span className="block text-lg font-semibold">
                {row.otherCity} · {LABEL[row.status] || row.status} · {row.lineCount} line · {row.qty} qty
              </span>
              <span className="block text-base font-semibold">{formatWhen(row.createdAt)}</span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}

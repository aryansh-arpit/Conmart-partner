import { PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { listCycleCounts } from "@/lib/ops/cycle-count";
import { startCycleCountAction } from "@/lib/ops/procurement-actions";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function CycleCountListPage() {
  const session = await requireOps("lookup");
  const rows = listCycleCounts(session.warehouseId);
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Cycle count</h1>
      <form action={startCycleCountAction}>
        <button className={tapClass("primary", "h-16 w-full text-2xl")}>Naya count shuru karo</button>
      </form>
      {rows.map((row) => (
        <TapLink key={row.id} href={`/ops/cycle-count/${row.id}`} className="min-h-16 w-full justify-between">
          <span>
            {row.number} · {row.status}
          </span>
        </TapLink>
      ))}
    </PageMain>
  );
}

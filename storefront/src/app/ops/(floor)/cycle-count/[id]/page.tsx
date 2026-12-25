import { notFound } from "next/navigation";
import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { getCycleCount } from "@/lib/ops/cycle-count";
import { approveCycleCountAction, recordCycleCountAction, submitCycleCountAction } from "@/lib/ops/procurement-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function CycleCountDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const session = await requireOps("lookup");
  const { id } = await params;
  const query = await searchParams;
  const count = getCycleCount(Number(id));
  if (!count) notFound();
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">{count.number}</h1>
      <p className="text-xl">{count.status}</p>
      <ErrorBanner message={opsErrorText(query.error)} />
      {count.lines.map((line) => (
        <form key={line.id} action={recordCycleCountAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
          <input type="hidden" name="countId" value={count.id} />
          <input type="hidden" name="lineId" value={line.id} />
          <p className="text-xl font-bold">
            {line.locationCode} · {line.sku} · {line.name}
          </p>
          <p className="text-lg">System {line.systemQty}</p>
          {count.status === "open" ? (
            <>
              <input name="countedQty" type="number" min={0} defaultValue={line.countedQty ?? ""} className="h-14 w-full rounded-2xl border-2 border-black px-3 text-2xl font-bold" />
              <button className={tapClass("primary", "h-14")}>Save count</button>
            </>
          ) : (
            <p className="text-lg">
              Counted {line.countedQty} · variance {line.variance}
            </p>
          )}
        </form>
      ))}
      {count.status === "open" ? (
        <form action={submitCycleCountAction}>
          <input type="hidden" name="countId" value={count.id} />
          <button className={tapClass("primary", "h-16 w-full text-2xl")}>Submit</button>
        </form>
      ) : null}
      {count.status === "submitted" && opsCan(session.role, "approve") ? (
        <form action={approveCycleCountAction}>
          <input type="hidden" name="countId" value={count.id} />
          <button className={tapClass("primary", "h-16 w-full text-2xl")}>Approve adjustments</button>
        </form>
      ) : null}
    </PageMain>
  );
}

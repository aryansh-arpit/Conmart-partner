import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listFulfilments } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { formatInr, formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function PackListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("pack");
  const query = await searchParams;
  const ready = listFulfilments(session.warehouseId, "picked");
  const picking = listFulfilments(session.warehouseId, "picking");
  const packed = listFulfilments(session.warehouseId, "packed");
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Pack</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!ready.length ? <p className="text-xl">Packing ke liye koi order ready nahi.</p> : null}
      <div className="grid gap-3">
        {ready.map((row) => (
          <TapLink key={row.id} href={`/ops/pack/${row.id}`} tone="primary" className="h-auto min-h-20 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-3xl">{row.orderNumber}<TestTag on={row.isTest} /></span>
              <span className="block text-lg font-semibold">
                {row.name} · {row.area || row.pincode} · {row.picked} qty{row.shorts ? ` · ${row.shorts} short` : ""}
              </span>
              <span className="block text-base font-semibold">
                {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)} · {formatWhen(row.updatedAt)}
              </span>
            </span>
          </TapLink>
        ))}
      </div>
      {picking.length ? (
        <section className="space-y-2">
          <h2 className="text-2xl font-extrabold">Abhi pick ho rahe</h2>
          {picking.map((row) => (
            <p key={row.id} className="rounded-2xl border-2 border-dashed border-black bg-white px-4 py-3 text-lg font-semibold">
              {row.orderNumber}{row.isTest ? " · TEST" : ""} · {row.name}
            </p>
          ))}
        </section>
      ) : null}
      {packed.length ? (
        <section className="space-y-2">
          <h2 className="text-2xl font-extrabold">Packed, dispatch baaki</h2>
          {packed.map((row) => (
            <TapLink key={row.id} href={`/ops/pack/${row.id}`} className="h-auto min-h-14 w-full justify-start px-4 text-left text-lg">
              {row.orderNumber}{row.isTest ? " · TEST" : ""} · {row.name}
            </TapLink>
          ))}
        </section>
      ) : null}
    </PageMain>
  );
}

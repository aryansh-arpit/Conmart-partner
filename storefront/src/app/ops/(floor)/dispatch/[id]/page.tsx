import { notFound } from "next/navigation";
import { TestTag } from "@/components/test-tag";
import { PrintButton } from "@/components/ops/print-button";
import { PageMain, TapLink } from "@/components/ops/ui";
import { getDispatch } from "@/lib/ops/fulfil";
import { requireOps } from "@/lib/ops/session";
import { formatInr, formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function DispatchDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const session = await requireOps("lookup");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const d = getDispatch(Number(id));
  if (!d || d.warehouseId !== session.warehouseId) notFound();
  const { ok } = await searchParams;
  const cod = d.orders.filter((row) => row.paymentMethod === "cod").reduce((sum, row) => sum + row.totalPaise, 0);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold leading-none">{d.number}</h1>
          <p className="text-lg">
            {d.warehouseName} · {formatWhen(d.createdAt)} · {d.createdByName}
          </p>
        </div>
        <div className="no-print flex gap-2">
          <PrintButton label="Manifest print" />
          <TapLink href="/ops/dispatch">Dispatch</TapLink>
        </div>
      </div>
      {ok === "dispatched" ? <p className="no-print text-xl font-bold">Dispatch ho gaya. Stock ghat gaya, order out for delivery.</p> : null}
      <section className="rounded-2xl border-2 border-black bg-white p-4 text-xl">
        <p className="font-extrabold">{d.driverName}</p>
        <p>{d.driverPhone}</p>
        {d.vehicleNo ? <p>{d.vehicleNo}</p> : null}
      </section>
      <section className="space-y-2">
        {d.orders.map((row) => (
          <article key={row.fulfilmentId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-black bg-white px-4 py-3">
            <span>
              <span className="block text-2xl font-extrabold">{row.orderNumber}<TestTag on={row.isTest} /></span>
              <span className="block text-lg font-semibold">
                {row.name} · {row.area || row.pincode} · {row.packages} packet · {row.status.replaceAll("_", " ")}
              </span>
            </span>
            <span className="text-xl font-extrabold">
              {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)}
            </span>
          </article>
        ))}
      </section>
      <p className="text-xl font-extrabold">COD total: {formatInr(cod)}</p>
    </PageMain>
  );
}

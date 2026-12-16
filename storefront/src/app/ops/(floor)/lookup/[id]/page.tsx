import { notFound } from "next/navigation";
import { PageMain, TapLink } from "@/components/ops/ui";
import { productStockReport } from "@/lib/ops/catalog";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function LookupDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireOps("lookup");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const report = productStockReport(Number(id), session.warehouseId);
  if (!report) notFound();
  return (
    <PageMain>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-extrabold">{report.name}</h1>
          <p className="text-xl">
            {report.brand} {report.sku ? `· ${report.sku}` : ""} · {report.unit} · {session.warehouseCode}
          </p>
        </div>
        <TapLink href="/ops/lookup">Wapas</TapLink>
      </div>
      {!report.variants.length ? <p className="text-xl">Is product par variant nahi hai.</p> : null}
      {report.variants.map((variant) => {
        const stocked = variant.locations.filter((location) => location.onHand !== 0 || location.reserved !== 0);
        return (
          <article key={variant.id} className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
            <h2 className="text-2xl font-extrabold">
              {variant.sku || variant.name} {variant.size} {variant.grade}
            </h2>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-2xl border-2 border-black px-3 py-3">
                <p className="text-lg font-bold">Website</p>
                <p className="text-4xl font-extrabold">{variant.onHand}</p>
              </div>
              <div className="rounded-2xl border-2 border-black px-3 py-3">
                <p className="text-lg font-bold">Reserved</p>
                <p className="text-4xl font-extrabold">{variant.reserved}</p>
              </div>
              <div className="rounded-2xl border-2 border-black px-3 py-3">
                <p className="text-lg font-bold">Aane wala</p>
                <p className="text-4xl font-extrabold">{variant.incoming}</p>
                <p className="text-base font-semibold">
                  PO {variant.incomingPo} · raste mein {variant.incomingTransit}
                </p>
              </div>
            </div>
            <h3 className="text-xl font-extrabold">Location</h3>
            {!variant.linked ? <p className="text-lg">Store link nahi hai, isliye website stock 0 dikh raha hai.</p> : null}
            {variant.linked && variant.binOnHand !== variant.onHand ? (
              <p className="text-lg">Bins mein {variant.binOnHand}. Website stock {variant.onHand}. Order ke baad website pehle kam hota hai; bins dispatch par.</p>
            ) : null}
            {!stocked.length ? <p className="text-lg">Is warehouse mein bin stock nahi hai.</p> : null}
            {stocked.map((location) => (
              <p key={location.code} className="flex min-h-14 items-center justify-between rounded-2xl border-2 border-black px-4 text-xl font-bold">
                <span>
                  {location.code} · {location.name}
                </span>
                <span>
                  {location.onHand} on hand · {location.reserved} reserved
                </span>
              </p>
            ))}
          </article>
        );
      })}
    </PageMain>
  );
}

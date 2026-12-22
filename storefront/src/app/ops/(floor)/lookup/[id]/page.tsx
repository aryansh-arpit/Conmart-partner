import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { PageMain, TapLink } from "@/components/ops/ui";
import { productStockReport } from "@/lib/ops/catalog";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function LookupDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const report = productStockReport(Number(id), session.warehouseId);
  if (!report) notFound();
  return (
    <PageMain>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{report.name}</h1>
          <p className="text-base">
            {report.brand} {report.sku ? `· ${report.sku}` : ""} · {report.unit} · {session.warehouseCode}
          </p>
        </div>
        <TapLink href="/ops/lookup"><Tx k="ops_back" /></TapLink>
      </div>
      {!report.variants.length ? <p className="text-base"><Tx k="ops_no_variant" /></p> : null}
      {report.variants.map((variant) => {
        const stocked = variant.locations.filter((location) => location.onHand !== 0 || location.reserved !== 0);
        return (
          <article key={variant.id} className="space-y-3 rounded-xl border border-line bg-white p-4">
            <h2 className="text-xl font-semibold">
              {variant.sku || variant.name} {variant.size} {variant.grade}
            </h2>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-line px-3 py-3">
                <p className="text-base font-medium"><Tx k="ops_website" /></p>
                <p className="text-4xl font-semibold">{variant.onHand}</p>
              </div>
              <div className="rounded-xl border border-line px-3 py-3">
                <p className="text-base font-medium"><Tx k="ops_reserved" /></p>
                <p className="text-4xl font-semibold">{variant.reserved}</p>
              </div>
              <div className="rounded-xl border border-line px-3 py-3">
                <p className="text-base font-medium"><Tx k="ops_incoming" /></p>
                <p className="text-4xl font-semibold">{variant.incoming}</p>
                <p className="text-base">
                  {t(lang, "ops_po_road", { po: variant.incomingPo, n: variant.incomingTransit })}
                </p>
              </div>
            </div>
            <h3 className="text-base font-semibold"><Tx k="ops_location" /></h3>
            {!variant.linked ? <p className="text-base"><Tx k="ops_store_zero" /></p> : null}
            {variant.linked && variant.binOnHand !== variant.onHand ? (
              <p className="text-base">{t(lang, "ops_bin_web", { bin: variant.binOnHand, web: variant.onHand })}</p>
            ) : null}
            {!stocked.length ? <p className="text-base"><Tx k="ops_no_bins" /></p> : null}
            {stocked.map((location) => (
              <p key={location.code} className="flex min-h-11 items-center justify-between rounded-xl border border-line px-4 text-base font-medium">
                <span>
                  {location.code} · {location.name}
                </span>
                <span>
                  {t(lang, "ops_hand_res", { on: location.onHand, res: location.reserved })}
                </span>
              </p>
            ))}
          </article>
        );
      })}
    </PageMain>
  );
}

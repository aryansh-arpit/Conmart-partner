import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { PrintButton } from "@/components/ops/print-button";
import { PageMain, TapLink } from "@/components/ops/ui";
import { getDispatch } from "@/lib/ops/fulfil";
import { requireOps } from "@/lib/ops/session";
import { formatInr, formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { displayStatus } from "@/lib/i18n/status";
import { translateFlash } from "@/lib/i18n/flash";

export const dynamic = "force-dynamic";

export default async function DispatchDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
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
          <h1 className="text-2xl font-semibold leading-none">{d.number}</h1>
          <p className="text-base">
            {d.warehouseName} · {formatWhen(d.createdAt, lang)} · {d.createdByName}
          </p>
        </div>
        <div className="no-print flex gap-2">
          <PrintButton k="ops_manifest" />
          <TapLink href="/ops/dispatch"><Tx k="ops_dispatch" /></TapLink>
        </div>
      </div>
      {ok === "dispatched" ? <p className="no-print text-base font-medium">{translateFlash(lang, ok)}</p> : null}
      <section className="rounded-xl border border-line bg-white p-4 text-base">
        <p className="font-semibold">{d.driverName}</p>
        <p>{d.driverPhone}</p>
        {d.vehicleNo ? <p>{d.vehicleNo}</p> : null}
      </section>
      <section className="space-y-2">
        {d.orders.map((row) => (
          <article key={row.fulfilmentId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-4 py-3">
            <span>
              <span className="block text-xl font-semibold">{row.orderNumber}<TestTag on={row.isTest} /></span>
              <span className="block text-base">
                {row.name} · {row.area || row.pincode} · {t(lang, "ops_packet_n", { n: row.packages })} · {displayStatus(lang, row.status)}
              </span>
            </span>
            <span className="text-base font-semibold">
              {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)}
            </span>
          </article>
        ))}
      </section>
      <p className="text-base font-semibold"><Tx k="ops_cod_total" />: {formatInr(cod)}</p>
    </PageMain>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { PrintButton } from "@/components/ops/print-button";
import { getFulfilment } from "@/lib/ops/fulfil";
import { requireOps } from "@/lib/ops/session";
import { allSettings } from "@/lib/settings";
import { formatInr } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

const CSS = `
@page { size: 100mm 150mm; margin: 3mm; }
@media print {
  html, body, .ops-kiosk { background: #fff !important; }
  .no-print { display: none !important; }
  .label { border: none !important; margin: 0 !important; page-break-after: always; break-after: page; }
}
.label { width: 94mm; min-height: 140mm; margin: 8px auto; padding: 4mm; border: 1px dashed #000; background: #fff; color: #000;
  font-family: ui-sans-serif, system-ui, sans-serif; display: flex; flex-direction: column; gap: 3mm; box-sizing: border-box; }
.label .big { font-size: 30pt; font-weight: 800; line-height: 1; letter-spacing: 0.02em; font-family: ui-monospace, monospace; }
.label .addr { font-size: 14pt; line-height: 1.25; }
.label .row { display: flex; justify-content: space-between; align-items: center; border-top: 2px solid #000; padding-top: 2mm; }
`;

export default async function LabelPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const f = getFulfilment(Number(id));
  if (!f || f.warehouseId !== session.warehouseId) notFound();
  const site = allSettings();
  const count = Math.max(1, f.packages);
  const collect = f.order.paymentMethod === "cod" && f.order.paymentStatus !== "paid";
  return (
    <div className="bg-white">
      <style>{CSS}</style>
      <div className="no-print flex flex-wrap gap-2 p-3">
        <PrintButton k="ops_print_labels" vars={{ n: count }} />
        <Link href={`/ops/print/challan/${f.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-base font-medium">
          <Tx k="ops_challan" />
        </Link>
        <Link href={`/ops/pack/${f.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-base font-medium">
          <Tx k="ops_back" />
        </Link>
      </div>
      {Array.from({ length: count }, (_, index) => (
        <section key={index} className="label">
          <div className="row" style={{ borderTop: "none", paddingTop: 0 }}>
            <span style={{ fontWeight: 800, fontSize: "14pt" }}>{site.store_name}</span>
            <span style={{ fontWeight: 800, fontSize: "18pt" }}>
              {index + 1}/{count}
            </span>
          </div>
          <p className="big">{f.order.number}</p>
          <div className="addr">
            <p style={{ fontWeight: 800 }}>{f.order.name}</p>
            <p>{f.order.phone}</p>
            <p>
              {f.order.address}
              {f.order.area ? `, ${f.order.area}` : ""}
              {f.order.landmark ? `, ${t(lang, "ops_near", { place: f.order.landmark })}` : ""}
            </p>
            <p style={{ fontSize: "22pt", fontWeight: 800 }}>{f.order.pincode}</p>
          </div>
          <div className="row">
            <span style={{ fontSize: "16pt", fontWeight: 800 }}>{collect ? `COD ${formatInr(f.order.totalPaise)}` : t(lang, "ops_prepaid")}</span>
            <span>{f.weightGrams ? t(lang, "ops_kg", { n: (f.weightGrams / 1000).toLocaleString("en-IN") }) : ""}</span>
          </div>
          <div className="row" style={{ fontSize: "10pt" }}>
            <span>
              {t(lang, "ops_from", { code: f.warehouseCode, city: f.cityName })}
            </span>
            <span>{f.dispatchNumber || f.pickListNumber}</span>
          </div>
        </section>
      ))}
    </div>
  );
}

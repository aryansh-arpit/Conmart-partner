import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { PrintButton } from "@/components/ops/print-button";
import { getFulfilment } from "@/lib/ops/fulfil";
import { requireOps } from "@/lib/ops/session";
import { allSettings } from "@/lib/settings";
import { formatInr, formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

const A4 = `
@page { size: A4; margin: 12mm; }
.challan { max-width: 186mm; font-size: 12pt; }
.challan table { width: 100%; border-collapse: collapse; }
.challan th, .challan td { border: 1px solid #000; padding: 4px 6px; text-align: left; vertical-align: top; }
.challan .num { text-align: right; }
`;

const THERMAL = `
@page { size: 80mm auto; margin: 3mm; }
.challan { max-width: 74mm; font-size: 10pt; }
.challan table { width: 100%; border-collapse: collapse; }
.challan th, .challan td { border-bottom: 1px dashed #000; padding: 2px 0; text-align: left; vertical-align: top; }
.challan .num { text-align: right; }
.challan .wide-only { display: none; }
`;

const COMMON = `
@media print {
  html, body, .ops-kiosk { background: #fff !important; }
  .no-print { display: none !important; }
}
.challan { color: #000; background: #fff; margin: 0 auto; padding: 8px; font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.3; }
`;

export default async function ChallanPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ size?: string }>;
}) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const f = getFulfilment(Number(id));
  if (!f || f.warehouseId !== session.warehouseId) notFound();
  const { size } = await searchParams;
  const thermal = size === "80";
  const site = allSettings();
  const shorts = f.lines.filter((line) => line.qtyPicked < line.qtyOrdered);
  const collect = f.order.paymentMethod === "cod" && f.order.paymentStatus !== "paid";
  return (
    <div className="bg-white">
      <style>{COMMON + (thermal ? THERMAL : A4)}</style>
      <div className="no-print flex flex-wrap gap-2 p-3">
        <PrintButton k="ops_print_challan" />
        <Link href={`/ops/print/challan/${f.id}${thermal ? "" : "?size=80"}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-base font-medium">
          {thermal ? <Tx k="ops_a4" /> : <Tx k="ops_thermal" />}
        </Link>
        <Link href={`/ops/print/label/${f.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-base font-medium">
          <Tx k="ops_label" />
        </Link>
        <Link href={`/ops/pack/${f.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-base font-medium">
          <Tx k="ops_back" />
        </Link>
      </div>
      <article className="challan">
        <header style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderBottom: "2px solid #000", paddingBottom: 6 }}>
          <div>
            <p style={{ fontSize: thermal ? "14pt" : "20pt", fontWeight: 800 }}>{site.store_name}</p>
            <p>{f.warehouseName} ({f.warehouseCode}), {f.cityName}</p>
            {f.warehouseAddress ? <p>{f.warehouseAddress}</p> : null}
            <p>{site.phone}{site.gstin ? ` · ${t(lang, "ops_gstin", { n: site.gstin })}` : ""}</p>
          </div>
          <div style={{ textAlign: thermal ? "left" : "right" }}>
            <p style={{ fontSize: thermal ? "12pt" : "16pt", fontWeight: 800 }}>{t(lang, "ops_dc")}</p>
            <p>{t(lang, "ops_dc_no", { n: f.order.number })}</p>
            <p>{t(lang, "ops_order_n", { n: f.order.number })}</p>
            <p>{formatWhen(f.packedAt || f.order.createdAt)}</p>
            {f.dispatchNumber ? <p>{t(lang, "ops_dispatch_n", { n: f.dispatchNumber })}</p> : null}
          </div>
        </header>
        <section style={{ marginTop: 8 }}>
          <p style={{ fontWeight: 700 }}>{t(lang, "ops_deliver_to")}</p>
          <p>{f.order.name} · {f.order.phone}</p>
          <p>
            {f.order.address}
            {f.order.area ? `, ${f.order.area}` : ""}
            {f.order.landmark ? `, ${t(lang, "ops_near", { place: f.order.landmark })}` : ""} - {f.order.pincode}
          </p>
          {f.order.gstin ? <p>{t(lang, "ops_gstin", { n: f.order.gstin })}</p> : null}
        </section>
        <table style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th className="wide-only">#</th>
              <th>{t(lang, "ops_item")}</th>
              <th className="num">{t(lang, "ops_order")}</th>
              <th className="num">{t(lang, "ops_packed")}</th>
              <th className="wide-only">{t(lang, "ops_unit")}</th>
            </tr>
          </thead>
          <tbody>
            {f.lines.map((line, index) => (
              <tr key={line.variantId}>
                <td className="wide-only">{index + 1}</td>
                <td>
                  {line.name}
                  {line.sku ? <span style={{ display: "block", fontSize: "0.85em" }}>{line.sku}</span> : null}
                </td>
                <td className="num">{line.qtyOrdered}</td>
                <td className="num" style={{ fontWeight: 700 }}>{line.qtyPicked}</td>
                <td className="wide-only">{line.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <section style={{ marginTop: 8 }}>
          <p>
            {t(lang, "ops_packets")}: <b>{f.packages}</b>
            {f.weightGrams ? <> · {t(lang, "ops_weight_line")}: <b>{t(lang, "ops_kg", { n: (f.weightGrams / 1000).toLocaleString("en-IN") })}</b></> : null}
          </p>
          <p>
            {t(lang, "ops_pay")}: <b>{f.order.paymentMethod.toUpperCase()}</b> ({f.order.paymentStatus}) · {t(lang, "ops_order_total", { amount: formatInr(f.order.totalPaise) })}
          </p>
          {collect ? <p style={{ fontSize: "1.2em", fontWeight: 800 }}>{t(lang, "ops_cod_collect")}: {formatInr(f.order.totalPaise)}{shorts.length ? ` ${t(lang, "ops_cod_short")}` : ""}</p> : null}
          {shorts.length ? <p style={{ fontWeight: 700 }}>{t(lang, "ops_short_list", { items: shorts.map((line) => `${line.name} ${line.qtyOrdered - line.qtyPicked}`).join(", ") })}</p> : null}
          {f.driverName ? <p>{t(lang, "ops_driver")}: {f.driverName} · {f.driverPhone}{f.vehicleNo ? ` · ${f.vehicleNo}` : ""}</p> : null}
        </section>
        <footer style={{ display: "grid", gridTemplateColumns: thermal ? "1fr" : "1fr 1fr 1fr", gap: 12, marginTop: thermal ? 12 : 36 }}>
          <p style={{ borderTop: "1px solid #000", paddingTop: 4 }}>{t(lang, "ops_packed_sign", { name: f.packedByName || "" })}</p>
          <p style={{ borderTop: "1px solid #000", paddingTop: 4 }}>{t(lang, "ops_driver_sign")}</p>
          <p style={{ borderTop: "1px solid #000", paddingTop: 4 }}>{t(lang, "ops_cust_sign")}</p>
        </footer>
        <p style={{ marginTop: 8, fontSize: "0.8em" }}>{t(lang, "ops_not_invoice")}</p>
      </article>
    </div>
  );
}

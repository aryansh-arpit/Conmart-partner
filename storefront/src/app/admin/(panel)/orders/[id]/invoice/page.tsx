import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { PrintButton } from "@/components/ops/print-button";
import { loadInvoice } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ slip?: string }> }) {
  await requireStaff("orders.read");
  const { id } = await params;
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const slip = query.slip === "1";
  const loaded = loadInvoice(Number(id));
  if (!loaded) notFound();
  const { order, invoice, settings } = loaded;
  return (
    <article className="mx-auto max-w-3xl bg-white p-4 text-sm sm:p-6">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <PrintButton label={slip ? t(lang, "admin_print_slip") : t(lang, "admin_print")} />
        <a href={`/admin/orders/${order.id}/invoice/pdf${slip ? "?slip=1" : ""}`} className="inline-flex min-h-12 items-center rounded-xl bg-navy px-4 text-sm font-medium text-white"><Tx k="admin_download_pdf" /></a>
        <Link href={slip ? `/admin/orders/${order.id}/invoice` : `/admin/orders/${order.id}/invoice?slip=1`} className="inline-flex min-h-12 items-center rounded-xl border border-line px-4 font-medium">{slip ? <Tx k="admin_tax_invoice" /> : <Tx k="admin_packing_slip" />}</Link>
        <Link href={`/admin/orders/${order.id}`} className="inline-flex min-h-12 items-center px-2 font-medium text-navy"><Tx k="admin_order" /></Link>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="display text-3xl font-semibold sm:text-4xl">{settings.legal_name || "Conmart"}</h1>
          <p>{settings.address}</p>
          <p>GSTIN {settings.gstin || t(lang, "admin_gstin_not_set")} · {settings.state_name} ({settings.state_code})</p>
          <p>{settings.phone} · {settings.email}</p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-semibold">{slip ? t(lang, "admin_packing_slip") : t(lang, "admin_tax_invoice")}</p>
          <p>{order.invoiceNumber}</p>
          <p><Tx k="admin_order" /> {order.number}{order.isTest ? " · TEST" : ""}</p>
          <p>{formatWhen(order.issuedAt || order.createdAt)}</p>
          <p>{t(lang, "admin_place_supply", { city: order.cityName })}</p>
          {!slip ? <p>{invoice.intraState ? t(lang, "admin_intra") : t(lang, "admin_inter")}</p> : null}
        </div>
      </div>
      <div className="mt-4">
        <p className="font-semibold">{slip ? t(lang, "admin_deliver_to") : t(lang, "admin_bill_to")}</p>
        <p>{order.guestName}</p>
        <p>{order.addressLine}, {order.area} {order.landmark} {order.pincode}</p>
        <p>{order.guestPhone}{order.gstin ? ` · GSTIN ${order.gstin}` : ""}</p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className="py-2 font-medium"><Tx k="admin_item" /></th><th className="font-medium">HSN</th><th className="font-medium"><Tx k="qty" /></th>
              {slip ? null : <><th className="font-medium"><Tx k="admin_rate" /></th><th className="font-medium"><Tx k="admin_taxable" /></th><th className="font-medium"><Tx k="admin_cgst" /></th><th className="font-medium"><Tx k="admin_sgst" /></th><th className="font-medium"><Tx k="admin_igst" /></th><th className="text-right font-medium"><Tx k="admin_amount" /></th></>}
            </tr>
          </thead>
          <tbody>
            {invoice.lines.filter((line) => !slip || line.name !== "Delivery").map((line) => (
              <tr key={`${line.name}-${line.sku}-${line.hsn}`} className="border-b border-line">
                <td className="py-2">{line.name}{line.sku ? <span className="block text-xs text-steel">{line.sku}</span> : null}</td>
                <td>{line.hsn}</td>
                <td>{line.qty}</td>
                {slip ? null : (
                  <>
                    <td>{formatInr(line.ratePaise)}</td>
                    <td>{formatInr(line.taxablePaise)}</td>
                    <td>{formatInr(line.cgstPaise)}</td>
                    <td>{formatInr(line.sgstPaise)}</td>
                    <td>{formatInr(line.igstPaise)}</td>
                    <td className="text-right">{formatInr(line.totalPaise)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {slip ? null : (
        <div className="ml-auto mt-3 w-full max-w-xs space-y-1">
          <p className="flex justify-between"><span><Tx k="admin_taxable_value" /></span><span>{formatInr(invoice.taxablePaise)}</span></p>
          <p className="flex justify-between"><span><Tx k="admin_cgst" /></span><span>{formatInr(invoice.cgstPaise)}</span></p>
          <p className="flex justify-between"><span><Tx k="admin_sgst" /></span><span>{formatInr(invoice.sgstPaise)}</span></p>
          <p className="flex justify-between"><span><Tx k="admin_igst" /></span><span>{formatInr(invoice.igstPaise)}</span></p>
          <p className="flex justify-between"><span><Tx k="discount" /></span><span>{formatInr(invoice.discountPaise)}</span></p>
          <p className="flex justify-between font-semibold"><span><Tx k="admin_grand_total" /></span><span>{formatInr(invoice.grandPaise)}</span></p>
          <p className="pt-2 text-xs">{invoice.words}</p>
        </div>
      )}
      <p className="mt-4 text-xs text-steel"><Tx k="admin_invoice_note" /></p>
    </article>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/ops/print-button";
import { loadInvoice } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { assertOrderScope } from "@/lib/order-scope";
import { formatInr, formatWhen } from "@/lib/money";

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ slip?: string }> }) {
  const user = await requireStaff("orders.read");
  const { id } = await params;
  const query = await searchParams;
  const slip = query.slip === "1";
  const loaded = loadInvoice(Number(id));
  if (!loaded) notFound();
  if (!assertOrderScope(user, { id: loaded.order.id, storeId: loaded.order.storeId }).ok) notFound();
  const { order, invoice, settings } = loaded;
  return (
    <article className="mx-auto max-w-3xl bg-white p-4 text-sm sm:p-6">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <PrintButton label={slip ? "Print packing slip" : "Print"} />
        <a href={`/admin/orders/${order.id}/invoice/pdf${slip ? "?slip=1" : ""}`} className="inline-flex min-h-12 items-center rounded-xl bg-navy px-4 text-sm font-semibold text-white">Download PDF</a>
        <Link href={slip ? `/admin/orders/${order.id}/invoice` : `/admin/orders/${order.id}/invoice?slip=1`} className="inline-flex min-h-12 items-center rounded-xl border border-line px-4 font-semibold">{slip ? "Tax invoice" : "Packing slip"}</Link>
        <Link href={`/admin/orders/${order.id}`} className="inline-flex min-h-12 items-center px-2 font-semibold text-navy">Order</Link>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="display text-3xl sm:text-4xl">{settings.legal_name || "Conmart"}</h1>
          <p>{settings.address}</p>
          <p>GSTIN {settings.gstin || "Not set"} · {settings.state_name} ({settings.state_code})</p>
          {loaded.gstPending ? <p className="font-semibold text-navy">{loaded.gstPendingMessage}</p> : null}
          <p>{settings.phone} · {settings.email}</p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-semibold">{slip ? "Packing slip" : "Tax invoice"}</p>
          <p>{order.invoiceNumber || "Invoice number not issued"}</p>
          <p>Order {order.number}{order.isTest ? " · TEST" : ""}</p>
          <p>{formatWhen(order.issuedAt || order.createdAt)}</p>
          <p>Place of supply: {order.cityName}</p>
          {!slip && !loaded.gstPending && invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise > 0 ? <p>{invoice.intraState ? "Intra-state · CGST + SGST" : "Inter-state · IGST"}</p> : null}
        </div>
      </div>
      <div className="mt-4">
        <p className="font-semibold">{slip ? "Deliver to" : "Bill to"}</p>
        <p>{order.guestName}</p>
        <p>{order.addressLine}, {order.area} {order.landmark} {order.pincode}</p>
        <p>{order.guestPhone}{order.gstin ? ` · GSTIN ${order.gstin}` : ""}</p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className="py-2">Item</th><th>HSN</th><th>Qty</th>
              {slip ? null : <><th>Rate</th><th>Taxable</th>{!loaded.gstPending && invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise > 0 ? <><th>CGST</th><th>SGST</th><th>IGST</th></> : null}<th className="text-right">Amount</th></>}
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
                    {!loaded.gstPending && invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise > 0 ? (
                      <>
                        <td>{formatInr(line.cgstPaise)}</td>
                        <td>{formatInr(line.sgstPaise)}</td>
                        <td>{formatInr(line.igstPaise)}</td>
                      </>
                    ) : null}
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
          <p className="flex justify-between"><span>Taxable value</span><span>{formatInr(invoice.taxablePaise)}</span></p>
          {!loaded.gstPending && invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise > 0 ? (
            <>
              <p className="flex justify-between"><span>CGST</span><span>{formatInr(invoice.cgstPaise)}</span></p>
              <p className="flex justify-between"><span>SGST</span><span>{formatInr(invoice.sgstPaise)}</span></p>
              <p className="flex justify-between"><span>IGST</span><span>{formatInr(invoice.igstPaise)}</span></p>
            </>
          ) : null}
          <p className="flex justify-between"><span>Discount</span><span>{formatInr(invoice.discountPaise)}</span></p>
          {order.deliveryFeeWaivedPaise ? (
            <p className="text-sm" data-testid="invoice-fee-waived">
              Delivery <s>{formatInr(order.deliveryFeeOriginalPaise)}</s> → {formatInr(0)}
              {order.deliveryFeeWaiverReason === "late" ? ". Delivery fee waived because your order is late. Sorry!" : ". Delivery fee waived."}
            </p>
          ) : null}
          <p className="flex justify-between font-semibold"><span>Grand total</span><span>{formatInr(invoice.grandPaise)}</span></p>
          {order.walletPaidPaise ? <p className="flex justify-between"><span>Paid from Conmart Wallet</span><span>{formatInr(order.walletPaidPaise)}</span></p> : null}
          <p className="pt-2 text-xs">{invoice.words}</p>
        </div>
      )}
      <p className="mt-4 text-xs text-steel">Prices are GST-inclusive. Confirm the legal name, GSTIN, and state code in Settings before handing this to a customer.</p>
    </article>
  );
}

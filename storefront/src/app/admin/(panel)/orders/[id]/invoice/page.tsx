import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getDb, getSqlite } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { gstFromInclusive } from "@/lib/pricing";
import { formatInr, formatWhen } from "@/lib/money";
import { allSettings } from "@/lib/settings";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("orders.read");
  const { id } = await params;
  const order = getDb().select().from(orders).where(eq(orders.id, Number(id))).get();
  if (!order) notFound();
  const items = getDb().select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  const city = getSqlite().prepare("SELECT name FROM cities WHERE id = ?").get(order.cityId) as { name: string };
  const settings = allSettings();
  const goodsTax = items.reduce((sum, item) => sum + gstFromInclusive(item.unitPaise * item.qty, item.gstRateBps), 0);
  return (
    <article className="mx-auto max-w-3xl bg-white p-6 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="display text-4xl">{settings.legal_name || "Conmart"}</h1>
          <p>{settings.address}</p>
          <p>GSTIN {settings.gstin || "Not set"} · {settings.state_name} ({settings.state_code})</p>
          <p>{settings.phone} · {settings.email}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold">Tax invoice</p>
          <p>{order.number}{order.isTest ? " · TEST" : ""}</p>
          <p>{formatWhen(order.createdAt)}</p>
          <p>Place of supply: {city.name}</p>
        </div>
      </div>
      <div className="mt-4">
        <p className="font-semibold">Bill to</p>
        <p>{order.guestName}</p>
        <p>{order.addressLine}, {order.area} {order.pincode}</p>
        <p>{order.guestPhone}{order.gstin ? ` · GSTIN ${order.gstin}` : ""}</p>
      </div>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-b border-line text-left">
            <th className="py-2">Item</th><th>Qty</th><th>Rate</th><th>GST</th><th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-b border-line">
              <td className="py-2">{item.name}</td>
              <td>{item.qty}</td>
              <td>{formatInr(item.unitPaise)}</td>
              <td>{(item.gstRateBps / 100).toFixed(0)}%</td>
              <td className="text-right">{formatInr(item.unitPaise * item.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-3 w-64 space-y-1">
        <p className="flex justify-between"><span>Subtotal</span><span>{formatInr(order.subtotalPaise)}</span></p>
        <p className="flex justify-between"><span>Discount</span><span>{formatInr(order.discountPaise)}</span></p>
        <p className="flex justify-between"><span>Delivery</span><span>{formatInr(order.deliveryPaise)}</span></p>
        <p className="flex justify-between"><span>GST included</span><span>{formatInr(order.taxPaise || goodsTax)}</span></p>
        <p className="flex justify-between font-semibold"><span>Total</span><span>{formatInr(order.totalPaise)}</span></p>
      </div>
      <p className="mt-4 text-xs text-steel">Prices are GST-inclusive. Confirm the legal name and GSTIN in Settings before handing this to a customer.</p>
      <p className="no-print mt-4 text-sm">Use the browser print command to save or print this bill.</p>
    </article>
  );
}

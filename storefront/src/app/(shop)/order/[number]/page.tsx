import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { currentCustomer, currentStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { t } from "@/lib/i18n";
import { formatInr, formatWhen } from "@/lib/money";
import { displayPhone } from "@/lib/phone";
import { shopContext } from "@/lib/shop-context";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ t?: string }> }) {
  const { number } = await params;
  const query = await searchParams;
  const shop = await shopContext();
  const order = getDb().select().from(orders).where(eq(orders.number, number)).get();
  const customer = await currentCustomer();
  const staff = await currentStaff();
  if (!order) notFound();
  const allowed = order.publicToken === query.t || (customer && order.customerId === customer.id) || Boolean(staff);
  if (!allowed) notFound();
  const items = getDb().select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-ok">{t(shop.lang, "order_thanks")}</p>
      <h1 className="display text-4xl">{order.number}</h1>
      <p className="text-sm text-steel">{formatWhen(order.createdAt)} · {order.status.replaceAll("_", " ")} · {order.paymentMethod.toUpperCase()} · {order.paymentStatus}</p>
      <p>{order.guestName} · {displayPhone(order.guestPhone)}</p>
      <p>{order.addressLine}, {order.area} {order.pincode}</p>
      <a className="inline-flex h-12 items-center font-semibold text-navy" href={`/orders/${order.id}/track?t=${order.publicToken}`}>Track this delivery</a>
      <ul className="space-y-1 rounded-2xl border border-line bg-white p-4 text-sm">
        {items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span>
              {item.qty} × {item.name}
              {item.shadeCode ? <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel"><span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: item.shadeHex || "#E8E6E1" }} />Shade: {item.shadeCode} {item.shadeName}</span> : null}
            </span>
            <span>{formatInr(item.unitPaise * item.qty)}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-line pt-2 font-semibold"><span>{t(shop.lang, "total")}</span><span>{formatInr(order.totalPaise)}</span></li>
      </ul>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { TestTag } from "@/components/test-tag";
import { eq } from "drizzle-orm";
import { assignRider, refundOrder, setOrderStatus } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getDb, getSqlite } from "@/lib/db";
import { orderEvents, orderItems, orders, staff } from "@/lib/db/schema";
import { formatInr, formatWhen } from "@/lib/money";
import { allowedTargets, can, type OrderStatus } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";

export default async function OrderDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("orders.read");
  const { id } = await params;
  const query = await searchParams;
  const order = getDb().select().from(orders).where(eq(orders.id, Number(id))).get();
  if (!order) notFound();
  if (user.storeId && order.storeId && user.storeId !== order.storeId && user.role === "store_manager") notFound();
  const items = getDb().select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  const events = getDb().select().from(orderEvents).where(eq(orderEvents.orderId, order.id)).all();
  const riders = getDb().select().from(staff).all().filter((person) => person.role === "rider" && person.active);
  const city = getSqlite().prepare("SELECT name FROM cities WHERE id = ?").get(order.cityId) as { name: string };
  const targets = allowedTargets(order.status as OrderStatus, user.role);
  const whatsapp = getSetting("whatsapp");
  const text = encodeURIComponent(`Conmart order ${order.number} is ${order.status.replaceAll("_", " ")}. ${order.guestName}, ${order.addressLine} ${order.pincode}. Total due on screen.`);
  return (
    <div className="space-y-4">
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">That update was not allowed.</p> : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-4xl">{order.number}<TestTag on={order.isTest} /></h1>
          <p className="text-sm text-steel">{formatWhen(order.createdAt)} · {city.name} · {order.status.replaceAll("_", " ")}</p>
        </div>
        <Link href={`/admin/orders/${order.id}/invoice`} className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold leading-[2.75rem] text-white">GST bill</Link>
      </div>
      <section className="rounded-2xl border border-line bg-white p-4 text-sm">
        <p className="font-semibold">{order.guestName} · {order.guestPhone}</p>
        <p>{order.addressLine}</p>
        <p>{order.area} {order.landmark} {order.pincode}</p>
        {order.gstin ? <p>GSTIN {order.gstin}</p> : null}
        <p className="mt-2">Payment {order.paymentMethod} · {order.paymentStatus}{order.couponCode ? ` · ${order.couponCode}` : ""}</p>
        <p>Subtotal {formatInr(order.subtotalPaise)} · Discount {formatInr(order.discountPaise)} · Delivery {formatInr(order.deliveryPaise)}</p>
        <p className="font-semibold">Total {formatInr(order.totalPaise)} · GST included {formatInr(order.taxPaise)}</p>
        <a className="mt-2 inline-block font-semibold text-navy" href={`https://wa.me/${whatsapp}?text=${text}`}>WhatsApp the store</a>
      </section>
      <ul className="space-y-1 rounded-2xl border border-line bg-white p-4 text-sm">
        {items.map((item) => <li key={item.id} className="flex justify-between"><span>{item.qty} × {item.name}</span><span>{formatInr(item.unitPaise * item.qty)}</span></li>)}
      </ul>
      {targets.length && can(user.role, "orders.update") ? (
        <form action={setOrderStatus} className="flex flex-wrap gap-2 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <select name="status" className="h-11 rounded-lg border border-line px-2">{targets.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select>
          <input name="note" placeholder="Note" className="h-11 flex-1 rounded-lg border border-line px-3" />
          <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Update status</button>
        </form>
      ) : null}
      {can(user.role, "orders.assign") ? (
        <form action={assignRider} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <select name="riderId" className="h-11 rounded-lg border border-line bg-white px-2">{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Assign rider</button>
        </form>
      ) : null}
      {can(user.role, "orders.refund") && order.status !== "cancelled" ? (
        <form action={refundOrder} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <input name="amount" placeholder="Refund ₹" className="h-11 rounded-lg border border-line px-3" />
          <button className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Record refund</button>
        </form>
      ) : null}
      <ol className="space-y-1 text-sm text-steel">
        {events.map((event) => <li key={event.id}>{formatWhen(event.createdAt)} · {event.status} · {event.actor} {event.note}</li>)}
      </ol>
    </div>
  );
}

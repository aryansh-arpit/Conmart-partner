import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { adminDeliveryStatus, adminEventNote, adminFlash, adminOrderStatus, adminPayStatus, adminVehicle } from "@/components/admin-ui";
import { eq } from "drizzle-orm";
import { refundOrder, setOrderStatus } from "@/lib/actions/admin";
import { assignOrderRider, saveOrderAddress, saveOrderNote } from "@/lib/actions/admin-phase1";
import { listDeliveryRiders, orderTimeline } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { getDb, getSqlite } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { t, type Lang } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { allowedTargets, can, type OrderStatus } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";

function paymentMethodLabel(lang: Lang, method: string) {
  if (method === "cod") return t(lang, "pay_cod");
  if (method === "razorpay") return t(lang, "pay_razorpay");
  if (method === "khata") return t(lang, "pay_khata");
  return method.toUpperCase();
}

export default async function OrderDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("orders.read");
  const { id } = await params;
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const order = getDb().select().from(orders).where(eq(orders.id, Number(id))).get();
  if (!order) notFound();
  if (user.storeId && order.storeId && user.storeId !== order.storeId && user.role === "store_manager") notFound();
  const items = getDb().select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  const events = orderTimeline(order.id);
  const riders = listDeliveryRiders(order.cityId);
  const city = getSqlite().prepare("SELECT name FROM cities WHERE id = ?").get(order.cityId) as { name: string };
  const delivery = getSqlite().prepare(`SELECT r.name as name, o.delivery_status as deliveryStatus FROM orders o LEFT JOIN riders r ON r.id = o.delivery_rider_id WHERE o.id = ?`).get(order.id) as { name: string | null; deliveryStatus: string };
  const targets = allowedTargets(order.status as OrderStatus, user.role).filter((status) => status !== "cancelled");
  const whatsapp = getSetting("whatsapp");
  const text = encodeURIComponent(`Conmart order ${order.number} is ${order.status.replaceAll("_", " ")}. ${order.guestName}, ${order.addressLine} ${order.pincode}.`);
  return (
    <div className="space-y-4">
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-3xl font-semibold sm:text-4xl">{order.number}<TestTag on={order.isTest} /></h1>
          <p className="text-sm text-steel">{formatWhen(order.createdAt, lang)} · {city.name} · {adminOrderStatus(lang, order.status)}{delivery.deliveryStatus ? ` · ${adminDeliveryStatus(lang, delivery.deliveryStatus)}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/orders/${order.id}/invoice`} className="inline-flex h-11 items-center rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_gst_invoice" /></Link>
          <Link href={`/admin/orders/${order.id}/invoice?slip=1`} className="inline-flex h-11 items-center rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_packing_slip" /></Link>
        </div>
      </div>
      <section className="rounded-2xl border border-line bg-white p-4 text-sm">
        <p className="font-semibold">{order.guestName} · {order.guestPhone}</p>
        <p>{order.addressLine}</p>
        <p>{order.area} {order.landmark} {order.pincode}</p>
        {order.gstin ? <p>GSTIN {order.gstin}</p> : null}
        <p className="mt-2">{t(lang, "admin_payment_line", { method: paymentMethodLabel(lang, order.paymentMethod), status: adminPayStatus(lang, order.paymentStatus) })}{order.couponCode ? ` · ${order.couponCode}` : ""}</p>
        <p>{t(lang, "admin_money_line", { sub: formatInr(order.subtotalPaise), disc: formatInr(order.discountPaise), del: formatInr(order.deliveryPaise) })}</p>
        <p className="font-semibold">{t(lang, "admin_total_gst", { total: formatInr(order.totalPaise), gst: formatInr(order.taxPaise) })}{order.refundPaise ? ` · ${t(lang, "admin_refunded_amt", { amount: formatInr(order.refundPaise) })}` : ""}</p>
        {delivery.name ? <p>{t(lang, "admin_delivery_partner", { name: delivery.name })}</p> : null}
        {order.cancelReason ? <p>{t(lang, "admin_cancel_reason", { reason: order.cancelReason })}</p> : null}
        {order.note ? <p>{t(lang, "admin_note_line", { note: order.note })}</p> : null}
        <a className="mt-2 inline-block font-medium text-navy" href={`https://wa.me/${whatsapp}?text=${text}`}><Tx k="admin_wa_store" /></a>
      </section>
      <ul className="space-y-1 rounded-2xl border border-line bg-white p-4 text-sm">
        {items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span>
              {item.qty} × {item.name}
              {item.shadeCode ? <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel"><span className="inline-block h-3 w-3 rounded-full border border-black/15" style={{ background: item.shadeHex || "#E8E6E1" }} />{t(lang, "admin_shade", { code: item.shadeCode, name: item.shadeName || "" })}</span> : null}
            </span>
            <span>{formatInr(item.unitPaise * item.qty)}</span>
          </li>
        ))}
      </ul>
      {targets.length && can(user.role, "orders.update") ? (
        <form action={setOrderStatus} className="flex flex-wrap gap-2 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <select name="status" className="h-11 rounded-lg border border-line px-2 text-base">{targets.map((status) => <option key={status} value={status}>{adminOrderStatus(lang, status)}</option>)}</select>
          <input name="note" placeholder={t(lang, "admin_note")} className="h-11 min-w-40 flex-1 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_update_status" /></button>
        </form>
      ) : null}
      {can(user.role, "orders.assign") ? (
        <form action={assignOrderRider} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <select name="riderId" className="h-11 min-w-48 rounded-lg border border-line bg-white px-2 text-base" aria-label={t(lang, "admin_delivery_partner", { name: "" }).trim()}>
            {riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}{rider.isTest ? " · TEST" : ""} · {adminVehicle(lang, rider.vehicleType)}{rider.online ? ` · ${t(lang, "admin_online")}` : ""}</option>)}
          </select>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_assign_partner" /></button>
        </form>
      ) : null}
      {!riders.length && can(user.role, "orders.assign") ? <p className="text-sm text-steel">{t(lang, "admin_no_partners", { city: city.name })}</p> : null}
      {can(user.role, "orders.update") ? (
        <form action={saveOrderAddress} className="grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2">
          <input type="hidden" name="id" value={order.id} />
          <input name="address" defaultValue={order.addressLine} required className="h-11 rounded-lg border border-line px-3 text-base sm:col-span-2" aria-label={t(lang, "admin_address")} />
          <input name="area" defaultValue={order.area} placeholder={t(lang, "area")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="landmark" defaultValue={order.landmark} placeholder={t(lang, "landmark")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="pincode" defaultValue={order.pincode} required className="h-11 rounded-lg border border-line px-3 text-base" aria-label={t(lang, "admin_pincode")} />
          <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_address" /></button>
        </form>
      ) : null}
      {can(user.role, "orders.update") ? (
        <form action={saveOrderNote} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <input name="note" defaultValue={order.note} placeholder={t(lang, "admin_internal_note")} className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_save_note" /></button>
        </form>
      ) : null}
      {can(user.role, "orders.cancel") && order.status !== "cancelled" && order.status !== "delivered" ? (
        <form action={setOrderStatus} className="flex flex-wrap gap-2 rounded-2xl border border-bad/40 bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="status" value="cancelled" />
          <input name="note" required placeholder={t(lang, "admin_cancel_reason_ph")} className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg border border-bad px-3 text-sm font-medium text-bad"><Tx k="admin_cancel_order" /></button>
        </form>
      ) : null}
      {can(user.role, "orders.refund") && order.status !== "cancelled" ? (
        <form action={refundOrder} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <input name="amount" placeholder={t(lang, "admin_refund_ph")} className="h-11 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg border border-bad px-3 text-sm font-medium text-bad"><Tx k="admin_record_refund" /></button>
        </form>
      ) : null}
      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold"><Tx k="admin_timeline" /></h2>
        <ol className="mt-2 space-y-1 text-sm text-steel">
          {events.map((event, index) => <li key={`${event.at}-${event.status}-${index}`}>{formatWhen(event.at, lang)} · {adminOrderStatus(lang, event.status)} · {event.actor} {adminEventNote(lang, event.note)}</li>)}
        </ol>
      </section>
    </div>
  );
}

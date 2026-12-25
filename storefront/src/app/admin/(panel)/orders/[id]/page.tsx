import Link from "next/link";
import { notFound } from "next/navigation";
import { TestTag } from "@/components/test-tag";
import { eq } from "drizzle-orm";
import { handoverOrderAction, refundOrder, setOrderStatus, unlockPodOtpAction } from "@/lib/actions/admin";
import { assignOrderRider, saveOrderAddress, saveOrderNote } from "@/lib/actions/admin-phase1";
import { listDeliveryRiders, orderTimeline } from "@/lib/admin-phase1";
import { readCheckoutLang, requireStaff } from "@/lib/auth";
import { orderHasAssignedRider, riderRequiredMessage, statusRequiresRider } from "@/lib/rider-required";
import { getDb, getSqlite } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { formatInr, formatWhen } from "@/lib/money";
import { listRefunds } from "@/lib/refunds";
import { randomId } from "@/lib/passwords";
import { allowedTargets, can, type OrderStatus } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { assertOrderScope } from "@/lib/order-scope";
import { listFeeAdjustments, maybeEvaluateLateFee, waiverView } from "@/lib/late-fee-waiver";
import { reverseDeliveryFeeWaiverAction, waiveDeliveryFeeAction } from "@/lib/actions/late-fee-waiver";
import { slaAlertsForOrder } from "@/lib/sla/engine";
import { orderCancelAdminView } from "@/lib/order-cancel-flow";
import { listReturnCasesAdmin } from "@/lib/guided-return";

export default async function OrderDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("orders.read");
  const { id } = await params;
  const query = await searchParams;
  maybeEvaluateLateFee(Number(id));
  const order = getDb().select().from(orders).where(eq(orders.id, Number(id))).get();
  if (!order) notFound();
  const waiver = waiverView(order.id);
  const adjustments = listFeeAdjustments(order.id);
  if (!assertOrderScope(user, order).ok) notFound();
  const items = getDb().select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  const events = orderTimeline(order.id);
  const riders = listDeliveryRiders(order.cityId);
  const city = getSqlite().prepare("SELECT name FROM cities WHERE id = ?").get(order.cityId) as { name: string };
  const delivery = getSqlite().prepare(`SELECT r.name as name, o.delivery_status as deliveryStatus, o.pod_otp_locked_until as otpLockedUntil, COALESCE(o.pod_otp_attempts, 0) as otpAttempts, COALESCE(o.handed_over_staff_name, '') as handoverStaff FROM orders o LEFT JOIN riders r ON r.id = o.delivery_rider_id WHERE o.id = ?`).get(order.id) as { name: string | null; deliveryStatus: string; otpLockedUntil: string | null; otpAttempts: number; handoverStaff: string };
  const refunds = listRefunds(order.id);
  const refundKey = randomId(12);
  const lang = await readCheckoutLang();
  const riderAssigned = orderHasAssignedRider(order.id);
  const targets = allowedTargets(order.status as OrderStatus, user.role).filter((status) => status !== "cancelled");
  const riderHint = riderRequiredMessage(lang);
  const whatsapp = getSetting("whatsapp");
  const text = encodeURIComponent(`Conmart order ${order.number} is ${order.status.replaceAll("_", " ")}. ${order.guestName}, ${order.addressLine} ${order.pincode}.`);
  return (
    <div className="space-y-4">
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-3xl sm:text-4xl">{order.number}<TestTag on={order.isTest} /></h1>
          <p className="text-sm text-steel">{formatWhen(order.createdAt)} · {city.name} · {order.status.replaceAll("_", " ")}{delivery.deliveryStatus ? ` · ${delivery.deliveryStatus}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/orders/${order.id}/invoice`} className="inline-flex h-11 items-center rounded-lg bg-navy px-3 text-sm font-semibold text-white">GST invoice</Link>
          <Link href={`/admin/orders/${order.id}/invoice?slip=1`} className="inline-flex h-11 items-center rounded-lg border border-line px-3 text-sm font-semibold">Packing slip</Link>
        </div>
      </div>
      <section className="rounded-2xl border border-line bg-white p-4 text-sm">
        <p className="font-semibold">{order.guestName} · {order.guestPhone}</p>
        <p>{order.addressLine}</p>
        <p>{order.area} {order.landmark} {order.pincode}</p>
        {order.gstin ? <p>GSTIN {order.gstin}</p> : null}
        <p className="mt-2">Payment {order.paymentMethod} · {order.paymentStatus}{order.couponCode ? ` · ${order.couponCode}` : ""}</p>
        {order.kaarigarCode ? <p>Kaarigar {order.kaarigarCode}{order.kaarigarAttribution ? ` · ${order.kaarigarAttribution}` : ""}{order.kaarigarDiscountPaise ? ` · discount ${formatInr(order.kaarigarDiscountPaise)}` : ""}</p> : null}
        <p>Subtotal {formatInr(order.subtotalPaise)} · Discount {formatInr(order.discountPaise)} · Delivery {waiver.deliveryFeeWaivedPaise ? <><s>{formatInr(waiver.deliveryFeeOriginalPaise)}</s> {formatInr(0)}</> : formatInr(order.deliveryPaise)}</p>
        {waiver.deliveryFeeWaivedPaise > 0 ? (
          <p className="font-semibold text-ok" data-testid="admin-fee-waived">
            Delivery fee waived{waiver.deliveryFeeWaiverReason === "late" ? " — late" : ` — ${waiver.deliveryFeeWaiverReason}`}
            {waiver.deliveryFeeWaivedAt ? ` · ${formatWhen(waiver.deliveryFeeWaivedAt)}` : ""}
            {` · original ${formatInr(waiver.deliveryFeeOriginalPaise)}`}
          </p>
        ) : null}
        <p className="font-semibold">Total {formatInr(order.totalPaise)}{order.gstin && order.taxPaise > 0 ? ` · GST included ${formatInr(order.taxPaise)}` : ""}{order.walletPaidPaise ? ` · Paid from Conmart Wallet ${formatInr(order.walletPaidPaise)}` : ""}{order.refundPaise ? ` · Refunded ${formatInr(order.refundPaise)} to wallet` : ""}</p>
        {delivery.name ? <p>Delivery partner {delivery.name}</p> : null}
        {delivery.handoverStaff ? <p>Handed over by {delivery.handoverStaff}</p> : null}
        {delivery.otpLockedUntil && delivery.otpLockedUntil > new Date().toISOString() ? <p className="text-bad">Delivery OTP locked until {formatWhen(delivery.otpLockedUntil)} after {delivery.otpAttempts} wrong tries.</p> : null}
        {slaAlertsForOrder(order.id).map((alert) => (
          <p key={alert.rule} className="text-bad">SLA: {alert.rule.replaceAll("_", " ")} · stuck {alert.minutesStuck} min · notified {alert.notifyCount}</p>
        ))}
        {order.cancelReason ? <p>Cancel reason: {order.cancelReason}</p> : null}
        {order.cancelReasonCode ? <p data-testid="admin-cancel-reason">Reason code: {order.cancelReasonCode}{order.cancelReasonText ? ` · ${order.cancelReasonText}` : ""}{order.cancelComment ? ` · ${order.cancelComment}` : ""}</p> : null}
        {order.returnToWarehouse ? <p>Return to warehouse: {order.returnToWarehouseStatus || "pending"}</p> : null}
        {order.extraRiderFeePaise ? <p>Extra rider fee: {formatInr(order.extraRiderFeePaise)} ({order.extraRiderFeeKind})</p> : null}
        {orderCancelAdminView(order.id).exchanges.map((row) => (
          <p key={`ex-${(row as { id: number }).id}`} data-testid="admin-exchange">Exchange request · rider fee {formatInr((row as { riderFeePaise: number }).riderFeePaise)} · {(row as { status: string }).status}</p>
        ))}
        {listReturnCasesAdmin().filter((row) => Number(row.orderId) === order.id).map((row) => (
          <p key={`rc-${String(row.id)}`} data-testid="admin-return-case">Return case · {String(row.reasonCode)} · delivered {String(row.deliveredAt || "")} · window {String(row.windowHours)}h · QC {String(row.qcStatus)}{row.photoUrl ? ` · photo ${String(row.photoUrl)}` : ""}{row.exchangeOrderId ? ` · exchange order ${String(row.exchangeOrderId)}` : ""}</p>
        ))}
        {order.exchangeOfOrderId ? <p>Exchange of order {order.exchangeOfOrderId}, item {order.exchangeOfItemId}</p> : null}
        {orderCancelAdminView(order.id).addressChanges.map((row) => (
          <p key={`ad-${(row as { id: number }).id}`} data-testid="admin-address-change">Address change · {(row as { oldAddressLine: string }).oldAddressLine} → {(row as { newAddressLine: string }).newAddressLine} · fee {formatInr((row as { riderFeePaise: number }).riderFeePaise)}</p>
        ))}
        {order.note ? <p>Note: {order.note}</p> : null}
        <a className="mt-2 inline-block font-semibold text-navy" href={`https://wa.me/${whatsapp}?text=${text}`}>WhatsApp the store</a>
      </section>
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
      </ul>
      {targets.length && can(user.role, "orders.update") ? (
        <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <div className="flex flex-wrap gap-2">
            {targets.map((status) => {
              const blocked = !riderAssigned && statusRequiresRider(status);
              return (
                <form key={status} action={setOrderStatus}>
                  <input type="hidden" name="id" value={order.id} />
                  <input type="hidden" name="status" value={status} />
                  <button
                    className={`h-11 rounded-lg px-3 text-sm font-semibold ${blocked ? "cursor-not-allowed bg-neutral-200 text-steel" : "bg-amber text-navy"}`}
                    disabled={blocked}
                    title={blocked ? riderHint : undefined}
                  >
                    {status.replaceAll("_", " ")}
                  </button>
                </form>
              );
            })}
          </div>
          {!riderAssigned && targets.some((status) => statusRequiresRider(status)) ? <p className="text-sm text-steel">{riderHint}</p> : null}
        </div>
      ) : null}
      {can(user.role, "orders.assign") ? (
        <form action={assignOrderRider} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <select name="riderId" className="h-11 min-w-48 rounded-lg border border-line bg-white px-2 text-base" aria-label="Delivery partner">
            {riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}{rider.isTest ? " · TEST" : ""} · {rider.vehicleType}{rider.online ? " · online" : ""}</option>)}
          </select>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Assign delivery partner</button>
        </form>
      ) : null}
      {!riders.length && can(user.role, "orders.assign") ? <p className="text-sm text-steel">No active delivery partners in {city.name}. Add one under Riders.</p> : null}
      {can(user.role, "orders.update") && (user.role === "owner" || user.role === "store_manager" || user.role === "support") && (delivery.otpLockedUntil || delivery.otpAttempts > 0) ? (
        <form action={unlockPodOtpAction} className="flex flex-wrap gap-2 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Unlock delivery OTP</button>
        </form>
      ) : null}
      {can(user.role, "orders.update") && delivery.deliveryStatus && !["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(delivery.deliveryStatus) ? (
        <form action={handoverOrderAction} className="flex flex-wrap gap-2 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <select name="riderId" className="h-11 min-w-48 rounded-lg border border-line bg-white px-2 text-base" aria-label="Handover rider" defaultValue={delivery && "riderId" in delivery ? undefined : undefined}>
            {riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}
          </select>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Hand over to rider</button>
        </form>
      ) : null}
      {can(user.role, "orders.update") ? (
        <form action={saveOrderAddress} className="grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2">
          <input type="hidden" name="id" value={order.id} />
          <input name="address" defaultValue={order.addressLine} required className="h-11 rounded-lg border border-line px-3 text-base sm:col-span-2" aria-label="Address" />
          <input name="area" defaultValue={order.area} placeholder="Area" className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="landmark" defaultValue={order.landmark} placeholder="Landmark" className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="pincode" defaultValue={order.pincode} required className="h-11 rounded-lg border border-line px-3 text-base" aria-label="Pincode" />
          <button className="h-11 rounded-lg bg-navy text-sm font-semibold text-white">Save address</button>
        </form>
      ) : null}
      {can(user.role, "orders.update") ? (
        <form action={saveOrderNote} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <input name="note" defaultValue={order.note} placeholder="Internal note" className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg border border-line px-3 text-sm font-semibold">Save note</button>
        </form>
      ) : null}
      {can(user.role, "orders.cancel") && order.status !== "cancelled" && order.status !== "delivered" ? (
        <form action={setOrderStatus} className="flex flex-wrap gap-2 rounded-2xl border border-bad/40 bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="status" value="cancelled" />
          <input name="note" required placeholder="Cancel reason" className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Cancel order</button>
        </form>
      ) : null}
      {can(user.role, "orders.update") && order.status !== "cancelled" ? (
        <section className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
          <h2 className="font-semibold">Delivery fee waiver</h2>
          {waiver.deliveryFeeWaivedPaise > 0 ? (
            <form action={reverseDeliveryFeeWaiverAction} className="flex flex-wrap gap-2">
              <input type="hidden" name="id" value={order.id} />
              <input name="reason" required placeholder="Reverse reason" className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3 text-base" />
              <button className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Reverse waiver</button>
            </form>
          ) : (
            <form action={waiveDeliveryFeeAction} className="flex flex-wrap gap-2">
              <input type="hidden" name="id" value={order.id} />
              <input name="reason" required placeholder="Waive reason" className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3 text-base" />
              <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Waive delivery fee</button>
            </form>
          )}
          {adjustments.length ? (
            <ul className="text-steel">
              {adjustments.map((row) => (
                <li key={row.id}>{formatWhen(row.createdAt)} · {row.kind} · {formatInr(row.amountPaise)} · {row.reason}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {can(user.role, "orders.refund") && order.status !== "cancelled" ? (
        <form action={refundOrder} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="idempotencyKey" value={refundKey} />
          <input name="amount" placeholder="Refund ₹" className="h-11 rounded-lg border border-line px-3 text-base" />
          <input name="reason" placeholder="Reason" className="h-11 min-w-40 flex-1 rounded-lg border border-line px-3 text-base" />
          <button className="h-11 rounded-lg border border-bad px-3 text-sm text-bad">Record refund</button>
        </form>
      ) : null}
      {refunds.length ? (
        <section className="rounded-2xl border border-line bg-white p-4 text-sm">
          <h2 className="font-semibold">Refund history</h2>
          <ul className="mt-2 space-y-1 text-steel">
            {refunds.map((row) => (
              <li key={row.id}>{formatWhen(row.createdAt)} · {formatInr(row.amountPaise)} · {row.status} · {row.actor} · {row.reason}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold">Timeline</h2>
        <ol className="mt-2 space-y-1 text-sm text-steel">
          {events.map((event, index) => <li key={`${event.at}-${event.status}-${index}`}>{formatWhen(event.at)} · {event.status} · {event.actor} {event.note}</li>)}
        </ol>
      </section>
    </div>
  );
}

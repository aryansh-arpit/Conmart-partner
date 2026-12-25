import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, nowIso } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { paymentFlags } from "@/lib/phase23-read";
import { razorpaySignature, signaturesMatch } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ ok: false }, { status: 503 });
  const raw = await request.text();
  const given = request.headers.get("x-razorpay-signature") || "";
  if (!signaturesMatch(razorpaySignature(raw, secret), given)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const event = JSON.parse(raw) as {
    event?: string;
    payload?: { payment?: { entity?: { order_id?: string; amount?: number; status?: string } } };
  };
  const payment = event.payload?.payment?.entity;
  if (event.event === "payment.captured" && payment?.order_id) {
    const order = getDb().select().from(orders).where(eq(orders.razorpayOrderId, payment.order_id)).get();
    if (!order) return NextResponse.json({ ok: true });
    if (order.status === "cancelled") return NextResponse.json({ ok: true });
    if (!paymentFlags(order.cityId).online) return NextResponse.json({ ok: true });
    if (Number(payment.amount) === order.totalPaise) {
      getDb()
        .update(orders)
        .set({ paymentStatus: "paid", updatedAt: nowIso() })
        .where(eq(orders.id, order.id))
        .run();
    }
  }
  return NextResponse.json({ ok: true });
}

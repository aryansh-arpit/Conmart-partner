import { eq } from "drizzle-orm";
import { getDb, nowIso, one, sql } from "./db";
import { auditLog, notificationTemplates, orders, outbox } from "./db/schema";
import { formatInr } from "./money";
import { getSetting } from "./settings";

export function audit(staffId: number | null, action: string, entity: string, entityId: string, detail: string) {
  getDb()
    .insert(auditLog)
    .values({
      staffId,
      action,
      entity,
      entityId,
      detail: detail.slice(0, 500),
      createdAt: nowIso(),
    })
    .run();
}

function templateBody(key: string, vars: Record<string, string>): string {
  const row = getDb().select().from(notificationTemplates).where(eq(notificationTemplates.key, key)).get();
  const source = row?.body || "";
  return source.replace(/\{\{(\w+)\}\}/g, (_, name: string) => vars[name] ?? "");
}

function logOut(channel: string, destination: string, templateKey: string, body: string, status: string, detail = "") {
  getDb()
    .insert(outbox)
    .values({ channel, destination, templateKey, body, status, detail: detail.slice(0, 500), createdAt: nowIso() })
    .run();
}

export async function notifyOrder(orderId: number) {
  const order = getDb().select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order || order.isTest) return;
  const city = one<{ name: string }>(sql`SELECT name FROM cities WHERE id = ${order.cityId}`);
  const vars = {
    number: order.number,
    total: formatInr(order.totalPaise),
    city: city?.name || "",
    phone: order.guestPhone,
    address: `${order.addressLine} ${order.pincode}`,
    status: order.status.replaceAll("_", " "),
    timing: getSetting("delivery_timing"),
  };
  const customerBody = templateBody(
    order.status === "placed" ? "order_placed_customer" : "order_status_customer",
    vars,
  );
  const adminBody = templateBody("order_placed_admin", vars);
  const whatsapp = getSetting("whatsapp").replace(/\D/g, "");
  if (whatsapp) {
    logOut("whatsapp", whatsapp, "order_status_customer", customerBody, "link", `https://wa.me/${whatsapp}?text=${encodeURIComponent(customerBody)}`);
  }
  const { smsNotificationsOn } = await import("./store-ops-settings");
  const authkey = process.env.MSG91_AUTHKEY;
  const smsTemplate = process.env.MSG91_ORDER_TEMPLATE_ID;
  if (smsNotificationsOn() && authkey && smsTemplate && order.guestPhone) {
    try {
      const response = await fetch("https://control.msg91.com/api/v5/flow", {
        method: "POST",
        headers: { authkey, "content-type": "application/json" },
        body: JSON.stringify({
          template_id: smsTemplate,
          short_url: "0",
          recipients: [{ mobiles: order.guestPhone, var1: order.number, var2: vars.total, var3: vars.status }],
        }),
        signal: AbortSignal.timeout(8000),
      });
      logOut("sms", order.guestPhone, "order_status_customer", customerBody, response.ok ? "sent" : "failed", await response.text());
    } catch (error) {
      logOut("sms", order.guestPhone, "order_status_customer", customerBody, "failed", String(error));
    }
  } else {
    logOut("sms", order.guestPhone, "order_status_customer", customerBody, "skipped", "SMS stays off until DLT.");
  }

  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || getSetting("email");
  const resend = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (order.status === "placed" && resend && from && adminEmail) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${resend}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [adminEmail], subject: `Conmart order ${order.number}`, text: adminBody }),
        signal: AbortSignal.timeout(8000),
      });
      logOut("email", adminEmail, "order_placed_admin", adminBody, response.ok ? "sent" : "failed", await response.text());
    } catch (error) {
      logOut("email", adminEmail, "order_placed_admin", adminBody, "failed", String(error));
    }
  } else if (order.status === "placed") {
    logOut("email", adminEmail, "order_placed_admin", adminBody, "logged");
  }

  await notifyPartner(order.id);
}

async function notifyPartner(orderId: number) {
  const url = process.env.PARTNER_WEBHOOK_URL;
  if (!url) return;
  const order = getDb().select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order) return;
  const city = one<{ name: string }>(sql`SELECT name FROM cities WHERE id = ${order.cityId}`);
  const event =
    order.status === "delivered"
      ? "order.delivered"
      : order.status === "cancelled"
        ? "order.cancelled"
        : order.status === "confirmed"
          ? "order.accepted"
          : order.status === "out_for_delivery"
            ? "order.collected"
            : "order.created";
  const statusCode = { placed: 1, confirmed: 2, out_for_delivery: 4, delivered: 6, cancelled: 7 }[order.status] || 1;
  const payload = {
    event,
    payload: {
      order_id: order.number,
      order_status: statusCode,
      coupon_code: order.couponCode,
      city: city?.name,
      order_amount: order.totalPaise / 100,
      cart: {
        subtotal: order.subtotalPaise / 100,
        discount_amount: order.discountPaise / 100,
        delivery_fee: order.deliveryPaise / 100,
      },
    },
  };
  const target = new URL(url);
  if (process.env.PARTNER_WEBHOOK_SECRET) target.searchParams.set("secret", process.env.PARTNER_WEBHOOK_SECRET);
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    logOut("partner", target.origin, event, JSON.stringify(payload), response.ok ? "sent" : "failed", await response.text());
  } catch (error) {
    logOut("partner", target.origin, event, JSON.stringify(payload), "failed", String(error));
  }
}

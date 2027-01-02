import { createMockBackend } from "../packages/shared/src/mock.ts";
import { createConmartClient } from "../packages/shared/src/client.ts";
import { deliverySlotOptions, sanitizeDeliveryInstructions, toggleDeliveryInstruction } from "../packages/shared/src/delivery.ts";

let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  console.log((cond ? "PASS " : "FAIL ") + name + (extra !== undefined ? " " + JSON.stringify(extra) : ""));
  if (!cond) failures += 1;
}

const m = createMockBackend();
const product = m.catalog({ city: "lucknow", category: "cement-and-binders", limit: 1 }).products[0]!;
const detail = m.product(product.slug, "lucknow")!;
m.addItem({ city: "lucknow", variantId: detail.product.variants[0]!.id, qty: 20, preview: { name: product.name, unitPaise: product.pricePaise, weightGrams: 50000 } });

const closed = m.placeOrder();
check("mock.placeOrder still refuses (orders paused)", closed.ok === false && closed.code === "orders_closed");

const res = m.placeOrderForTesting({
  name: "Test",
  phone: "9800000010",
  address: "Site 12, Gomti Nagar",
  pincode: "226010",
  coupon: "WELCOME10",
  citySlug: "lucknow",
  addressType: "site",
  deliverySlot: "tomorrow_morning",
  deliveryInstructions: ["leave_at_door_gate", "dont_ring_bell", "unload_at_site", "call_on_arrival", "whatsapp_only", "bogus" as never],
  deliveryNote: "x".repeat(300),
  siteContact: { name: "Ramesh mason", phone: "+91 98111 12222" },
  paymentMethod: "cod",
});
check("practice placeOrder ok", res.ok === true, res.ok ? { number: res.number, totalPaise: res.totalPaise } : res);
if (res.ok) {
  const d = res.delivery!;
  check("instructions echoed, bogus dropped, contact conflict resolved", JSON.stringify(d.deliveryInstructions) === JSON.stringify(["leave_at_door_gate", "dont_ring_bell", "unload_at_site", "whatsapp_only"]), d.deliveryInstructions);
  check("note clamped to 250", d.deliveryNote.length === 250);
  check("site contact normalized", d.siteContact?.phone === "9811112222", d.siteContact);
  check("slot/addressType/city stored", d.deliverySlot === "tomorrow_morning" && d.addressType === "site" && d.citySlug === "lucknow");
  const t = m.track(res.orderId, res.token);
  check("track echoes delivery prefs", JSON.stringify(t.delivery) === JSON.stringify(d), t.delivery);
}

// client: live v1 undeployed (404 HTML) -> fallback; ordering paused -> refused, no order created
const client = createConmartClient({
  baseUrl: "https://www.conmart.in",
  fetchImpl: (async () => new Response("<html>404</html>", { status: 404, headers: { "content-type": "text/html" } })) as typeof fetch,
});
const placed = await client.placeOrder({ name: "A", phone: "9800000010", address: "x", pincode: "226010", deliveryInstructions: ["dont_ring_bell"] });
check("client.placeOrder stays paused", placed.ok === false && placed.code === "orders_closed");
const sample = await client.track(10021, "sample10021");
check("client track exposes sample delivery prefs", !!sample.delivery && sample.delivery.deliveryInstructions.includes("call_on_arrival"), sample.delivery);

// live-shaped payload with flat fields
const live = createConmartClient({
  fetchImpl: (async (url: string) => {
    if (String(url).includes("/track")) return new Response(JSON.stringify({ ok: true, data: { id: 5, number: "CM5", status: "placed", deliveryStatus: "ASSIGNED", cityName: "Lucknow", timeline: [], deliveryInstructions: ["hand_to_security"], deliveryNote: "Gate 3" } }), { status: 200 });
    return new Response("nope", { status: 404 });
  }) as unknown as typeof fetch,
});
const lt = await live.track(5, "t");
check("live flat fields normalized into delivery", lt.delivery?.deliveryInstructions[0] === "hand_to_security" && lt.delivery?.deliveryNote === "Gate 3", lt.delivery);

let sel = toggleDeliveryInstruction([], "call_on_arrival");
sel = toggleDeliveryInstruction(sel, "dont_ring_bell");
sel = toggleDeliveryInstruction(sel, "whatsapp_only");
check("chip toggle: whatsapp_only replaces call_on_arrival", JSON.stringify(sel) === JSON.stringify(["dont_ring_bell", "whatsapp_only"]), sel);
check("sanitize non-array", sanitizeDeliveryInstructions(null).length === 0);
const morning = deliverySlotOptions("60 minutes", new Date("2026-12-14T03:00:00Z")); // 08:30 IST
const evening = deliverySlotOptions("60 minutes", new Date("2026-12-14T12:30:00Z")); // 18:00 IST
console.log("slots 08:30 IST", morning.map((s) => s.id + " " + s.detail));
console.log("slots 18:00 IST", evening.map((s) => s.id + " " + s.detail));
check("morning has today slots", morning.some((s) => s.id === "today_morning"));
check("evening hides today slots, keeps tomorrow", !evening.some((s) => s.dayOffset === 0 && s.id !== "express") && evening.some((s) => s.id === "tomorrow_morning"));
console.log(failures ? failures + " FAILURES" : "ALL PASS");
process.exit(failures ? 1 : 0);

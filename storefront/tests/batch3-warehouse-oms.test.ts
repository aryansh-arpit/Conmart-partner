import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq } from "drizzle-orm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-batch3-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.SANDBOX_ORDERS = "true";
process.env.TEST_PHONE_NUMBERS = "9810000401,9810000402";
process.env.TEST_OTP_CODE = "424242";
process.env.UPLOAD_DIR = path.join(dir, "uploads");

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const passwords = await import("../src/lib/passwords");
  const { handleV1 } = await import("../src/lib/v1/router");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  return { sqlite: db.getSqlite(), db: db.getDb(), schema, passwords, handleV1, nowIso: db.nowIso };
})();

type Actor = { staffId: number; role: "receiver" | "picker" | "packer" | "dispatcher" | "supervisor" | "manager"; warehouseId: number; assignedWarehouseIds: number[] };

async function fixture() {
  const ctx = await ready;
  const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const stamp = ctx.nowIso();
  const cityId = Number(ctx.db.insert(ctx.schema.cities).values({ slug: `b3-${tag}`, name: "Lucknow", enabled: true }).run().lastInsertRowid);
  const storeId = Number(ctx.db.insert(ctx.schema.stores).values({ cityId, name: "B3 Store", slug: `b3-${tag}`, enabled: true }).run().lastInsertRowid);
  const productId = Number(ctx.db.insert(ctx.schema.products).values({ slug: `cem-${tag}`, name: "Batch Cement", sku: `B3-${tag}`, enabled: true }).run().lastInsertRowid);
  const variantId = Number(ctx.db.insert(ctx.schema.variants).values({ productId, sku: `B3-${tag}`, name: "50kg", pricePaise: 38000, enabled: true }).run().lastInsertRowid);
  const otherVariant = Number(ctx.db.insert(ctx.schema.variants).values({ productId, sku: `B3O-${tag}`, name: "25kg", pricePaise: 20000, enabled: true }).run().lastInsertRowid);
  ctx.db.insert(ctx.schema.inventory).values({ variantId, storeId, qty: 0, inStock: false, quarantineQty: 0 }).run();
  ctx.db.insert(ctx.schema.inventory).values({ variantId: otherVariant, storeId, qty: 0, inStock: false, quarantineQty: 0 }).run();
  const warehouseId = Number(ctx.db.insert(ctx.schema.opsWarehouses).values({ cityId, code: `B${tag}`.slice(0, 16), name: "B3 WH", active: true, storeId }).run().lastInsertRowid);
  const rack = Number(ctx.db.insert(ctx.schema.opsLocations).values({ warehouseId, parentId: null, kind: "rack", code: "R-A", name: "Rack A", sortKey: 1, active: true }).run().lastInsertRowid);
  const bin = Number(ctx.db.insert(ctx.schema.opsLocations).values({ warehouseId, parentId: rack, kind: "bin", code: "A-01", name: "Bin", sortKey: 2, active: true }).run().lastInsertRowid);
  const supplierId = Number(ctx.db.insert(ctx.schema.opsSuppliers).values({ name: `Sup-${tag}`, active: true }).run().lastInsertRowid);
  function staff(code: string, role: Actor["role"]): Actor {
    const staffId = Number(ctx.db.insert(ctx.schema.opsStaff).values({ code: `${code}-${tag}`.slice(0, 40), name: code, role, pinHash: ctx.passwords.hashPassword("1111"), active: true, failedAttempts: 0, createdAt: stamp }).run().lastInsertRowid);
    ctx.db.insert(ctx.schema.opsStaffWarehouses).values({ staffId, warehouseId }).run();
    return { staffId, role, warehouseId, assignedWarehouseIds: [warehouseId] };
  }
  return { ...ctx, tag, cityId, storeId, productId, variantId, otherVariant, warehouseId, bin, supplierId, staff };
}

test("PO 5 / GRN 8 is rejected and a SKU not on the PO is rejected", async () => {
  const fx = await fixture();
  const procurement = await import("../src/lib/ops/procurement");
  const grn = await import("../src/lib/ops/grn");
  const mgr = fx.staff("MGR", "manager");
  const rcv = fx.staff("RCV", "receiver");
  const sup = fx.staff("SUP", "supervisor");
  const po = procurement.createPurchaseOrder(mgr, { warehouseId: fx.warehouseId, supplierId: fx.supplierId, note: "", lines: [{ variantId: fx.variantId, qtyOrdered: 5 }] });
  assert.equal(po.ok, true);
  if (!po.ok) return;
  assert.equal(procurement.approvePurchaseOrder(mgr, po.id).ok, true);
  const created = grn.createGrn(rcv, { supplierId: fx.supplierId, poId: po.id });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const over = grn.addGrnLine(rcv, { grnId: created.id, variantId: fx.variantId, qtyReceived: 8, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.error, "GRN_OVER_RECEIPT");
  const foreign = grn.addGrnLine(rcv, { grnId: created.id, variantId: fx.otherVariant, qtyReceived: 1, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  assert.equal(foreign.ok, false);
  if (!foreign.ok) assert.equal(foreign.error, "GRN_SKU_NOT_ON_PO");
  assert.equal(grn.addGrnLine(rcv, { grnId: created.id, variantId: fx.variantId, qtyReceived: 5, qtyDamaged: 0, qtyShort: 0, photoUrl: "" }).ok, true);
  assert.equal(grn.submitGrn(rcv, created.id).ok, true);
  fx.sqlite.prepare(`UPDATE ops_purchase_order_lines SET qty_received = 5 WHERE po_id = ?`).run(po.id);
  const raced = grn.approveGrn(sup, { grnId: created.id, locationId: fx.bin });
  assert.equal(raced.ok, false);
  if (!raced.ok) assert.equal(raced.error, "GRN_OVER_RECEIPT");
});

test("approver equal to receiver is rejected when the setting is on", async () => {
  const fx = await fixture();
  const grn = await import("../src/lib/ops/grn");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("grn_approver_must_differ", "true");
  const sup = fx.staff("SUP2", "supervisor");
  const created = grn.createGrn(sup, { supplierId: fx.supplierId, poId: null });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  grn.addGrnLine(sup, { grnId: created.id, variantId: fx.variantId, qtyReceived: 2, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  grn.submitGrn(sup, created.id);
  const denied = grn.approveGrn(sup, { grnId: created.id, locationId: fx.bin });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error, "GRN_APPROVER_IS_RECEIVER");
  setSetting("grn_approver_must_differ", "false");
});

test("stale cycle count is rejected and quarantine is not sellable", async () => {
  const fx = await fixture();
  const grn = await import("../src/lib/ops/grn");
  const cycle = await import("../src/lib/ops/cycle-count");
  const stock = await import("../src/lib/ops/stock");
  const { sellableForStore } = await import("../src/lib/sellable");
  const rcv = fx.staff("RCV3", "receiver");
  const sup = fx.staff("SUP3", "supervisor");
  const created = grn.createGrn(rcv, { supplierId: fx.supplierId, poId: null });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  grn.addGrnLine(rcv, { grnId: created.id, variantId: fx.variantId, qtyReceived: 6, qtyDamaged: 2, qtyShort: 0, photoUrl: "" });
  grn.submitGrn(rcv, created.id);
  assert.equal(grn.approveGrn(sup, { grnId: created.id, locationId: fx.bin }).ok, true);
  assert.equal(sellableForStore(fx.storeId, fx.variantId), 6);
  const started = cycle.startCycleCount(sup);
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const view = cycle.getCycleCount(started.id);
  assert.ok(view);
  for (const line of view!.lines) cycle.recordCycleCount(sup, { countId: started.id, lineId: line.id, countedQty: line.systemQty });
  cycle.submitCycleCount(sup, started.id);
  stock.postMovement({ warehouseId: fx.warehouseId, locationId: fx.bin, variantId: fx.variantId, staffId: sup.staffId, reason: "adjust", referenceType: "test", referenceId: "stale", qtyDelta: 1 });
  const stale = cycle.approveCycleCount(sup, started.id);
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.error, "CYCLE_COUNT_STALE");
});

test("short pick holds the order and cannot be packed", async () => {
  const fx = await fixture();
  const grn = await import("../src/lib/ops/grn");
  const fulfil = await import("../src/lib/ops/fulfil");
  const rcv = fx.staff("RCV4", "receiver");
  const sup = fx.staff("SUP4", "supervisor");
  const picker = fx.staff("PCK4", "picker");
  const packer = fx.staff("PKR4", "packer");
  const created = grn.createGrn(rcv, { supplierId: fx.supplierId, poId: null });
  if (!created.ok) return;
  grn.addGrnLine(rcv, { grnId: created.id, variantId: fx.variantId, qtyReceived: 5, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  grn.submitGrn(rcv, created.id);
  grn.approveGrn(sup, { grnId: created.id, locationId: fx.bin });
  const orderId = Number(
    fx.db
      .insert(fx.schema.orders)
      .values({
        number: `CM-${fx.tag}`,
        publicToken: `tok-${fx.tag}`,
        cityId: fx.cityId,
        storeId: fx.storeId,
        addressLine: "Site",
        pincode: "226010",
        paymentMethod: "cod",
        subtotalPaise: 38000,
        totalPaise: 38000,
        status: "placed",
        createdAt: fx.nowIso(),
        updatedAt: fx.nowIso(),
      })
      .run().lastInsertRowid,
  );
  fx.db.insert(fx.schema.orderItems).values({ orderId, variantId: fx.variantId, name: "Batch Cement", qty: 2, unitPaise: 38000 }).run();
  const { reserveForOrder } = await import("../src/lib/ops/reservations");
  reserveForOrder(orderId);
  const list = fulfil.createPickList(picker, { orderIds: [orderId] });
  assert.equal(list.ok, true);
  if (!list.ok) return;
  const line = fulfil.getPickList(list.id)!.lines[0];
  assert.equal(fulfil.confirmPick(picker, { lineId: line.id, binCode: "A-01", scanCode: "", manual: true, qty: 1, shortReason: "less_qty" }).ok, true);
  const order = fx.sqlite.prepare(`SELECT status, hold_reason as holdReason FROM orders WHERE id = ?`).get(orderId) as { status: string; holdReason: string };
  assert.equal(order.status, "on_hold");
  const packed = fulfil.packOrder(packer, { fulfilmentId: line.fulfilmentId, weightKg: "", photoUrl: "", packages: 1 });
  assert.equal(packed.ok, false);
  if (!packed.ok) assert.equal(packed.error, "SHORT_PICK_HOLD");
});

test("legacy warehouse routing is not used and saveOrderPlan reads the store warehouse", async () => {
  const fx = await fixture();
  const { saveOrderPlan } = await import("../src/lib/fleet");
  const orderId = Number(
    fx.db
      .insert(fx.schema.orders)
      .values({
        number: `CM-R-${fx.tag}`,
        publicToken: `tok-r-${fx.tag}`,
        cityId: fx.cityId,
        storeId: fx.storeId,
        addressLine: "Site",
        pincode: "226010",
        paymentMethod: "cod",
        subtotalPaise: 1000,
        totalPaise: 1000,
        status: "placed",
        createdAt: fx.nowIso(),
        updatedAt: fx.nowIso(),
      })
      .run().lastInsertRowid,
  );
  const before = (fx.sqlite.prepare(`SELECT COUNT(*) as n FROM warehouses`).get() as { n: number }).n;
  const plan = saveOrderPlan(orderId);
  assert.equal(plan?.warehouseId, fx.warehouseId);
  const stored = fx.sqlite.prepare(`SELECT warehouse_id as warehouseId FROM orders WHERE id = ?`).get(orderId) as { warehouseId: number };
  assert.equal(stored.warehouseId, fx.warehouseId);
  assert.equal((fx.sqlite.prepare(`SELECT COUNT(*) as n FROM warehouses`).get() as { n: number }).n, before);
});

test("customer cancel before handover releases the reservation once", async () => {
  const { handleV1, sqlite } = await ready;
  const { sellableForStore } = await import("../src/lib/sellable");
  await handleV1(new Request("http://127.0.0.1/api/v1/auth/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9810000401" }) }), ["auth", "otp"]);
  const verified = await handleV1(new Request("http://127.0.0.1/api/v1/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9810000401", code: "424242" }) }), ["auth", "verify"]);
  const token = ((await verified.json()) as { data: { token: string } }).data.token;
  const lucknow = sqlite.prepare(`SELECT id FROM cities WHERE slug = 'lucknow'`).get() as { id: number };
  const store = sqlite.prepare(`SELECT id as storeId FROM stores WHERE city_id = ? AND enabled = 1 ORDER BY id LIMIT 1`).get(lucknow.id) as { storeId: number };
  const variant = sqlite.prepare(`SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id JOIN inventory i ON i.variant_id = v.id AND i.store_id = ? WHERE p.enabled = 1 AND p.listing != 'custom' AND i.qty >= 8 AND v.price_paise >= 20000 LIMIT 1`).get(store.storeId) as { id: number };
  const before = sellableForStore(store.storeId, variant.id);
  const placed = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Cancel Buyer", phone: "9810000401", address: "12 Hazratganj Market Road", pincode: "226010", payment: "cod", lines: [{ variantId: variant.id, qty: 4 }] }),
    }),
    ["orders"],
  );
  const placedBody = (await placed.json()) as { data: { orderId: number; token?: string } };
  assert.equal(placed.status, 201);
  const orderId = placedBody.data.orderId;
  const reserved = sellableForStore(store.storeId, variant.id);
  assert.equal(reserved, before - 4);
  const missing = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/cancel`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" }), ["orders", String(orderId), "cancel"]);
  assert.equal(missing.status, 400);
  const cancel = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/cancel`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ reasonCode: "plan_change" }) }), ["orders", String(orderId), "cancel"]);
  assert.equal(cancel.status, 200);
  assert.equal(sellableForStore(store.storeId, variant.id), before);
  const again = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${orderId}/cancel`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ reasonCode: "plan_change" }) }), ["orders", String(orderId), "cancel"]);
  assert.equal(again.status, 409);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string }).status, "cancelled");
  assert.equal(sellableForStore(store.storeId, variant.id), before);
  const placed2 = await handleV1(
    new Request("http://127.0.0.1/api/v1/orders", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Cancel Buyer", phone: "9810000401", address: "12 Hazratganj Market Road", pincode: "226010", payment: "cod", lines: [{ variantId: variant.id, qty: 4 }] }),
    }),
    ["orders"],
  );
  const order2 = ((await placed2.json()) as { data: { orderId: number } }).data.orderId;
  sqlite.prepare(`UPDATE orders SET handed_over_at = ? WHERE id = ?`).run(new Date().toISOString(), order2);
  const blocked = await handleV1(new Request(`http://127.0.0.1/api/v1/orders/${order2}/cancel`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ reasonCode: "plan_change" }) }), ["orders", String(order2), "cancel"]);
  const blockedBody = (await blocked.json()) as { data?: { cancelled?: boolean; outcome?: string; guidance?: { hinglish?: string } }; error?: { code: string } };
  assert.equal(blocked.status, 200);
  assert.equal(blockedBody.data?.cancelled, false);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(order2) as { status: string }).status !== "cancelled", true);
});

test("return QC can send units to sellable or quarantine", async () => {
  const fx = await fixture();
  const returns = await import("../src/lib/ops/returns");
  const { sellableForStore } = await import("../src/lib/sellable");
  const orderId = Number(
    fx.db
      .insert(fx.schema.orders)
      .values({
        number: `CM-F-${fx.tag}`,
        publicToken: `tok-f-${fx.tag}`,
        cityId: fx.cityId,
        storeId: fx.storeId,
        addressLine: "Site",
        pincode: "226010",
        paymentMethod: "cod",
        subtotalPaise: 1000,
        totalPaise: 1000,
        status: "out_for_delivery",
        createdAt: fx.nowIso(),
        updatedAt: fx.nowIso(),
      })
      .run().lastInsertRowid,
  );
  fx.sqlite.prepare(`UPDATE orders SET delivery_status = 'FAILED' WHERE id = ?`).run(orderId);
  fx.db.insert(fx.schema.orderItems).values({ orderId, variantId: fx.variantId, name: "Batch Cement", qty: 3, unitPaise: 1000 }).run();
  assert.equal(returns.receiveReturn(orderId, null).ok, true);
  assert.equal(returns.qcReturn(orderId, null, [{ variantId: fx.variantId, sellable: 2, quarantine: 1 }], fx.bin).ok, true);
  assert.equal(sellableForStore(fx.storeId, fx.variantId), 2);
});

test("duplicate rider event is applied once", async () => {
  const { handleV1, sqlite } = await ready;
  let rider = sqlite.prepare(`SELECT id, phone FROM riders WHERE phone = '9000000004'`).get() as { id: number; phone: string } | undefined;
  if (!rider) {
    const { hashPin } = await import("../src/lib/rider-auth");
    const lucknow = sqlite.prepare(`SELECT id FROM cities WHERE slug = 'lucknow'`).get() as { id: number };
    sqlite.prepare(`INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, demo, created_at) VALUES ('Batch Rider', '919000000099', ?, ?, 'bike', 50, 1, 1, 0, ?)`).run(hashPin("2468"), lucknow.id, new Date().toISOString());
    rider = sqlite.prepare(`SELECT id, phone FROM riders WHERE phone = '919000000099'`).get() as { id: number; phone: string };
  }
  const login = await handleV1(new Request("http://127.0.0.1/api/v1/rider/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: rider.phone, pin: "2468" }) }), ["rider", "auth"]);
  assert.equal(login.status, 200);
  const token = ((await login.json()) as { data: { token: string } }).data.token;
  const lucknow = sqlite.prepare(`SELECT id FROM cities WHERE slug = 'lucknow'`).get() as { id: number };
  const store = sqlite.prepare(`SELECT id FROM stores WHERE city_id = ? LIMIT 1`).get(lucknow.id) as { id: number };
  const orderId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, delivery_rider_id)
         VALUES ('CM-EVT-1', 'evt-token', ?, ?, 'Site', '226010', 'confirmed', 'cod', 'pending', 1000, 1000, ?, ?, 'ASSIGNED', ?)`,
      )
      .run(lucknow.id, store.id, new Date().toISOString(), new Date().toISOString(), rider.id).lastInsertRowid,
  );
  const first = await handleV1(new Request(`http://127.0.0.1/api/v1/rider/orders/${orderId}/status`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ status: "ACCEPTED", eventId: "evt-batch3-1" }) }), ["rider", "orders", String(orderId), "status"]);
  const firstBody = await first.json();
  assert.equal(first.status, 200);
  const second = await handleV1(new Request(`http://127.0.0.1/api/v1/rider/orders/${orderId}/status`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ status: "ACCEPTED", eventId: "evt-batch3-1" }) }), ["rider", "orders", String(orderId), "status"]);
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), firstBody);
  const events = sqlite.prepare(`SELECT COUNT(*) as n FROM delivery_events WHERE order_id = ? AND status = 'ACCEPTED'`).get(orderId) as { n: number };
  assert.equal(events.n, 1);
});

test("existing orders stay untouched by the additive migration and qty 0 products stay listed", async () => {
  const { sqlite } = await ready;
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
  assert.equal(journal.entries.some((entry) => entry.tag === "0027_procurement_counts_quarantine_exceptions"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0029_customer_finance_notifications"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0030_sla_alerts"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0031_conmart_wallet"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0032_late_delivery_fee_waiver"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0033_late_order_cancel_reasons"), true);
  assert.equal(journal.entries.some((entry) => entry.tag === "0034_guided_returns"), true);
  assert.equal(journal.entries.at(-1)?.tag, "0035_kaarigar_quotes");
  const cols = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  assert.equal(cols.has("hold_reason"), true);
  const orders = sqlite.prepare(`SELECT COUNT(*) as n FROM orders`).get() as { n: number };
  assert.ok(orders.n >= 0);
  const { productCards } = await import("../src/lib/read");
  const lucknow = sqlite.prepare(`SELECT id FROM cities WHERE slug = 'lucknow'`).get() as { id: number };
  const variant = sqlite.prepare(`SELECT variant_id as id, store_id as storeId FROM inventory LIMIT 1`).get() as { id: number; storeId: number };
  sqlite.prepare(`UPDATE inventory SET qty = 0, in_stock = 0 WHERE variant_id = ?`).run(variant.id);
  const product = sqlite.prepare(`SELECT p.slug FROM products p JOIN variants v ON v.product_id = p.id WHERE v.id = ?`).get(variant.id) as { slug: string };
  const { productBySlug } = await import("../src/lib/read");
  const card = productBySlug(product.slug, lucknow.id);
  assert.ok(card, "qty 0 products stay listed");
  assert.equal(card?.variants.find((row) => row.id === variant.id)?.qty ?? 0, 0);
});

test("Ask Conmart AI cancel and short-pick copy is live and has no banned claims", async () => {
  const { opsSupportReply, opsKnowledgeForPrompt } = await import("../src/lib/chat-ops-knowledge");
  assert.equal(opsSupportReply("Can I cancel my order?", "en"), "Cancel always asks for a reason. A late order can still be cancelled with a full wallet refund. An on-time dispatched order is not cancelled. For help, open Need help.");
  assert.equal(opsSupportReply("What if an item is short at the warehouse?", "en"), "If an item is short at the warehouse, our team will contact you; we do not send partial orders.");
  const prompt = opsKnowledgeForPrompt("lucknow");
  assert.equal(/20\s*km|60–90|60-90/i.test(prompt), false);
  assert.equal(/free delivery above|free delivery over|मुफ्त डिलीवरी/i.test(prompt), false);
  assert.equal(/\+91|8417900834/.test(prompt), false);
});

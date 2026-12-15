import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-ops2-"));
process.env.DATABASE_URL = `file:${path.join(dir, "ops2.db")}`;
process.env.SECRET_KEY = "ops-test-secret";
process.env.ENV = "development";
process.env.OTP_DEV_MODE = "true";

const ready = (async () => {
  const dbMod = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const passwords = await import("../src/lib/passwords");
  const roles = await import("../src/lib/ops/roles");
  const grn = await import("../src/lib/ops/grn");
  const stock = await import("../src/lib/ops/stock");
  const res = await import("../src/lib/ops/reservations");
  const fulfil = await import("../src/lib/ops/fulfil");
  const transfers = await import("../src/lib/ops/transfers");
  const admin = await import("../src/lib/ops/admin");
  const checkout = await import("../src/lib/checkout");
  const catalog = await import("../src/lib/ops/catalog");
  dbMod.getDb();
  return { dbMod, schema, passwords, roles, grn, stock, res, fulfil, transfers, admin, checkout, catalog };
})();

type Role = "receiver" | "picker" | "packer" | "dispatcher" | "supervisor" | "manager";
type Actor = { staffId: number; role: Role; warehouseId: number; assignedWarehouseIds: number[] };

let seq = 0;

async function fixture() {
  const ctx = await ready;
  const { dbMod, schema, passwords } = ctx;
  const db = dbMod.getDb();
  const sqlite = dbMod.getSqlite();
  seq += 1;
  const tag = `${Date.now()}-${seq}`;
  const stamp = new Date().toISOString();
  const cityId = Number(db.insert(schema.cities).values({ slug: `lko-${tag}`, name: "Lucknow", enabled: true }).run().lastInsertRowid);
  const city2 = Number(db.insert(schema.cities).values({ slug: `knp-${tag}`, name: "Kanpur", enabled: true }).run().lastInsertRowid);
  const storeId = Number(db.insert(schema.stores).values({ cityId, name: "LKO Dark", slug: `lko-dark-${tag}`, enabled: true }).run().lastInsertRowid);
  const productId = Number(db.insert(schema.products).values({ slug: `cem-${tag}`, name: "Test Cement", sku: `CEM-${tag}`, unit: "bag", enabled: true }).run().lastInsertRowid);
  const variantId = Number(db.insert(schema.variants).values({ productId, sku: `CEM-${tag}`, name: "50kg", pricePaise: 38000, enabled: true }).run().lastInsertRowid);
  const product2 = Number(db.insert(schema.products).values({ slug: `tmt-${tag}`, name: "Test TMT", sku: `TMT-${tag}`, unit: "pc", enabled: true }).run().lastInsertRowid);
  const variantB = Number(db.insert(schema.variants).values({ productId: product2, sku: `TMT-${tag}`, name: "12mm", pricePaise: 60000, enabled: true }).run().lastInsertRowid);
  const variantC = Number(db.insert(schema.variants).values({ productId: product2, sku: `TMT8-${tag}`, name: "8mm", pricePaise: 30000, enabled: true }).run().lastInsertRowid);
  for (const v of [variantId, variantB, variantC]) db.insert(schema.inventory).values({ variantId: v, storeId, qty: 50, inStock: true }).run();
  const warehouseId = Number(db.insert(schema.opsWarehouses).values({ cityId, code: `L${seq}-${Date.now() % 100000}`, name: "Lucknow WH", active: true }).run().lastInsertRowid);
  const knpWarehouse = Number(db.insert(schema.opsWarehouses).values({ cityId: city2, code: `K${seq}-${Date.now() % 100000}`, name: "Kanpur WH", active: true }).run().lastInsertRowid);
  const loc = (wh: number, parentId: number | null, kind: string, code: string, sortKey: number) =>
    Number(db.insert(schema.opsLocations).values({ warehouseId: wh, parentId, kind, code, name: code, sortKey, active: true }).run().lastInsertRowid);
  const rack = loc(warehouseId, null, "rack", "R-A", 10);
  const binA1 = loc(warehouseId, rack, "bin", "A-01", 11);
  const binA2 = loc(warehouseId, rack, "bin", "A-02", 12);
  const binB1 = loc(warehouseId, rack, "bin", "B-01", 20);
  const krack = loc(knpWarehouse, null, "rack", "K-R", 10);
  const kbin = loc(knpWarehouse, krack, "bin", "K-01", 11);
  const supplierId = Number(db.insert(schema.opsSuppliers).values({ name: "Supplier", cityId, active: true }).run().lastInsertRowid);
  function staff(code: string, role: Role, warehouseIds: number[]): Actor {
    const staffId = Number(
      db.insert(schema.opsStaff).values({ code: `${code}-${tag}`.slice(0, 40), name: code, role, pinHash: passwords.hashPassword("1111"), active: true, failedAttempts: 0, createdAt: stamp }).run().lastInsertRowid,
    );
    for (const wh of warehouseIds) db.insert(schema.opsStaffWarehouses).values({ staffId, warehouseId: wh }).run();
    return { staffId, role, warehouseId: warehouseIds[0], assignedWarehouseIds: warehouseIds };
  }
  const mgr = staff("MGR", "manager", [warehouseId, knpWarehouse]);
  const sup = staff("SUP", "supervisor", [warehouseId]);
  const rcv = staff("RCV", "receiver", [warehouseId]);
  const picker = staff("PCK", "picker", [warehouseId]);
  const packer = staff("PKR", "packer", [warehouseId]);
  const dispatcher = staff("DSP", "dispatcher", [warehouseId]);
  const kRcv = staff("KRCV", "receiver", [knpWarehouse]);

  function receive(variant: number, qty: number, locationId: number) {
    const created = ctx.grn.createGrn(rcv, { supplierId, poId: null });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("grn");
    assert.equal(ctx.grn.addGrnLine(rcv, { grnId: created.id, variantId: variant, qtyReceived: qty, qtyDamaged: 0, qtyShort: 0, photoUrl: "" }).ok, true);
    assert.equal(ctx.grn.submitGrn(rcv, created.id).ok, true);
    const approved = ctx.grn.approveGrn(sup, { grnId: created.id, locationId });
    assert.equal(approved.ok, true);
  }

  let orderSeq = 0;
  /** Mirrors the placeOrder transaction: takeStock, order + items, then the ops hook. */
  function placeOrder(lines: { variantId: number; qty: number }[], payment = "cod", paymentStatus = "pending"): number {
    orderSeq += 1;
    let orderId = 0;
    db.transaction((txn) => {
      ctx.checkout.takeStock(storeId, lines);
      const now = new Date().toISOString();
      orderId = Number(
        txn.insert(schema.orders)
          .values({
            number: `T${tag}-${orderSeq}`,
            publicToken: "tok",
            cityId,
            storeId,
            guestName: "Ramesh",
            guestPhone: "9876543210",
            addressLine: "Plot 12, Gomti Nagar",
            pincode: "226010",
            status: "placed",
            paymentMethod: payment,
            paymentStatus,
            subtotalPaise: 1000,
            totalPaise: 1000,
            createdAt: now,
            updatedAt: now,
          })
          .run().lastInsertRowid,
      );
      for (const line of lines) {
        txn.insert(schema.orderItems).values({ orderId, variantId: line.variantId, name: `item ${line.variantId}`, qty: line.qty, unitPaise: 100 }).run();
      }
      txn.insert(schema.orderEvents).values({ orderId, status: "placed", note: payment, actor: "Ramesh", createdAt: now }).run();
      ctx.res.opsAfterOrderPlaced(orderId);
    });
    return orderId;
  }

  function inv(variant: number): number {
    return db.select().from(schema.inventory).where(and(eq(schema.inventory.variantId, variant), eq(schema.inventory.storeId, storeId))).get()?.qty ?? -1;
  }

  function link(stockSync: boolean) {
    const result = ctx.admin.updateWarehouseFulfilment(mgr, { warehouseId, storeId, stockSync });
    assert.equal(result.ok, true);
  }

  return {
    ...ctx, db, sqlite, tag, cityId, city2, storeId, productId, variantId, variantB, variantC, warehouseId, knpWarehouse,
    binA1, binA2, binB1, kbin, supplierId, mgr, sup, rcv, picker, packer, dispatcher, kRcv, staff, receive, placeOrder, inv, link,
  };
}

test("0006 migration is additive, journaled after 0005, and applies on a phase 1 database with data", async () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
  const p1 = journal.entries.find((entry) => entry.tag === "0005_ops_warehouse");
  const p2 = journal.entries.find((entry) => entry.tag === "0006_ops_phase2");
  assert.ok(p1 && p2);
  if (!p1 || !p2) return;
  assert.ok(p2.when > p1.when);
  assert.equal(p2.idx, p1.idx + 1);
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0006_ops_phase2.sql"), "utf8");
  assert.equal(/\b(DROP|RENAME|DELETE\s+FROM|UPDATE\s+`?\w+`?\s+SET)\b/i.test(sql.replace(/--.*$/gm, "")), false);

  // Build a phase 1 database (journal without 0006), add data, then run the full migration set.
  const p1Dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-p1-"));
  fs.mkdirSync(path.join(p1Dir, "meta"));
  for (const file of fs.readdirSync(path.join(process.cwd(), "drizzle"))) {
    if (file.endsWith(".sql") && file !== "0006_ops_phase2.sql") fs.copyFileSync(path.join(process.cwd(), "drizzle", file), path.join(p1Dir, file));
  }
  fs.writeFileSync(
    path.join(p1Dir, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.when <= p1.when) }),
  );
  const raw = new Database(path.join(p1Dir, "live.db"));
  raw.pragma("foreign_keys = ON");
  const live = drizzle(raw);
  migrate(live, { migrationsFolder: p1Dir });
  raw.prepare(`INSERT INTO cities (slug, name, enabled) VALUES ('lucknow', 'Lucknow', 1)`).run();
  raw.prepare(`INSERT INTO ops_warehouses (city_id, code, name) VALUES (1, 'LKO-WH1', 'Lucknow Warehouse')`).run();
  raw.prepare(`INSERT INTO ops_transfers (number, from_warehouse_id, to_warehouse_id, status, created_at) VALUES ('TR-1', 1, 1, 'draft', 'x')`).run();
  migrate(live, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const wh = raw.prepare(`SELECT code, store_id as storeId, stock_sync as stockSync FROM ops_warehouses`).get() as { code: string; storeId: number | null; stockSync: number };
  assert.deepEqual(wh, { code: "LKO-WH1", storeId: null, stockSync: 0 });
  const tr = raw.prepare(`SELECT number, note, created_by as createdBy FROM ops_transfers`).get() as { number: string; note: string; createdBy: number | null };
  assert.deepEqual(tr, { number: "TR-1", note: "", createdBy: null });
  for (const table of ["ops_reservations", "ops_pick_lists", "ops_pick_lines", "ops_fulfilments", "ops_dispatches"]) {
    assert.ok(raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table), table);
  }
  raw.close();
});

test("role matrix covers the new floor screens and keeps old answers", async () => {
  const { roles } = await ready;
  assert.equal(roles.opsCan("picker", "pick"), true);
  assert.equal(roles.opsCan("picker", "picklist"), true);
  assert.equal(roles.opsCan("picker", "pack"), false);
  assert.equal(roles.opsCan("picker", "dispatch"), false);
  assert.equal(roles.opsCan("packer", "pack"), true);
  assert.equal(roles.opsCan("packer", "pick"), false);
  assert.equal(roles.opsCan("dispatcher", "dispatch"), true);
  assert.equal(roles.opsCan("dispatcher", "transfer"), true);
  assert.equal(roles.opsCan("dispatcher", "pack"), false);
  assert.equal(roles.opsCan("receiver", "transfer.receive"), true);
  assert.equal(roles.opsCan("receiver", "transfer"), false);
  assert.equal(roles.opsCan("receiver", "pick"), false);
  for (const perm of ["picklist", "pick", "pack", "dispatch", "transfer", "transfer.receive"] as const) {
    assert.equal(roles.opsCan("supervisor", perm), true);
    assert.equal(roles.opsCan("manager", perm), true);
  }
  assert.equal(roles.opsCan("supervisor", "admin"), false);
  assert.equal(roles.opsCan("picker", "receive"), false);
  assert.equal(roles.opsCan("dispatcher", "lookup"), true);
});

test("storefront sync is off by default, tracked-only, idempotent, and manager-only", async () => {
  const fx = await fixture();
  fx.receive(fx.variantId, 10, fx.binA1);
  assert.equal(fx.inv(fx.variantId), 50, "no link: storefront untouched");
  fx.link(false);
  fx.receive(fx.variantId, 2, fx.binA1);
  assert.equal(fx.inv(fx.variantId), 50, "linked but sync off: storefront untouched");
  const denied = fx.admin.updateWarehouseFulfilment(fx.sup, { warehouseId: fx.warehouseId, storeId: fx.storeId, stockSync: true });
  assert.equal(denied.ok, false);
  fx.link(true);
  assert.equal(fx.inv(fx.variantId), 12, "sync on: inventory = ops available");
  assert.equal(fx.inv(fx.variantB), 50, "untracked variant keeps its manual qty");
  const again = fx.res.syncWarehouseStock(fx.warehouseId);
  assert.equal(again.updated, 0);
  assert.equal(again.checked, 1);
  fx.receive(fx.variantId, 3, fx.binA2);
  assert.equal(fx.inv(fx.variantId), 15, "GRN approval feeds storefront through the ledger");
  // Wrong-city store is refused
  const knpStore = Number(fx.db.insert(fx.schema.stores).values({ cityId: fx.city2, name: "KNP", slug: `knp-${fx.tag}`, enabled: true }).run().lastInsertRowid);
  const wrongCity = fx.admin.updateWarehouseFulfilment(fx.mgr, { warehouseId: fx.warehouseId, storeId: knpStore, stockSync: true });
  assert.equal(wrongCity.ok, false);
  if (!wrongCity.ok) assert.equal(wrongCity.error, "city");
});

test("order reservation: available = on hand - reserved, no oversell when sync is on, release on cancel", async () => {
  const fx = await fixture();
  fx.receive(fx.variantId, 10, fx.binA1);
  fx.link(true);
  assert.equal(fx.inv(fx.variantId), 10);
  const first = fx.placeOrder([{ variantId: fx.variantId, qty: 6 }]);
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 6);
  assert.equal(fx.res.availableInWarehouse(fx.warehouseId, fx.variantId), 4);
  assert.equal(fx.inv(fx.variantId), 4);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.binA1), 10, "reservation does not move on hand");
  assert.throws(() => fx.placeOrder([{ variantId: fx.variantId, qty: 5 }]), /Stock changed/);
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 6, "failed order left no reservation");
  // Even if storefront inventory drifted high, the ops check still blocks oversell
  fx.sqlite.prepare(`UPDATE inventory SET qty = 99 WHERE variant_id = ? AND store_id = ?`).run(fx.variantId, fx.storeId);
  assert.throws(() => fx.placeOrder([{ variantId: fx.variantId, qty: 5 }]), /Stock changed/);
  fx.res.syncWarehouseStock(fx.warehouseId);
  assert.equal(fx.inv(fx.variantId), 4);
  // reservation is idempotent
  assert.equal(fx.res.reserveForOrder(first)?.created, 0);
  // untracked variant is reserved but not enforced
  fx.placeOrder([{ variantId: fx.variantB, qty: 2 }]);
  assert.equal(fx.inv(fx.variantB), 48);
  // cancel releases and resyncs
  fx.sqlite.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?`).run(first);
  fx.res.opsAfterOrderCancelled(first, "owner@test");
  fx.res.opsAfterOrderCancelled(first, "owner@test");
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 0);
  assert.equal(fx.inv(fx.variantId), 10);
  const kinds = fx.db.select().from(fx.schema.opsReservations).where(eq(fx.schema.opsReservations.orderId, first)).all().map((row) => `${row.kind}:${row.qtyDelta}`);
  assert.deepEqual(kinds.sort(), ["release:-6", "reserve:6"]);
  assert.throws(() => fx.sqlite.prepare(`UPDATE ops_reservations SET qty_delta = 1`).run(), /append-only/);
  assert.throws(() => fx.sqlite.prepare(`DELETE FROM ops_reservations`).run(), /append-only/);
});

test("sync off: reservations are recorded but never block a storefront order", async () => {
  const fx = await fixture();
  fx.receive(fx.variantId, 2, fx.binA1);
  fx.link(false);
  const orderId = fx.placeOrder([{ variantId: fx.variantId, qty: 5 }]);
  assert.ok(orderId > 0);
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 5);
  assert.equal(fx.inv(fx.variantId), 45, "storefront keeps its own stock maths while sync is off");
});

test("pick, pack and dispatch: bin order, scans, short pick, ledger effects, order status, no customer messages", async () => {
  const fx = await fixture();
  fx.receive(fx.variantId, 3, fx.binA2);
  fx.receive(fx.variantId, 5, fx.binA1);
  fx.receive(fx.variantB, 4, fx.binB1);
  fx.link(true);
  const outboxBefore = fx.db.select().from(fx.schema.outbox).all().length;
  const orderId = fx.placeOrder([
    { variantId: fx.variantB, qty: 2 },
    { variantId: fx.variantId, qty: 7 },
  ]);
  assert.equal(fx.inv(fx.variantId), 1);
  const queue = fx.fulfil.listOrdersToPick(fx.warehouseId);
  assert.deepEqual(queue.map((row) => row.id), [orderId]);

  assert.equal(fx.fulfil.createPickList(fx.packer, { orderIds: [orderId] }).ok, false, "packer cannot create pick lists");
  const created = fx.fulfil.createPickList(fx.picker, { orderIds: [orderId] });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(fx.fulfil.createPickList(fx.picker, { orderIds: [orderId] }).ok, false, "an order is picked once");
  const order = fx.db.select().from(fx.schema.orders).where(eq(fx.schema.orders.id, orderId)).get();
  assert.equal(order?.status, "confirmed");
  const list = fx.fulfil.getPickList(created.id);
  assert.ok(list);
  if (!list) return;
  assert.deepEqual(
    list.lines.map((line) => `${line.locationCode}:${line.variantId === fx.variantId ? "CEM" : "TMT"}:${line.qtyRequired}`),
    ["A-01:CEM:5", "A-02:CEM:2", "B-01:TMT:2"],
    "lines are sorted by bin sort key and split across bins",
  );
  const [l1, l2, l3] = list.lines;

  const wrongItem = fx.fulfil.confirmPick(fx.picker, { lineId: l1.id, binCode: "A-01", scanCode: `TMT-${fx.tag}`, manual: false, qty: 5 });
  assert.equal(wrongItem.ok, false);
  if (!wrongItem.ok) assert.equal(wrongItem.error, "product_mismatch");
  const noScan = fx.fulfil.confirmPick(fx.picker, { lineId: l1.id, binCode: "A-01", scanCode: "", manual: false, qty: 5 });
  assert.equal(noScan.ok, false);
  const wrongBin = fx.fulfil.confirmPick(fx.picker, { lineId: l1.id, binCode: "B-01", scanCode: `CEM-${fx.tag}`, manual: false, qty: 5 });
  assert.equal(wrongBin.ok, false);
  if (!wrongBin.ok) assert.equal(wrongBin.error, "bin_stock");
  assert.equal(fx.fulfil.confirmPick(fx.packer, { lineId: l1.id, binCode: "A-01", scanCode: `CEM-${fx.tag}`, manual: false, qty: 5 }).ok, false, "packer cannot pick");
  const outsider = fx.staff("SUPX", "supervisor", [fx.knpWarehouse]);
  const scoped = fx.fulfil.confirmPick({ ...outsider, warehouseId: fx.warehouseId }, { lineId: l1.id, binCode: "A-01", scanCode: `CEM-${fx.tag}`, manual: false, qty: 5 });
  assert.equal(scoped.ok, false);
  if (!scoped.ok) assert.equal(scoped.error, "warehouse");

  assert.equal(fx.fulfil.confirmPick(fx.picker, { lineId: l1.id, binCode: "a-01", scanCode: `cem-${fx.tag}`, manual: false, qty: 5 }).ok, true);
  const tooFewNoReason = fx.fulfil.confirmPick(fx.picker, { lineId: l2.id, binCode: "A-02", scanCode: `CEM-${fx.tag}`, manual: false, qty: 1 });
  assert.equal(tooFewNoReason.ok, false);
  if (!tooFewNoReason.ok) assert.equal(tooFewNoReason.error, "short_reason");
  assert.equal(fx.fulfil.confirmPick(fx.picker, { lineId: l2.id, binCode: "A-02", scanCode: `CEM-${fx.tag}`, manual: false, qty: 1, shortReason: "damaged" }).ok, true);

  const early = fx.fulfil.packOrder(fx.packer, { fulfilmentId: l1.fulfilmentId, weightKg: "", photoUrl: "", packages: 1, shortAck: true });
  assert.equal(early.ok, false);
  if (!early.ok) assert.equal(early.error, "not_picked");
  assert.equal(fx.fulfil.confirmPick(fx.picker, { lineId: l3.id, binCode: "", scanCode: "", manual: true, qty: 2 }).ok, true, "manual confirm uses the suggested bin");
  assert.equal(fx.fulfil.getPickList(created.id)?.status, "done");

  const noAck = fx.fulfil.packOrder(fx.packer, { fulfilmentId: l1.fulfilmentId, weightKg: "", photoUrl: "", packages: 1, shortAck: false });
  assert.equal(noAck.ok, false);
  if (!noAck.ok) assert.equal(noAck.error, "short_ack");
  assert.equal(fx.fulfil.packOrder(fx.packer, { fulfilmentId: l1.fulfilmentId, weightKg: "abc", photoUrl: "", packages: 1, shortAck: true }).ok, false);
  assert.equal(fx.fulfil.packOrder(fx.picker, { fulfilmentId: l1.fulfilmentId, weightKg: "", photoUrl: "", packages: 1, shortAck: true }).ok, false, "picker cannot pack");
  assert.equal(fx.fulfil.packOrder(fx.packer, { fulfilmentId: l1.fulfilmentId, weightKg: "352.5", photoUrl: "", packages: 3, shortAck: true }).ok, true);
  const packed = fx.fulfil.getFulfilment(l1.fulfilmentId);
  assert.equal(packed?.status, "packed");
  assert.equal(packed?.weightGrams, 352500);
  assert.equal(packed?.lines.find((line) => line.variantId === fx.variantId)?.qtyPicked, 6);

  // nothing moved yet
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.binA1), 5);
  assert.equal(fx.fulfil.dispatchOrders(fx.packer, { fulfilmentIds: [l1.fulfilmentId], driverName: "Suresh", driverPhone: "9812345678", vehicleNo: "UP32 AB 1234" }).ok, false);
  const badPhone = fx.fulfil.dispatchOrders(fx.dispatcher, { fulfilmentIds: [l1.fulfilmentId], driverName: "Suresh", driverPhone: "12345", vehicleNo: "" });
  assert.equal(badPhone.ok, false);
  const sent = fx.fulfil.dispatchOrders(fx.dispatcher, { fulfilmentIds: [l1.fulfilmentId], driverName: "Suresh", driverPhone: "+91 98123 45678", vehicleNo: "up32 ab 1234" });
  assert.equal(sent.ok, true);
  if (!sent.ok) return;
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.binA1), 0);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.binA2), 2);
  assert.equal(fx.stock.onHandAt(fx.variantB, fx.binB1), 2);
  const moves = fx.db
    .select()
    .from(fx.schema.opsStockMovements)
    .where(and(eq(fx.schema.opsStockMovements.referenceType, "order"), eq(fx.schema.opsStockMovements.referenceId, String(orderId))))
    .all();
  assert.deepEqual(moves.map((move) => `${move.reason}:${move.qtyDelta}`).sort(), ["order_dispatch:-1", "order_dispatch:-2", "order_dispatch:-5"]);
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 0, "picked qty consumed, short qty released");
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantB), 0);
  assert.equal(fx.inv(fx.variantId), 2, "storefront = remaining on hand");
  assert.equal(fx.inv(fx.variantB), 2);
  const after = fx.db.select().from(fx.schema.orders).where(eq(fx.schema.orders.id, orderId)).get();
  assert.equal(after?.status, "out_for_delivery");
  const events = fx.db.select().from(fx.schema.orderEvents).where(eq(fx.schema.orderEvents.orderId, orderId)).all().map((event) => event.status);
  assert.deepEqual(events, ["placed", "confirmed", "out_for_delivery"]);
  const dispatch = fx.fulfil.getDispatch(sent.id);
  assert.equal(dispatch?.vehicleNo, "UP32 AB 1234");
  assert.equal(dispatch?.driverPhone, "9812345678");
  assert.equal(fx.db.select().from(fx.schema.outbox).all().length, outboxBefore, "no SMS/WhatsApp/email queued");
  assert.equal(fx.fulfil.dispatchOrders(fx.dispatcher, { fulfilmentIds: [l1.fulfilmentId], driverName: "Suresh", driverPhone: "9812345678", vehicleNo: "" }).ok, false, "dispatch once");
  assert.equal(fx.fulfil.opsCounts(fx.warehouseId).toDispatch, 0);
});

test("cancel during picking stops the work and releases stock; unpaid online orders wait", async () => {
  const fx = await fixture();
  fx.receive(fx.variantId, 10, fx.binA1);
  fx.link(true);
  const orderId = fx.placeOrder([{ variantId: fx.variantId, qty: 4 }]);
  const created = fx.fulfil.createPickList(fx.sup, { orderIds: [orderId] });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(fx.fulfil.opsCounts(fx.warehouseId).picking, 1);
  fx.sqlite.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?`).run(orderId);
  fx.res.opsAfterOrderCancelled(orderId, "owner@test");
  assert.equal(fx.fulfil.getPickList(created.id)?.status, "cancelled");
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 0);
  assert.equal(fx.inv(fx.variantId), 10);
  const online = fx.placeOrder([{ variantId: fx.variantId, qty: 1 }], "razorpay", "pending");
  const blocked = fx.fulfil.createPickList(fx.picker, { orderIds: [online] });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.error, "unpaid");
  assert.equal(fx.fulfil.listOrdersToPick(fx.warehouseId).find((row) => row.id === online)?.payable, false);
});

test("inter-city transfer: draft, dispatched through the ledger, received with variance", async () => {
  const fx = await fixture();
  fx.receive(fx.variantId, 10, fx.binA1);
  fx.link(true);
  fx.placeOrder([{ variantId: fx.variantId, qty: 5 }]);
  const dispatcher = fx.dispatcher;
  assert.equal(fx.transfers.createTransfer(fx.picker, { toWarehouseId: fx.knpWarehouse, note: "" }).ok, false, "picker cannot transfer");
  assert.equal(fx.transfers.createTransfer(dispatcher, { toWarehouseId: fx.warehouseId, note: "" }).ok, false, "same warehouse refused");
  const created = fx.transfers.createTransfer(dispatcher, { toWarehouseId: fx.knpWarehouse, note: "Kanpur launch" });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(fx.transfers.addTransferLine(dispatcher, { transferId: created.id, variantId: fx.variantId, qty: 6, fromLocationId: fx.binA1 }).ok, true);
  const tooMuch = fx.transfers.dispatchTransfer(dispatcher, { transferId: created.id, vehicleNo: "UP32 T 1", driverName: "Ram" });
  assert.equal(tooMuch.ok, false, "cannot ship stock reserved for customer orders");
  if (!tooMuch.ok) assert.equal(tooMuch.error, "available");
  const t0 = fx.transfers.getTransfer(created.id);
  assert.ok(t0);
  if (!t0) return;
  assert.equal(fx.transfers.removeTransferLine(dispatcher, { transferId: created.id, lineId: t0.lines[0].id }).ok, true);
  assert.equal(fx.transfers.addTransferLine(dispatcher, { transferId: created.id, variantId: fx.variantId, qty: 4, fromLocationId: fx.binA1 }).ok, true);
  assert.equal(fx.transfers.dispatchTransfer(dispatcher, { transferId: created.id, vehicleNo: "UP32 T 1234", driverName: "Ram" }).ok, true);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.binA1), 6);
  assert.equal(fx.inv(fx.variantId), 1, "storefront drops when stock leaves");
  assert.equal(fx.stock.incomingForVariant(fx.variantId, fx.knpWarehouse).transit, 4);
  assert.equal(fx.fulfil.opsCounts(fx.knpWarehouse).transfersIn, 1);
  const t1 = fx.transfers.getTransfer(created.id);
  assert.equal(t1?.status, "in_transit");
  if (!t1) return;
  const lineId = t1.lines[0].id;
  const wrongSide = fx.transfers.receiveTransfer(fx.rcv, { transferId: created.id, locationId: fx.binA1, received: { [lineId]: 4 }, reasons: {} });
  assert.equal(wrongSide.ok, false, "source warehouse cannot receive its own transfer");
  const noReason = fx.transfers.receiveTransfer(fx.kRcv, { transferId: created.id, locationId: fx.kbin, received: { [lineId]: 3 }, reasons: {} });
  assert.equal(noReason.ok, false);
  if (!noReason.ok) assert.equal(noReason.error, "variance_reason");
  const over = fx.transfers.receiveTransfer(fx.kRcv, { transferId: created.id, locationId: fx.kbin, received: { [lineId]: 5 }, reasons: {} });
  assert.equal(over.ok, false);
  const done = fx.transfers.receiveTransfer(fx.kRcv, { transferId: created.id, locationId: fx.kbin, received: { [lineId]: 3 }, reasons: { [lineId]: "1 bag torn in truck" } });
  assert.equal(done.ok, true);
  if (!done.ok) return;
  assert.equal(done.variance, 1);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.kbin), 3);
  const t2 = fx.transfers.getTransfer(created.id);
  assert.equal(t2?.status, "received");
  assert.equal(t2?.lines[0].qtyReceived, 3);
  assert.equal(t2?.lines[0].varianceReason, "1 bag torn in truck");
  assert.equal(fx.stock.incomingForVariant(fx.variantId, fx.knpWarehouse).transit, 0);
  const moves = fx.db
    .select()
    .from(fx.schema.opsStockMovements)
    .where(and(eq(fx.schema.opsStockMovements.referenceType, "transfer"), eq(fx.schema.opsStockMovements.referenceId, String(created.id))))
    .all()
    .map((move) => `${move.reason}:${move.warehouseId === fx.warehouseId ? "LKO" : "KNP"}:${move.qtyDelta}`);
  assert.deepEqual(moves.sort(), ["transfer_in:KNP:3", "transfer_out:LKO:-4"]);
  assert.equal(fx.transfers.receiveTransfer(fx.kRcv, { transferId: created.id, locationId: fx.kbin, received: { [lineId]: 3 }, reasons: { [lineId]: "x" } }).ok, false, "receive once");
  const report = fx.catalog.productStockReport(fx.productId, fx.warehouseId);
  assert.equal(report?.variants.find((variant) => variant.id === fx.variantId)?.reserved, 5, "lookup shows reservation ledger");
});

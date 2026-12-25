import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq } from "drizzle-orm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-single-"));
process.env.DATABASE_URL = `file:${path.join(dir, "single.db")}`;
process.env.SECRET_KEY = "ops-test-secret";
process.env.ENV = "development";
process.env.OTP_DEV_MODE = "true";

const ready = (async () => {
  const dbMod = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const passwords = await import("../src/lib/passwords");
  const grn = await import("../src/lib/ops/grn");
  const stock = await import("../src/lib/ops/stock");
  const res = await import("../src/lib/ops/reservations");
  const fulfil = await import("../src/lib/ops/fulfil");
  const admin = await import("../src/lib/ops/admin");
  const checkout = await import("../src/lib/checkout");
  const catalog = await import("../src/lib/ops/catalog");
  const reconcile = await import("../src/lib/ops/reconcile");
  dbMod.getDb();
  return { dbMod, schema, passwords, grn, stock, res, fulfil, admin, checkout, catalog, reconcile };
})();

type Role = "receiver" | "picker" | "packer" | "dispatcher" | "supervisor" | "manager";

async function fixture() {
  const ctx = await ready;
  const { dbMod, schema, passwords } = ctx;
  const db = dbMod.getDb();
  const sqlite = dbMod.getSqlite();
  const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const stamp = new Date().toISOString();
  const cityId = Number(db.insert(schema.cities).values({ slug: `lko-${tag}`, name: "Lucknow", enabled: true }).run().lastInsertRowid);
  const city2 = Number(db.insert(schema.cities).values({ slug: `knp-${tag}`, name: "Kanpur", enabled: true }).run().lastInsertRowid);
  const storeId = Number(db.insert(schema.stores).values({ cityId, name: "Lucknow Store", slug: `lko-${tag}`, enabled: true }).run().lastInsertRowid);
  const knpStoreId = Number(db.insert(schema.stores).values({ cityId: city2, name: "Kanpur Store", slug: `knp-${tag}`, enabled: true }).run().lastInsertRowid);
  const productId = Number(db.insert(schema.products).values({ slug: `cem-${tag}`, name: "Test Cement", sku: `CEM-${tag}`, unit: "bag", enabled: true }).run().lastInsertRowid);
  const variantId = Number(db.insert(schema.variants).values({ productId, sku: `CEM-${tag}`, name: "50kg", pricePaise: 38000, enabled: true }).run().lastInsertRowid);
  db.insert(schema.inventory).values({ variantId, storeId, qty: 0, inStock: true }).run();
  const warehouseId = Number(db.insert(schema.opsWarehouses).values({ cityId, code: `L${tag}`.slice(0, 16), name: "Lucknow WH", active: true }).run().lastInsertRowid);
  const knpWarehouse = Number(db.insert(schema.opsWarehouses).values({ cityId: city2, code: `K${tag}`.slice(0, 16), name: "Kanpur WH", active: true }).run().lastInsertRowid);
  const rack = Number(db.insert(schema.opsLocations).values({ warehouseId, parentId: null, kind: "rack", code: "R-A", name: "Rack A", sortKey: 10, active: true }).run().lastInsertRowid);
  const bin = Number(db.insert(schema.opsLocations).values({ warehouseId, parentId: rack, kind: "bin", code: "A-01", name: "Bin A-01", sortKey: 11, active: true }).run().lastInsertRowid);
  const krack = Number(db.insert(schema.opsLocations).values({ warehouseId: knpWarehouse, parentId: null, kind: "rack", code: "R-A", name: "Rack A", sortKey: 10, active: true }).run().lastInsertRowid);
  const kbin = Number(db.insert(schema.opsLocations).values({ warehouseId: knpWarehouse, parentId: krack, kind: "bin", code: "K-01", name: "Bin K-01", sortKey: 11, active: true }).run().lastInsertRowid);
  const supplierId = Number(db.insert(schema.opsSuppliers).values({ name: "Supplier", cityId, active: true }).run().lastInsertRowid);
  function staff(code: string, role: Role, warehouseIds: number[]) {
    const staffId = Number(
      db.insert(schema.opsStaff).values({ code: `${code}-${tag}`.slice(0, 40), name: code, role, pinHash: passwords.hashPassword("1111"), active: true, failedAttempts: 0, createdAt: stamp }).run().lastInsertRowid,
    );
    for (const wh of warehouseIds) db.insert(schema.opsStaffWarehouses).values({ staffId, warehouseId: wh }).run();
    return { staffId, role, warehouseId: warehouseIds[0], assignedWarehouseIds: warehouseIds };
  }
  const mgr = staff("MGR", "manager", [warehouseId, knpWarehouse]);
  const sup = staff("SUP", "supervisor", [warehouseId]);
  const rcv = staff("RCV", "receiver", [warehouseId]);
  const kRcv = staff("KRCV", "receiver", [knpWarehouse]);
  const kSup = staff("KSUP", "supervisor", [knpWarehouse]);
  const picker = staff("PCK", "picker", [warehouseId]);
  const packer = staff("PKR", "packer", [warehouseId]);
  const dispatcher = staff("DSP", "dispatcher", [warehouseId]);
  function link(wh = warehouseId, store = storeId) {
    const result = ctx.admin.updateWarehouseFulfilment(mgr, { warehouseId: wh, storeId: store });
    assert.equal(result.ok, true);
  }
  function inv(variant: number, store = storeId): number {
    return db.select().from(schema.inventory).where(and(eq(schema.inventory.variantId, variant), eq(schema.inventory.storeId, store))).get()?.qty ?? 0;
  }
  function cityQty(variant: number, city: number): number {
    const row = sqlite
      .prepare(
        `SELECT COALESCE(SUM(i.qty), 0) as qty FROM inventory i
         JOIN stores s ON s.id = i.store_id
         WHERE i.variant_id = ? AND s.city_id = ? AND s.enabled = 1 AND i.in_stock = 1`,
      )
      .get(variant, city) as { qty: number };
    return row.qty;
  }
  let orderSeq = 0;
  function placeOrder(qty: number): number {
    orderSeq += 1;
    let orderId = 0;
    db.transaction((txn) => {
      ctx.checkout.takeStock(storeId, [{ variantId, qty }]);
      const now = new Date().toISOString();
      orderId = Number(
        txn.insert(schema.orders)
          .values({
            number: `S${tag}-${orderSeq}`,
            publicToken: "tok",
            cityId,
            storeId,
            guestName: "Ramesh",
            guestPhone: "9876543210",
            addressLine: "Plot 12",
            pincode: "226010",
            status: "placed",
            paymentMethod: "cod",
            paymentStatus: "pending",
            subtotalPaise: 1000,
            totalPaise: 1000,
            createdAt: now,
            updatedAt: now,
          })
          .run().lastInsertRowid,
      );
      txn.insert(schema.orderItems).values({ orderId, variantId, name: "cement", qty, unitPaise: 100 }).run();
      txn.insert(schema.orderEvents).values({ orderId, status: "placed", note: "cod", actor: "Ramesh", createdAt: now }).run();
      ctx.res.opsAfterOrderPlaced(orderId);
    });
    sqlite.prepare("UPDATE orders SET stock_deducted = 1 WHERE id = ?").run(orderId);
    return orderId;
  }
  function receive(actor: { staffId: number; role: Role; warehouseId: number; assignedWarehouseIds: number[] }, approver: typeof actor, variant: number, qty: number, locationId: number) {
    const created = ctx.grn.createGrn(actor, { supplierId, poId: null });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("grn");
    assert.equal(ctx.grn.addGrnLine(actor, { grnId: created.id, variantId: variant, qtyReceived: qty, qtyDamaged: 0, qtyShort: 0, photoUrl: "" }).ok, true);
    assert.equal(ctx.grn.submitGrn(actor, created.id).ok, true);
    return ctx.grn.approveGrn(approver, { grnId: created.id, locationId });
  }
  return {
    ...ctx, db, sqlite, tag, cityId, city2, storeId, knpStoreId, productId, variantId, warehouseId, knpWarehouse, bin, kbin, supplierId,
    mgr, sup, rcv, kRcv, kSup, picker, packer, dispatcher, link, inv, cityQty, placeOrder, receive,
  };
}

test("0010 is additive, journaled after live 0009, and startup does not reconcile", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const entry = journal.entries.find((row) => row.tag === "0010_single_stock");
  const live = journal.entries.find((row) => row.tag === "0009_sandbox");
  assert.ok(entry && live);
  if (!entry || !live) return;
  assert.ok(entry.when > 1795024000000);
  assert.ok(entry.when > live.when);
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0010_single_stock.sql"), "utf8");
  assert.equal(/\b(DROP|RENAME|DELETE\s+FROM|UPDATE\s+)/i.test(sql.replace(/--.*$/gm, "")), false);
  assert.equal(/inventory/i.test(sql.replace(/--.*$/gm, "")), false);
  const startup = ["src/lib/db/index.ts", "src/lib/bootstrap.ts", "src/lib/additive-migrate.ts"]
    .map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8"))
    .join("\n");
  assert.equal(startup.includes("reconcile"), false);
  assert.equal(startup.includes("applyReconciliation"), false);
});

test("GRN approval updates storefront stock atomically and fails clearly when the warehouse is unlinked", async () => {
  const fx = await fixture();
  const created = fx.grn.createGrn(fx.rcv, { supplierId: fx.supplierId, poId: null });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(fx.grn.addGrnLine(fx.rcv, { grnId: created.id, variantId: fx.variantId, qtyReceived: 7, qtyDamaged: 1, qtyShort: 0, photoUrl: "" }).ok, true);
  assert.equal(fx.grn.submitGrn(fx.rcv, created.id).ok, true);
  const unlinked = fx.grn.approveGrn(fx.sup, { grnId: created.id, locationId: fx.bin });
  assert.equal(unlinked.ok, false);
  if (!unlinked.ok) assert.equal(unlinked.error, "no_store");
  assert.equal(fx.grn.getGrn(created.id)?.status, "submitted");
  assert.equal(fx.inv(fx.variantId), 0);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 0);
  assert.equal(fx.db.select().from(fx.schema.opsStockMovements).where(eq(fx.schema.opsStockMovements.referenceId, String(created.id))).all().length, 0);

  fx.link();
  const badBin = fx.grn.approveGrn(fx.sup, { grnId: created.id, locationId: fx.kbin });
  assert.equal(badBin.ok, false);
  if (!badBin.ok) assert.equal(badBin.error, "location");
  assert.equal(fx.grn.getGrn(created.id)?.status, "submitted");
  assert.equal(fx.inv(fx.variantId), 0, "failed approval rolls back and does not touch website stock");

  const approved = fx.grn.approveGrn(fx.sup, { grnId: created.id, locationId: fx.bin });
  assert.equal(approved.ok, true);
  assert.equal(fx.grn.getGrn(created.id)?.status, "approved");
  assert.equal(fx.inv(fx.variantId), 7);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 7);
  assert.equal(fx.cityQty(fx.variantId, fx.cityId), 7);
  assert.equal(fx.cityQty(fx.variantId, fx.city2), 0);
  const move = fx.db.select().from(fx.schema.opsStockMovements).where(eq(fx.schema.opsStockMovements.referenceId, String(created.id))).get();
  assert.equal(move?.reason, "grn_receive");
  assert.equal(move?.qtyDelta, 7);

  const before = fx.inv(fx.variantId);
  assert.throws(() => {
    fx.stock.postMovementBatch([
      {
        warehouseId: fx.warehouseId,
        locationId: fx.bin,
        variantId: fx.variantId,
        staffId: fx.sup.staffId,
        reason: "adjust",
        referenceType: "test",
        referenceId: "rollback",
        qtyDelta: 5,
      },
      {
        warehouseId: fx.warehouseId,
        locationId: fx.bin,
        variantId: fx.variantId,
        staffId: fx.sup.staffId,
        reason: "adjust",
        referenceType: "test",
        referenceId: "rollback",
        qtyDelta: -99,
      },
    ]);
  });
  assert.equal(fx.inv(fx.variantId), before, "a failed adjustment does not leave a partial website update");
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 7);
});

test("lookup reads the same inventory row the website sells, per warehouse", async () => {
  const fx = await fixture();
  fx.link();
  assert.equal(fx.receive(fx.rcv, fx.sup, fx.variantId, 10, fx.bin).ok, true);
  const report = fx.catalog.productStockReport(fx.productId, fx.warehouseId);
  const variant = report?.variants.find((row) => row.id === fx.variantId);
  assert.equal(variant?.onHand, 10);
  assert.equal(variant?.onHand, fx.inv(fx.variantId));
  assert.equal(variant?.binOnHand, 10);
  assert.equal(variant?.linked, true);
  fx.sqlite.prepare(`UPDATE inventory SET qty = 80 WHERE variant_id = ? AND store_id = ?`).run(fx.variantId, fx.storeId);
  const drifted = fx.catalog.productStockReport(fx.productId, fx.warehouseId);
  assert.equal(drifted?.variants.find((row) => row.id === fx.variantId)?.onHand, 80);
  assert.equal(drifted?.variants.find((row) => row.id === fx.variantId)?.binOnHand, 10);
  const other = fx.catalog.productStockReport(fx.productId, fx.knpWarehouse);
  assert.equal(other?.variants.find((row) => row.id === fx.variantId)?.onHand, 0);
  assert.equal(other?.variants.find((row) => row.id === fx.variantId)?.linked, false);
});

test("a Lucknow GRN does not change another city's stock", async () => {
  const fx = await fixture();
  fx.link();
  fx.link(fx.knpWarehouse, fx.knpStoreId);
  assert.equal(fx.receive(fx.rcv, fx.sup, fx.variantId, 7, fx.bin).ok, true);
  assert.equal(fx.inv(fx.variantId, fx.storeId), 7);
  assert.equal(fx.inv(fx.variantId, fx.knpStoreId), 0);
  assert.equal(fx.cityQty(fx.variantId, fx.cityId), 7);
  assert.equal(fx.cityQty(fx.variantId, fx.city2), 0);
  assert.equal(fx.receive(fx.kRcv, fx.kSup, fx.variantId, 4, fx.kbin).ok, true);
  assert.equal(fx.inv(fx.variantId, fx.storeId), 7);
  assert.equal(fx.inv(fx.variantId, fx.knpStoreId), 4);
  assert.equal(fx.cityQty(fx.variantId, fx.city2), 4);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 7);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.kbin), 4);
});

test("dispatch writes the ledger but does not deduct website stock a second time", async () => {
  const fx = await fixture();
  fx.link();
  assert.equal(fx.receive(fx.rcv, fx.sup, fx.variantId, 10, fx.bin).ok, true);
  const orderId = fx.placeOrder(4);
  assert.equal(fx.inv(fx.variantId), 6);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 10);
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 4);
  const created = fx.fulfil.createPickList(fx.picker, { orderIds: [orderId] });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const list = fx.fulfil.getPickList(created.id);
  assert.ok(list);
  if (!list) return;
  assert.equal(fx.fulfil.confirmPick(fx.picker, { lineId: list.lines[0].id, binCode: "", scanCode: "", manual: true, qty: 4 }).ok, true);
  assert.equal(fx.fulfil.packOrder(fx.packer, { fulfilmentId: list.lines[0].fulfilmentId, weightKg: "10", photoUrl: "", packages: 1, shortAck: true }).ok, true);
  const sent = fx.fulfil.dispatchOrders(fx.dispatcher, { fulfilmentIds: [list.lines[0].fulfilmentId], driverName: "Suresh", driverPhone: "9812345678", vehicleNo: "UP32 AB 1234" });
  assert.equal(sent.ok, true);
  assert.equal(fx.inv(fx.variantId), 6, "order already deducted the website qty");
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 6);
  assert.equal(fx.res.reservedInWarehouse(fx.warehouseId, fx.variantId), 0);
  const moves = fx.db
    .select()
    .from(fx.schema.opsStockMovements)
    .where(and(eq(fx.schema.opsStockMovements.referenceType, "order"), eq(fx.schema.opsStockMovements.referenceId, String(orderId))))
    .all();
  assert.deepEqual(moves.map((move) => `${move.reason}:${move.qtyDelta}`), ["order_dispatch:-4"]);
  const report = fx.catalog.productStockReport(fx.productId, fx.warehouseId);
  assert.equal(report?.variants.find((row) => row.id === fx.variantId)?.onHand, fx.inv(fx.variantId));
});

test("linking is manager-only, refuses another city's store, and does not move stock", async () => {
  const fx = await fixture();
  fx.sqlite.prepare(`UPDATE inventory SET qty = 30 WHERE variant_id = ? AND store_id = ?`).run(fx.variantId, fx.storeId);
  const denied = fx.admin.updateWarehouseFulfilment(fx.sup, { warehouseId: fx.warehouseId, storeId: fx.storeId });
  assert.equal(denied.ok, false);
  fx.link();
  assert.equal(fx.inv(fx.variantId), 30);
  const wrongCity = fx.admin.updateWarehouseFulfilment(fx.mgr, { warehouseId: fx.warehouseId, storeId: fx.knpStoreId });
  assert.equal(wrongCity.ok, false);
  if (!wrongCity.ok) assert.equal(wrongCity.error, "city");
  const cityMove = fx.admin.updateWarehouse(fx.mgr, { warehouseId: fx.warehouseId, cityId: fx.city2, code: `L${fx.tag}`.slice(0, 16), name: "Lucknow WH", active: true });
  assert.equal(cityMove.ok, false);
  if (!cityMove.ok) assert.equal(cityMove.error, "city");
  assert.equal(fx.db.select().from(fx.schema.opsWarehouses).where(eq(fx.schema.opsWarehouses.id, fx.warehouseId)).get()?.cityId, fx.cityId);
});

test("reconciliation prints diffs, raises only on apply, and never lowers website stock", async () => {
  const fx = await fixture();
  fx.link();
  assert.equal(fx.receive(fx.rcv, fx.sup, fx.variantId, 10, fx.bin).ok, true);
  fx.sqlite.prepare(`UPDATE inventory SET qty = 4 WHERE variant_id = ? AND store_id = ?`).run(fx.variantId, fx.storeId);
  const planned = fx.reconcile.planReconciliation().filter((line) => line.variantId === fx.variantId && line.warehouseId === fx.warehouseId);
  assert.equal(planned.length, 1);
  assert.equal(planned[0]?.action, "raise");
  assert.equal(planned[0]?.opsSellable, 10);
  assert.equal(planned[0]?.websiteQty, 4);
  assert.equal(fx.inv(fx.variantId), 4, "planning does not write");
  const applied = fx.reconcile.applyReconciliation(planned);
  assert.equal(applied.raised, 1);
  assert.equal(fx.inv(fx.variantId), 10);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.bin), 10, "bins stay put");
  fx.sqlite.prepare(`UPDATE inventory SET qty = 25 WHERE variant_id = ? AND store_id = ?`).run(fx.variantId, fx.storeId);
  const keep = fx.reconcile.planReconciliation().find((line) => line.variantId === fx.variantId && line.warehouseId === fx.warehouseId);
  assert.equal(keep?.action, "keep");
  fx.reconcile.applyReconciliation(keep ? [keep] : []);
  assert.equal(fx.inv(fx.variantId), 25, "apply never lowers the website number");

  fx.stock.postMovement({
    warehouseId: fx.knpWarehouse,
    locationId: fx.kbin,
    variantId: fx.variantId,
    staffId: fx.kSup.staffId,
    reason: "adjust",
    referenceType: "test",
    referenceId: "unlinked",
    qtyDelta: 3,
    affectsStorefront: false,
  });
  const blocked = fx.reconcile.planReconciliation().find((line) => line.warehouseId === fx.knpWarehouse && line.variantId === fx.variantId);
  assert.equal(blocked?.action, "unlinked");
  fx.reconcile.applyReconciliation(blocked ? [blocked] : []);
  assert.equal(fx.inv(fx.variantId, fx.knpStoreId), 0, "unlinked ops qty is not written anywhere");
  const runs = fx.sqlite.prepare(`SELECT COUNT(*) as n FROM ops_stock_reconcile_runs`).get() as { n: number };
  assert.equal(runs.n, 3);
});

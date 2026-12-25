import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-ops-"));
process.env.DATABASE_URL = `file:${path.join(dir, "ops.db")}`;
process.env.SECRET_KEY = "ops-test-secret";
process.env.ENV = "development";
process.env.OTP_DEV_MODE = "true";

const ready = (async () => {
  const dbMod = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const passwords = await import("../src/lib/passwords");
  const pin = await import("../src/lib/ops/pin");
  const session = await import("../src/lib/ops/session");
  const roles = await import("../src/lib/ops/roles");
  const grn = await import("../src/lib/ops/grn");
  const stock = await import("../src/lib/ops/stock");
  const constants = await import("../src/lib/ops/constants");
  const catalog = await import("../src/lib/ops/catalog");
  dbMod.getDb();
  return { dbMod, schema, passwords, pin, session, roles, grn, stock, constants, catalog };
})();

type Actor = {
  staffId: number;
  role: "receiver" | "picker" | "packer" | "dispatcher" | "supervisor" | "manager";
  warehouseId: number;
  assignedWarehouseIds: number[];
};

async function fixture() {
  const ctx = await ready;
  const { dbMod, schema, passwords } = ctx;
  const db = dbMod.getDb();
  const stamp = new Date().toISOString();
  const cityId = Number(db.insert(schema.cities).values({ slug: `city-${Date.now()}-${Math.random()}`, name: "Lucknow", enabled: true }).run().lastInsertRowid);
  const productId = Number(
    db.insert(schema.products).values({ slug: `cem-${cityId}`, name: "Test Cement", sku: `CEM-${cityId}`, enabled: true }).run().lastInsertRowid,
  );
  const variantId = Number(
    db.insert(schema.variants).values({ productId, sku: `CEM-${cityId}`, name: "50kg", pricePaise: 38000, enabled: true }).run().lastInsertRowid,
  );
  const variantB = Number(
    db.insert(schema.variants).values({ productId, sku: `CEM-B-${cityId}`, name: "bag", pricePaise: 10000, enabled: true }).run().lastInsertRowid,
  );
  const warehouseId = Number(
    db.insert(schema.opsWarehouses).values({ cityId, code: `WH-${cityId}`, name: "Lucknow Warehouse", address: "Gomti Nagar", active: true }).run().lastInsertRowid,
  );
  const otherWarehouseId = Number(
    db.insert(schema.opsWarehouses).values({ cityId, code: `WH2-${cityId}`, name: "Other Warehouse", address: "Other", active: true }).run().lastInsertRowid,
  );
  const rackId = Number(
    db.insert(schema.opsLocations).values({ warehouseId, parentId: null, kind: "rack", code: "R-A", name: "Rack A", sortKey: 10, active: true }).run().lastInsertRowid,
  );
  const locationId = Number(
    db.insert(schema.opsLocations).values({ warehouseId, parentId: rackId, kind: "bin", code: "A-01", name: "Bin A-01", sortKey: 11, active: true }).run().lastInsertRowid,
  );
  const supplierId = Number(db.insert(schema.opsSuppliers).values({ name: "Ultratech", phone: "", gstin: "", cityId, active: true }).run().lastInsertRowid);
  function staff(code: string, role: Actor["role"], warehouseIds: number[], pinCode = "1111") {
    const staffId = Number(
      db
        .insert(schema.opsStaff)
        .values({ code, name: code, role, pinHash: passwords.hashPassword(pinCode), active: true, failedAttempts: 0, createdAt: stamp })
        .run().lastInsertRowid,
    );
    for (const assigned of warehouseIds) db.insert(schema.opsStaffWarehouses).values({ staffId, warehouseId: assigned }).run();
    const actor: Actor = { staffId, role, warehouseId: warehouseIds[0], assignedWarehouseIds: warehouseIds };
    return actor;
  }
  return { ...ctx, db, cityId, productId, variantId, variantB, warehouseId, otherWarehouseId, locationId, supplierId, staff };
}

test("ops migration stays 0005 and phase 2 keeps 0003 and 0004", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const tags = journal.entries.map((entry) => entry.tag);
  assert.ok(tags.includes("0005_ops_warehouse"));
  assert.ok(tags.includes("0004_push_tokens"));
  assert.ok(tags.includes("0003_phase2"));
  assert.ok(tags.includes("0003_otp_index"));
  assert.equal(fs.existsSync(path.join(process.cwd(), "drizzle/0005_ops_warehouse.sql")), true);
  assert.equal(fs.existsSync(path.join(process.cwd(), "drizzle/0004_push_tokens.sql")), true);
  const when = Object.fromEntries(journal.entries.map((entry) => [entry.tag, entry.when]));
  assert.equal(when["0004_push_tokens"], 1795018000000);
  assert.equal(when["0005_ops_warehouse"], 1795018000000);
  assert.ok(tags.indexOf("0004_push_tokens") < tags.indexOf("0005_ops_warehouse"));
  const whens = journal.entries.map((entry) => entry.when);
  assert.ok(whens.every((value, index) => index === 0 || value >= whens[index - 1]));
  assert.ok(when["0007_banners_offers"] > 1795021000000);
});

test("PIN is stored hashed, locks after repeated failures, and uses a separate cookie name", async () => {
  const fx = await fixture();
  const receiver = fx.staff("RCV-LOCK", "receiver", [fx.warehouseId], "1111");
  const row = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, receiver.staffId)).get();
  assert.ok(row);
  if (!row) return;
  assert.ok(row.pinHash.startsWith("$argon2"));
  assert.notEqual(row.pinHash, "1111");
  assert.equal(fx.passwords.verifyPassword("1111", row.pinHash), true);
  assert.equal(fx.constants.OPS_COOKIE, "cm_ops");
  assert.notEqual(fx.constants.OPS_COOKIE, "cm_staff");
  assert.notEqual(fx.constants.OPS_COOKIE, "cm_customer");

  const bad = fx.pin.attemptPinLogin({ code: "RCV-LOCK", pin: "0000", now: 1_000 });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.error, "bad_pin");
  const afterOne = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, receiver.staffId)).get();
  assert.equal(afterOne?.failedAttempts, 1);
  const audits = fx.db.select().from(fx.schema.opsAuditLog).all();
  assert.equal(audits.some((item) => item.detail.includes("0000") || item.detail.includes("1111")), false);

  for (let i = 0; i < 4; i += 1) fx.pin.attemptPinLogin({ code: "RCV-LOCK", pin: "9999", now: 2_000 + i });
  const locked = fx.pin.attemptPinLogin({ code: "RCV-LOCK", pin: "1111", now: 3_000 });
  assert.equal(locked.ok, false);
  if (locked.ok) return;
  assert.equal(locked.error, "locked");
  const unlocked = fx.pin.attemptPinLogin({ code: "RCV-LOCK", pin: "1111", now: 3_000 + fx.constants.PIN_LOCK_MS + 1 });
  assert.equal(unlocked.ok, true);
  if (!unlocked.ok) return;
  assert.equal(unlocked.role, "receiver");
  assert.deepEqual(unlocked.warehouseIds, [fx.warehouseId]);
  const cleared = fx.db.select().from(fx.schema.opsStaff).where(eq(fx.schema.opsStaff.id, receiver.staffId)).get();
  assert.equal(cleared?.failedAttempts, 0);
  assert.equal(cleared?.lockedUntil, null);

  const unknown = fx.pin.attemptPinLogin({ code: "NOBODY", pin: "1111", now: 9_000 });
  assert.equal(unknown.ok, false);
});

test("role checks block the wrong job and the wrong warehouse", async () => {
  const fx = await fixture();
  assert.equal(fx.roles.opsCan("receiver", "approve"), false);
  assert.equal(fx.roles.opsCan("picker", "receive"), false);
  assert.equal(fx.roles.opsCan("packer", "approve"), false);
  assert.equal(fx.roles.opsCan("dispatcher", "lookup"), true);
  assert.equal(fx.roles.opsCan("supervisor", "approve"), true);
  assert.equal(fx.roles.opsCan("manager", "receive"), true);
  assert.equal(
    fx.roles.accessDecision({ role: "picker", perm: "approve", warehouseId: fx.warehouseId, assignedWarehouseIds: [fx.warehouseId] }),
    "not_allowed",
  );
  assert.equal(
    fx.roles.accessDecision({ role: "supervisor", perm: "approve", warehouseId: fx.otherWarehouseId, assignedWarehouseIds: [fx.warehouseId] }),
    "warehouse",
  );

  const picker = fx.staff("PCK-ROLE", "picker", [fx.warehouseId], "2222");
  const created = fx.grn.createGrn(picker, { supplierId: fx.supplierId, poId: null });
  assert.equal(created.ok, false);
  if (created.ok) return;
  assert.equal(created.error, "not_allowed");

  const receiver = fx.staff("RCV-ROLE", "receiver", [fx.warehouseId], "1111");
  const draft = fx.grn.createGrn(receiver, { supplierId: fx.supplierId, poId: null });
  assert.equal(draft.ok, true);
  if (!draft.ok) return;
  fx.grn.addGrnLine(receiver, { grnId: draft.id, variantId: fx.variantId, qtyReceived: 2, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  assert.equal(fx.grn.submitGrn(receiver, draft.id).ok, true);
  const denied = fx.grn.approveGrn(receiver, { grnId: draft.id, locationId: fx.locationId });
  assert.equal(denied.ok, false);
  if (denied.ok) return;
  assert.equal(denied.error, "not_allowed");
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.locationId), 0);

  const outsider = fx.staff("SUP-OTHER", "supervisor", [fx.otherWarehouseId], "5555");
  const scoped = fx.grn.approveGrn({ ...outsider, warehouseId: fx.warehouseId, assignedWarehouseIds: [fx.otherWarehouseId] }, { grnId: draft.id, locationId: fx.locationId });
  assert.equal(scoped.ok, false);
  if (scoped.ok) return;
  assert.equal(scoped.error, "warehouse");
  assert.equal(fx.grn.getGrn(draft.id)?.status, "submitted");
});

test("GRN approval posts stock through the ledger in one transaction", async () => {
  const fx = await fixture();
  const now = new Date().toISOString();
  const poId = Number(
    fx.db
      .insert(fx.schema.opsPurchaseOrders)
      .values({ number: `PO-${fx.cityId}`, warehouseId: fx.warehouseId, supplierId: fx.supplierId, status: "open", note: "", createdAt: now })
      .run().lastInsertRowid,
  );
  const poLineId = Number(
    fx.db.insert(fx.schema.opsPurchaseOrderLines).values({ poId, variantId: fx.variantId, qtyOrdered: 20, qtyReceived: 0 }).run().lastInsertRowid,
  );
  const transferId = Number(
    fx.db
      .insert(fx.schema.opsTransfers)
      .values({ number: `TR-${fx.cityId}`, fromWarehouseId: fx.otherWarehouseId, toWarehouseId: fx.warehouseId, status: "in_transit", createdAt: now })
      .run().lastInsertRowid,
  );
  fx.db.insert(fx.schema.opsTransferLines).values({ transferId, variantId: fx.variantId, qty: 4 }).run();
  const beforeIncoming = fx.stock.incomingForVariant(fx.variantId, fx.warehouseId);
  assert.equal(beforeIncoming.po, 20);
  assert.equal(beforeIncoming.transit, 4);
  assert.equal(beforeIncoming.total, 24);

  const receiver = fx.staff("RCV-GRN", "receiver", [fx.warehouseId], "1111");
  const supervisor = fx.staff("SUP-GRN", "supervisor", [fx.warehouseId], "5555");
  const created = fx.grn.createGrn(receiver, { supplierId: fx.supplierId, poId });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const line = fx.grn.addGrnLine(receiver, { grnId: created.id, variantId: fx.variantId, qtyReceived: 10, qtyDamaged: 2, qtyShort: 1, photoUrl: "" });
  assert.equal(line.ok, true);
  const again = fx.grn.addGrnLine(receiver, { grnId: created.id, variantId: fx.variantId, qtyReceived: 1, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  assert.equal(again.ok, true);
  if (!again.ok || !line.ok) return;
  assert.equal(again.lineId, line.lineId);
  assert.equal(fx.grn.submitGrn(receiver, created.id).ok, true);

  const storeId = Number(
    fx.db.insert(fx.schema.stores).values({ cityId: fx.cityId, name: "Lucknow Store", slug: `store-${fx.cityId}`, enabled: true }).run().lastInsertRowid,
  );
  fx.db.update(fx.schema.opsWarehouses).set({ storeId }).where(eq(fx.schema.opsWarehouses.id, fx.warehouseId)).run();

  const draftApprove = fx.grn.approveGrn(supervisor, { grnId: created.id, locationId: fx.locationId });
  assert.equal(draftApprove.ok, true);
  const view = fx.grn.getGrn(created.id);
  assert.equal(view?.status, "approved");
  assert.equal(view?.lines[0]?.qtyReceived, 11);
  assert.equal(view?.lines[0]?.qtyDamaged, 2);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.locationId), 11);
  assert.equal(fx.db.select().from(fx.schema.inventory).where(eq(fx.schema.inventory.variantId, fx.variantId)).get()?.qty, 13);
  assert.equal(fx.db.select().from(fx.schema.inventory).where(eq(fx.schema.inventory.variantId, fx.variantId)).get()?.quarantineQty, 2);
  const moves = fx.db.select().from(fx.schema.opsStockMovements).where(eq(fx.schema.opsStockMovements.referenceId, String(created.id))).all();
  assert.equal(moves.length, 2);
  assert.equal(moves[0]?.reason, "grn_receive");
  assert.equal(moves[0]?.beforeQty, 0);
  assert.equal(moves[0]?.afterQty, 11);
  assert.equal(moves[0]?.qtyDelta, 11);
  assert.equal(moves[0]?.staffId, supervisor.staffId);
  const poLine = fx.db.select().from(fx.schema.opsPurchaseOrderLines).where(eq(fx.schema.opsPurchaseOrderLines.id, poLineId)).get();
  assert.equal(poLine?.qtyReceived, 13);
  const po = fx.db.select().from(fx.schema.opsPurchaseOrders).where(eq(fx.schema.opsPurchaseOrders.id, poId)).get();
  assert.equal(po?.status, "partial");
  const afterIncoming = fx.stock.incomingForVariant(fx.variantId, fx.warehouseId);
  assert.equal(afterIncoming.po, 7);
  assert.equal(afterIncoming.transit, 4);
  assert.equal(afterIncoming.total, 11);

  const second = fx.grn.createGrn(receiver, { supplierId: fx.supplierId, poId: null });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  fx.grn.addGrnLine(receiver, { grnId: second.id, variantId: fx.variantId, qtyReceived: 5, qtyDamaged: 0, qtyShort: 0, photoUrl: "" });
  fx.grn.submitGrn(receiver, second.id);
  assert.equal(fx.grn.approveGrn(supervisor, { grnId: second.id, locationId: fx.locationId }).ok, true);
  const more = fx.db.select().from(fx.schema.opsStockMovements).where(eq(fx.schema.opsStockMovements.referenceId, String(second.id))).all();
  assert.equal(more[0]?.beforeQty, 11);
  assert.equal(more[0]?.afterQty, 16);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.locationId), 16);
  assert.equal(fx.db.select().from(fx.schema.inventory).where(eq(fx.schema.inventory.variantId, fx.variantId)).get()?.qty, 18);

  assert.throws(() => {
    fx.dbMod.getSqlite().prepare("UPDATE ops_stock SET on_hand = 999 WHERE variant_id = ? AND location_id = ?").run(fx.variantId, fx.locationId);
  }, /ledger/);
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.locationId), 16);
  assert.throws(() => {
    fx.dbMod.getSqlite().prepare("INSERT INTO ops_stock (variant_id, location_id, on_hand, reserved) VALUES (?, ?, 3, 0)").run(fx.variantB, fx.locationId);
  }, /ledger/);

  assert.throws(() => {
    fx.stock.postMovementBatch([
      {
        warehouseId: fx.warehouseId,
        locationId: fx.locationId,
        variantId: fx.variantB,
        staffId: supervisor.staffId,
        reason: "adjust",
        referenceType: "test",
        referenceId: "batch",
        qtyDelta: 5,
      },
      {
        warehouseId: fx.warehouseId,
        locationId: fx.locationId,
        variantId: fx.variantB,
        staffId: supervisor.staffId,
        reason: "adjust",
        referenceType: "test",
        referenceId: "batch",
        qtyDelta: -9,
      },
    ]);
  });
  assert.equal(fx.stock.onHandAt(fx.variantB, fx.locationId), 0);
  assert.equal(fx.db.select().from(fx.schema.opsStockMovements).where(eq(fx.schema.opsStockMovements.variantId, fx.variantB)).all().length, 0);

  const rejected = fx.grn.createGrn(receiver, { supplierId: fx.supplierId, poId: null });
  assert.equal(rejected.ok, true);
  if (!rejected.ok) return;
  fx.grn.addGrnLine(receiver, { grnId: rejected.id, variantId: fx.variantId, qtyReceived: 3, qtyDamaged: 1, qtyShort: 0, photoUrl: "" });
  fx.grn.submitGrn(receiver, rejected.id);
  const rejection = fx.grn.rejectGrn(supervisor, { grnId: rejected.id, reason: "bags torn" });
  assert.equal(rejection.ok, true);
  assert.equal(fx.grn.getGrn(rejected.id)?.status, "rejected");
  assert.equal(fx.stock.onHandAt(fx.variantId, fx.locationId), 16);
  assert.equal(fx.db.select().from(fx.schema.inventory).where(eq(fx.schema.inventory.variantId, fx.variantId)).get()?.qty, 18);
  assert.equal(fx.db.select().from(fx.schema.opsStockMovements).where(eq(fx.schema.opsStockMovements.referenceId, String(rejected.id))).all().length, 0);

  const hit = fx.catalog.lookupBarcode(`CEM-${fx.cityId}`);
  assert.equal(hit.ok, true);
  if (!hit.ok) return;
  assert.equal(hit.variantId, fx.variantId);
  const report = fx.catalog.productStockReport(fx.productId, fx.warehouseId);
  assert.equal(report?.variants.find((variant) => variant.id === fx.variantId)?.onHand, 18);
  assert.equal(report?.variants.find((variant) => variant.id === fx.variantId)?.incoming, fx.stock.incomingForVariant(fx.variantId, fx.warehouseId).total);
  const otherReport = fx.catalog.productStockReport(fx.productId, fx.otherWarehouseId);
  assert.equal(otherReport?.variants.find((variant) => variant.id === fx.variantId)?.onHand, 0);

  const token = fx.session.issueOpsSession(receiver.staffId, fx.warehouseId, 10_000);
  const live = fx.session.loadOpsSession(token, 11_000);
  assert.equal(live?.staffId, receiver.staffId);
  assert.equal(live?.warehouseId, fx.warehouseId);
  assert.equal(fx.session.loadOpsSession(token, 11_000 + fx.constants.OPS_IDLE_MS + 1), null);
});

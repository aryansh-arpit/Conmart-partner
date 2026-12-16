/**
 * Demo data for warehouse ops phase 2 (pick, pack, dispatch, transfers). Run by hand from storefront/ after seed:ops:
 *   npm run seed:ops
 *   npm run seed:ops2
 *
 * Refuses ENV=production and ENV=staging. Never point DATABASE_URL at a live database.
 * It links LKO-WH1 to the Lucknow dark store. GRN approval adds to that store's inventory. Receives opening
 * stock through GRNs, places four demo orders and walks them to different stages, and creates a second
 * warehouse in another city with a transfer in transit.
 *
 *   KRCV01  Receiver (second city)  7777
 */
import { eq } from "drizzle-orm";
import { bootstrap } from "../src/lib/bootstrap";
import { checkoutLinesForDemo } from "./seed-ops2-helpers";
import { databaseFile, getDb, getSqlite, nowIso } from "../src/lib/db";
import { cities, customers, opsLocations, opsStaff, opsStaffWarehouses, opsSuppliers, opsWarehouses, orderEvents, orderItems, orders, stores } from "../src/lib/db/schema";
import { takeStock } from "../src/lib/checkout";
import { updateWarehouseFulfilment } from "../src/lib/ops/admin";
import { confirmPick, createPickList, dispatchOrders, getPickList, packOrder } from "../src/lib/ops/fulfil";
import { addGrnLine, approveGrn, createGrn, submitGrn, type Actor } from "../src/lib/ops/grn";
import { opsAfterOrderPlaced } from "../src/lib/ops/reservations";
import type { OpsRole } from "../src/lib/ops/roles";
import { addTransferLine, createTransfer, dispatchTransfer } from "../src/lib/ops/transfers";
import { hashPassword } from "../src/lib/passwords";

const env = (process.env.ENV || "development").toLowerCase();
if (env === "production" || env === "staging") {
  console.error("Refusing to seed warehouse demo data when ENV is production or staging.");
  process.exit(1);
}

bootstrap();
const db = getDb();
const sqlite = getSqlite();
const found = db.select().from(opsWarehouses).where(eq(opsWarehouses.code, "LKO-WH1")).get();
if (!found) {
  console.error("Run npm run seed:ops first (warehouse LKO-WH1 missing).");
  process.exit(1);
}
const lko = found;
if (db.select().from(opsStaff).where(eq(opsStaff.code, "KRCV01")).get()) {
  console.info(`Ops phase 2 demo already seeded in ${databaseFile()}.`);
  process.exit(0);
}

function actor(code: string, warehouseId: number): Actor {
  const row = db.select().from(opsStaff).where(eq(opsStaff.code, code)).get();
  if (!row) throw new Error(`missing staff ${code}`);
  const ids = db.select().from(opsStaffWarehouses).where(eq(opsStaffWarehouses.staffId, row.id)).all().map((link) => link.warehouseId);
  return { staffId: row.id, role: row.role as OpsRole, warehouseId, assignedWarehouseIds: ids };
}

function must<T extends { ok: boolean }>(label: string, result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`${label}: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

const store = db.select().from(stores).where(eq(stores.cityId, lko.cityId)).get();
if (!store) throw new Error("No storefront store in the warehouse city.");
const manager = actor("MGR01", lko.id);
must("link", updateWarehouseFulfilment(manager, { warehouseId: lko.id, storeId: store.id }));

const bins = db.select().from(opsLocations).where(eq(opsLocations.warehouseId, lko.id)).all().filter((row) => row.kind === "bin").sort((a, b) => a.sortKey - b.sortKey);
const extra = [
  { code: "C-01", name: "Bin C-01 Tiles", sortKey: 31 },
  { code: "C-02", name: "Bin C-02 Sanitary", sortKey: 32 },
];
const rackC = Number(db.insert(opsLocations).values({ warehouseId: lko.id, parentId: null, kind: "rack", code: "R-C", name: "Rack C Finishing", sortKey: 30, active: true }).run().lastInsertRowid);
for (const bin of extra) {
  bins.push(db.select().from(opsLocations).where(eq(opsLocations.id, Number(db.insert(opsLocations).values({ warehouseId: lko.id, parentId: rackC, kind: "bin", ...bin, active: true }).run().lastInsertRowid))).get()!);
}

const picks = checkoutLinesForDemo(sqlite, store.id, 6);
if (picks.length < 4) throw new Error("Need at least 4 stocked storefront variants.");
const supplier = db.select().from(opsSuppliers).all()[0];
const receiver = actor("RCV01", lko.id);
const supervisor = actor("SUP01", lko.id);
picks.forEach((variant, index) => {
  const bin = bins[index % bins.length];
  const grn = must("grn", createGrn(receiver, { supplierId: supplier.id, poId: null }));
  must("grn line", addGrnLine(receiver, { grnId: grn.id, variantId: variant.id, qtyReceived: 40 + index * 5, qtyDamaged: 0, qtyShort: 0, photoUrl: "" }));
  must("grn submit", submitGrn(receiver, grn.id));
  must("grn approve", approveGrn(supervisor, { grnId: grn.id, locationId: bin.id }));
});
// a second bin for the first item so pick lists split
const split = must("grn", createGrn(receiver, { supplierId: supplier.id, poId: null }));
must("grn line", addGrnLine(receiver, { grnId: split.id, variantId: picks[0].id, qtyReceived: 12, qtyDamaged: 0, qtyShort: 0, photoUrl: "" }));
must("grn submit", submitGrn(receiver, split.id));
must("grn approve", approveGrn(supervisor, { grnId: split.id, locationId: bins[bins.length - 1].id }));

const customerId = Number(db.insert(customers).values({ phone: "919000000001", name: "Demo Site Engineer", createdAt: nowIso() }).run().lastInsertRowid);
let seq = 0;
function place(lines: { variantId: number; qty: number }[], who: { name: string; area: string; pincode: string }, payment = "cod", paymentStatus = "pending"): number {
  seq += 1;
  let orderId = 0;
  db.transaction((tx) => {
    takeStock(store!.id, lines);
    const now = nowIso();
    orderId = Number(
      tx.insert(orders)
        .values({
          number: `DEMO${1000 + seq}`,
          publicToken: `demo-token-${seq}`,
          customerId,
          guestName: who.name,
          guestPhone: "9000000001",
          cityId: lko.cityId,
          storeId: store!.id,
          addressLine: "Plot 21, Site office, near water tank",
          area: who.area,
          pincode: who.pincode,
          status: "placed",
          paymentMethod: payment,
          paymentStatus,
          subtotalPaise: 0,
          totalPaise: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run().lastInsertRowid,
    );
    let total = 0;
    for (const line of lines) {
      const v = picks.find((pick) => pick.id === line.variantId)!;
      total += v.pricePaise * line.qty;
      tx.insert(orderItems).values({ orderId, variantId: v.id, name: v.label, sku: v.sku, qty: line.qty, unitPaise: v.pricePaise }).run();
    }
    tx.update(orders).set({ subtotalPaise: total, totalPaise: total }).where(eq(orders.id, orderId)).run();
    tx.insert(orderEvents).values({ orderId, status: "placed", note: payment, actor: who.name, createdAt: now }).run();
    opsAfterOrderPlaced(orderId);
  });
  return orderId;
}

const [a, b, c, d] = picks;
const orderPick = place([{ variantId: a.id, qty: 45 }, { variantId: b.id, qty: 4 }, { variantId: c.id, qty: 2 }], { name: "Verma Construction", area: "Gomti Nagar", pincode: "226010" });
const orderPack = place([{ variantId: b.id, qty: 6 }, { variantId: d.id, qty: 3 }], { name: "Rakesh Yadav", area: "Indira Nagar", pincode: "226016" });
const orderGone = place([{ variantId: c.id, qty: 5 }], { name: "Singh Builders", area: "Aliganj", pincode: "226024" });
place([{ variantId: d.id, qty: 2 }, { variantId: a.id, qty: 5 }], { name: "Mishra Interiors", area: "Hazratganj", pincode: "226001" });
place([{ variantId: b.id, qty: 1 }], { name: "Online Customer", area: "Mahanagar", pincode: "226006" }, "razorpay", "pending");

const picker = actor("PCK01", lko.id);
const packer = actor("PKR01", lko.id);
const dispatcher = actor("DSP01", lko.id);

function pickAll(listId: number, skipFirst = false) {
  const list = getPickList(listId)!;
  list.lines.forEach((line, index) => {
    if (skipFirst && index === 0) return;
    must("pick", confirmPick(picker, { lineId: line.id, binCode: line.locationCode, scanCode: "", manual: true, qty: line.qtyRequired }));
  });
}

const packList = must("picklist", createPickList(picker, { orderIds: [orderPack, orderGone] }));
pickAll(packList.id);
const fulfilments = sqlite.prepare("SELECT id, order_id as orderId FROM ops_fulfilments WHERE pick_list_id = ?").all(packList.id) as { id: number; orderId: number }[];
for (const f of fulfilments) must("pack", packOrder(packer, { fulfilmentId: f.id, weightKg: f.orderId === orderPack ? "312.5" : "250", photoUrl: "", packages: f.orderId === orderPack ? 3 : 5, shortAck: true }));
const gone = fulfilments.find((f) => f.orderId === orderGone)!;
must("dispatch", dispatchOrders(dispatcher, { fulfilmentIds: [gone.id], driverName: "Suresh Kumar", driverPhone: "9876500011", vehicleNo: "UP32 KT 4471" }));

const pickNow = must("picklist", createPickList(picker, { orderIds: [orderPick] }));
const firstLines = getPickList(pickNow.id)!.lines;
must("pick", confirmPick(picker, { lineId: firstLines[1].id, binCode: firstLines[1].locationCode, scanCode: "", manual: true, qty: firstLines[1].qtyRequired }));

// Second city warehouse and transfers
const other = db.select().from(cities).all().find((city) => city.id !== lko.cityId);
if (other) {
  const code = `${other.slug.slice(0, 3).toUpperCase()}-WH1`;
  const whId = Number(db.insert(opsWarehouses).values({ cityId: other.id, code, name: `${other.name} Warehouse`, address: other.name, active: true }).run().lastInsertRowid);
  const rack = Number(db.insert(opsLocations).values({ warehouseId: whId, parentId: null, kind: "rack", code: "R-A", name: "Rack A", sortKey: 10, active: true }).run().lastInsertRowid);
  db.insert(opsLocations).values({ warehouseId: whId, parentId: rack, kind: "bin", code: "A-01", name: "Bin A-01", sortKey: 11, active: true }).run();
  const staffId = Number(db.insert(opsStaff).values({ code: "KRCV01", name: `${other.name} Receiver`, role: "receiver", pinHash: hashPassword("7777"), active: true, failedAttempts: 0, createdAt: nowIso() }).run().lastInsertRowid);
  db.insert(opsStaffWarehouses).values({ staffId, warehouseId: whId }).run();
  let otherStore = db.select().from(stores).where(eq(stores.cityId, other.id)).get();
  if (!otherStore) {
    const otherStoreId = Number(
      db.insert(stores).values({ cityId: other.id, name: `${other.name} Store`, slug: `${other.slug}-wh`, enabled: true }).run().lastInsertRowid,
    );
    otherStore = db.select().from(stores).where(eq(stores.id, otherStoreId)).get();
  }
  if (!otherStore) throw new Error(`No store for ${other.name}.`);
  must("link other", updateWarehouseFulfilment(manager, { warehouseId: whId, storeId: otherStore.id }));
  const sender = actor("SUP01", lko.id);
  const moving = must("transfer", createTransfer(sender, { toWarehouseId: whId, note: `${other.name} launch stock` }));
  const binOf = (variantId: number) => sqlite.prepare("SELECT s.location_id as id FROM ops_stock s JOIN ops_locations l ON l.id = s.location_id WHERE l.warehouse_id = ? AND s.variant_id = ? AND s.on_hand > 0 ORDER BY l.sort_key LIMIT 1").get(lko.id, variantId) as { id: number };
  must("line", addTransferLine(sender, { transferId: moving.id, variantId: d.id, qty: 8, fromLocationId: binOf(d.id).id }));
  must("line", addTransferLine(sender, { transferId: moving.id, variantId: picks[4]?.id ?? c.id, qty: 6, fromLocationId: binOf(picks[4]?.id ?? c.id).id }));
  must("send", dispatchTransfer(sender, { transferId: moving.id, vehicleNo: "UP32 MT 9001", driverName: "Ramesh" }));
  const draft = must("transfer", createTransfer(sender, { toWarehouseId: whId, note: "Weekly top-up" }));
  must("line", addTransferLine(sender, { transferId: draft.id, variantId: a.id, qty: 5, fromLocationId: binOf(a.id).id }));
  console.info(`Second warehouse: ${code} (${other.name}). Receiver KRCV01 PIN 7777.`);
}

console.info("Ops phase 2 demo ready.");
console.info(`Database file: ${databaseFile()}`);
console.info("LKO-WH1 linked to the Lucknow dark store. GRNs add to that store's website inventory.");

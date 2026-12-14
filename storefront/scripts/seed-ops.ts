/**
 * Demo warehouse seed. Run by hand from storefront/:
 *   npm run seed:ops
 *
 * Refuses ENV=production and ENV=staging. Do not point DATABASE_URL at a live database.
 * Demo PINs below are for the touchscreen kiosk only. They are not production secrets.
 *
 *   RCV01  Receiver    1111
 *   PCK01  Picker      2222
 *   PKR01  Packer      3333
 *   DSP01  Dispatcher  4444
 *   SUP01  Supervisor  5555
 *   MGR01  Manager     6666
 */
import { eq } from "drizzle-orm";
import { hashPassword } from "../src/lib/passwords";
import { bootstrap } from "../src/lib/bootstrap";
import { databaseFile, getDb, getSqlite, nowIso } from "../src/lib/db";
import { cities, opsLocations, opsPurchaseOrderLines, opsPurchaseOrders, opsStaff, opsStaffWarehouses, opsSuppliers, opsWarehouses } from "../src/lib/db/schema";

const DEMO: { code: string; name: string; role: string; pin: string }[] = [
  { code: "RCV01", name: "Raju Receiver", role: "receiver", pin: "1111" },
  { code: "PCK01", name: "Pooja Picker", role: "picker", pin: "2222" },
  { code: "PKR01", name: "Amit Packer", role: "packer", pin: "3333" },
  { code: "DSP01", name: "Deepak Dispatcher", role: "dispatcher", pin: "4444" },
  { code: "SUP01", name: "Sunita Supervisor", role: "supervisor", pin: "5555" },
  { code: "MGR01", name: "Manoj Manager", role: "manager", pin: "6666" },
];

const env = (process.env.ENV || "development").toLowerCase();
if (env === "production" || env === "staging") {
  console.error("Refusing to seed warehouse demo data when ENV is production or staging.");
  process.exit(1);
}

bootstrap();
const db = getDb();
const existing = db.select().from(opsWarehouses).where(eq(opsWarehouses.code, "LKO-WH1")).get();
if (existing) {
  console.info(`Ops demo already seeded in ${databaseFile()} (warehouse LKO-WH1).`);
  process.exit(0);
}

const city = db.select().from(cities).where(eq(cities.slug, "lucknow")).get();
if (!city) {
  console.error("Lucknow city is missing. Start the storefront once so cities exist, then re-run.");
  process.exit(1);
}

const createdAt = nowIso();
const warehouse = db
  .insert(opsWarehouses)
  .values({
    cityId: city.id,
    code: "LKO-WH1",
    name: "Lucknow Warehouse",
    address: "Gomti Nagar, Lucknow, Uttar Pradesh 226010",
    active: true,
  })
  .run();
const warehouseId = Number(warehouse.lastInsertRowid);

const racks = [
  { code: "R-A", name: "Rack A Cement", sortKey: 10, bins: [
    { code: "A-01", name: "Bin A-01", sortKey: 11 },
    { code: "A-02", name: "Bin A-02", sortKey: 12 },
  ] },
  { code: "R-B", name: "Rack B Steel", sortKey: 20, bins: [
    { code: "B-01", name: "Bin B-01", sortKey: 21 },
  ] },
];

for (const rack of racks) {
  const inserted = db
    .insert(opsLocations)
    .values({ warehouseId, parentId: null, kind: "rack", code: rack.code, name: rack.name, sortKey: rack.sortKey, active: true })
    .run();
  const parentId = Number(inserted.lastInsertRowid);
  for (const bin of rack.bins) {
    db.insert(opsLocations)
      .values({ warehouseId, parentId, kind: "bin", code: bin.code, name: bin.name, sortKey: bin.sortKey, active: true })
      .run();
  }
}

for (const person of DEMO) {
  const inserted = db
    .insert(opsStaff)
    .values({
      code: person.code,
      name: person.name,
      role: person.role,
      pinHash: hashPassword(person.pin),
      active: true,
      failedAttempts: 0,
      createdAt,
    })
    .run();
  db.insert(opsStaffWarehouses).values({ staffId: Number(inserted.lastInsertRowid), warehouseId }).run();
}

const ultra = db
  .insert(opsSuppliers)
  .values({ name: "Ultratech Supply Lucknow", phone: "919800011122", gstin: "", cityId: city.id, active: true })
  .run();
db.insert(opsSuppliers)
  .values({ name: "Shyam Steel Yard", phone: "919800011133", gstin: "", cityId: city.id, active: true })
  .run();

const variant = getSqlite()
  .prepare(
    `SELECT v.id as id, p.name as name
     FROM variants v JOIN products p ON p.id = v.product_id
     WHERE v.enabled = 1 AND p.enabled = 1 AND p.listing != 'custom'
     ORDER BY CASE WHEN p.name LIKE '%cement%' THEN 0 ELSE 1 END, v.id
     LIMIT 1`,
  )
  .get() as { id: number; name: string } | undefined;

if (variant) {
  const po = db
    .insert(opsPurchaseOrders)
    .values({
      number: "PO-1001",
      warehouseId,
      supplierId: Number(ultra.lastInsertRowid),
      status: "open",
      note: "Demo open PO",
      createdAt,
    })
    .run();
  db.insert(opsPurchaseOrderLines)
    .values({ poId: Number(po.lastInsertRowid), variantId: variant.id, qtyOrdered: 40, qtyReceived: 0 })
    .run();
}

console.info(`Ops demo warehouse ready.`);
console.info(`Database file: ${databaseFile()}`);
console.info(`Warehouse: LKO-WH1 Lucknow Warehouse`);
console.info(`Demo staff PINs (not for production):`);
for (const person of DEMO) console.info(`  ${person.code}  ${person.role.padEnd(12)} ${person.pin}`);
if (variant) console.info(`Open PO-1001 for ${variant.name}`);

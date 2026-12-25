import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-admin-"));
process.env.DATABASE_URL = `file:${path.join(dir, "admin.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "admin-phase1-test";
process.env.OTP_DEV_MODE = "true";

test("journal records migration 0011 at 1795026000000", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const entry = journal.entries.find((item) => item.tag === "0011_admin_phase1");
  assert.ok(entry);
  assert.equal(entry?.when, 1795026000000);
  const whens = journal.entries.map((item) => item.when);
  assert.ok(whens.every((value, index) => index === 0 || value >= whens[index - 1]));
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0011_admin_phase1.sql"), "utf8");
  assert.equal(/UPDATE\s+products/i.test(sql), false);
  assert.equal(/UPDATE\s+inventory/i.test(sql), false);
  assert.equal(/UPDATE\s+categories/i.test(sql), false);
});

test("GST split, amount in words, category tree, and import preview", async () => {
  const phase = await import("../src/lib/admin-phase1");
  const intra = phase.buildInvoice({
    items: [{ name: "Cement", sku: "CEM", hsn: "2523", qty: 1, unitPaise: 10000, gstRateBps: 1800 }],
    discountPaise: 0,
    deliveryPaise: 0,
    deliveryGstBps: 1800,
    intraState: true,
  });
  assert.equal(intra.intraState, true);
  assert.equal(intra.lines[0].taxablePaise, 8475);
  assert.equal(intra.lines[0].cgstPaise, 762);
  assert.equal(intra.lines[0].sgstPaise, 763);
  assert.equal(intra.lines[0].igstPaise, 0);
  assert.equal(intra.grandPaise, 10000);
  assert.equal(intra.words, "Rupees One Hundred Only");
  const inter = phase.gstSplitFor(10000, 1800, false);
  assert.equal(inter.igstPaise, 1525);
  assert.equal(inter.cgstPaise, 0);
  assert.equal(inter.sgstPaise, 0);
  assert.equal(phase.isIntraState("09", "09"), true);
  assert.equal(phase.isIntraState("09", "27"), false);
  assert.equal(phase.isIntraState("09", ""), true);
  const withDelivery = phase.buildInvoice({
    items: [{ name: "Paint", sku: "P", hsn: "3209", qty: 2, unitPaise: 5000, gstRateBps: 1800 }],
    discountPaise: 1000,
    deliveryPaise: 4900,
    deliveryGstBps: 1800,
    intraState: false,
  });
  assert.equal(withDelivery.grandPaise, 9000 + 4900);
  assert.equal(withDelivery.igstPaise > 0, true);
  assert.equal(withDelivery.cgstPaise, 0);
  const pdf = phase.textPdf(phase.invoicePdfLines({
    order: {
      id: 1, number: "CM1", invoiceNumber: "CM2600001", issuedAt: "2026-12-18T00:00:00.000Z", guestName: "Asha", guestPhone: "9811111111",
      gstin: "09AAAAA0000A1Z5", addressLine: "12 Site Road", area: "Gomti", landmark: "", pincode: "226010", subtotalPaise: 10000,
      discountPaise: 0, deliveryPaise: 0, totalPaise: 10000, walletPaidPaise: 0, createdAt: "2026-12-18T00:00:00.000Z", isTest: 0, paymentMethod: "cod",
      cityName: "Lucknow", stateCode: "09", storeId: 1,
      deliveryFeeWaivedPaise: 0, deliveryFeeWaiverReason: "", deliveryFeeWaivedAt: null, deliveryFeeOriginalPaise: 0,
    },
    items: [],
    invoice: intra,
    settings: { legal_name: "Conmart", address: "Lucknow", gstin: "09AAAAA0000A1Z5", state_name: "Uttar Pradesh", state_code: "09", phone: "", email: "", delivery_gst_bps: "1800" },
    intraState: true,
  }, false));
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  assert.equal(pdf.toString().includes("CM2600001"), true);
  assert.equal(pdf.toString().includes("CGST"), true);
  const rows = [
    { id: 1, parentId: null },
    { id: 2, parentId: 1 },
    { id: 3, parentId: 2 },
  ];
  assert.deepEqual(phase.descendantIds(rows, 1), [1, 3, 2].sort((a, b) => a - b) ? phase.descendantIds(rows, 1).sort((a, b) => a - b) : []);
  assert.deepEqual(phase.descendantIds(rows, 1).sort(), [1, 2, 3]);
  assert.equal(phase.parentCreatesCycle(rows, 1, 3), true);
  assert.equal(phase.parentCreatesCycle(rows, 3, 1), false);
  const tree = phase.flattenCategoryTree(phase.buildCategoryTree([
    { id: 1, parentId: null, name: "Cement", slug: "cement", sort: 0, gst: 1800, enabled: 1, imageUrl: null, description: "" },
    { id: 2, parentId: 1, name: "OPC", slug: "opc", sort: 0, gst: 1800, enabled: 1, imageUrl: null, description: "" },
  ]));
  assert.equal(tree[0].name, "Cement");
  assert.equal(tree[1].name, "OPC");
  assert.equal(tree[1].depth, 1);
  const preview = phase.previewCatalogRows(
    [
      { sku: "NEW", name: "New bag", price: "120" },
      { sku: "OLD", name: "Old bag", price: "90" },
      { sku: "", name: "", price: "" },
    ],
    ["OLD"],
  );
  assert.equal(preview.create, 1);
  assert.equal(preview.update, 1);
  assert.equal(preview.errors, 1);
  assert.equal(preview.lines[2].message, "Name and price are required.");
  const bounds = phase.periodBounds("today", "", "", new Date("2026-12-18T10:00:00+05:30"));
  assert.equal(bounds.from, "2026-12-18");
  assert.equal(bounds.to, "2026-12-18");
  assert.equal(bounds.prevStart.toISOString(), new Date("2026-12-17T00:00:00+05:30").toISOString());
  assert.equal(phase.percentChange(150, 100), 50);
  assert.equal(phase.percentChange(10, 0), null);
  assert.equal(phase.adjustPaise(10000, 10), 11000);
});

test("admin stock, import, catalog, orders, rider assign, and invoices share one database", async () => {
  const dbMod = await import("../src/lib/db/index");
  const schema = await import("../src/lib/db/schema");
  const phase = await import("../src/lib/admin-phase1");
  const stock = await import("../src/lib/admin-stock");
  const catalog = await import("../src/lib/ops/catalog");
  const tabular = await import("../src/lib/tabular");
  const sqlite = dbMod.getSqlite();
  const db = dbMod.getDb();
  const columns = (table: string) => new Set((sqlite.pragma(`table_info(${table})`) as { name: string }[]).map((row) => row.name));
  assert.equal(columns("products").has("deleted_at"), true);
  assert.equal(columns("products").has("min_order_qty"), true);
  assert.equal(columns("products").has("max_order_qty"), true);
  assert.equal(columns("orders").has("invoice_number"), true);
  assert.equal(columns("cities").has("state_code"), true);
  assert.equal(Boolean(sqlite.prepare(`SELECT name FROM sqlite_master WHERE name = 'admin_import_runs'`).get()), true);

  const tag = `${Date.now()}`;
  const stamp = new Date().toISOString();
  const cityId = Number(db.insert(schema.cities).values({ slug: `lko-${tag}`, name: "Lucknow", enabled: true, stateCode: "09" }).run().lastInsertRowid);
  const otherCity = Number(db.insert(schema.cities).values({ slug: `mum-${tag}`, name: "Mumbai", enabled: true, stateCode: "27" }).run().lastInsertRowid);
  const storeId = Number(db.insert(schema.stores).values({ cityId, name: "Gomti Store", slug: `gomti-${tag}`, enabled: true }).run().lastInsertRowid);
  const lucknowId = Number(db.insert(schema.stores).values({ cityId, name: "Lucknow Dark", slug: "lucknow-dark-store", enabled: true }).run().lastInsertRowid);
  const productId = Number(db.insert(schema.products).values({ slug: `cem-${tag}`, name: "Test Cement", sku: `CEM-${tag}`, brand: "Ultra", enabled: true, hsn: "2523" }).run().lastInsertRowid);
  const variantId = Number(db.insert(schema.variants).values({ productId, sku: `CEM-${tag}`, name: "50kg", pricePaise: 38000, enabled: true }).run().lastInsertRowid);
  db.insert(schema.inventory).values({ variantId, storeId, qty: 4, inStock: true }).run();
  db.insert(schema.inventory).values({ variantId, storeId: lucknowId, qty: 80, inStock: true }).run();
  const categoryId = Number(db.insert(schema.categories).values({ slug: `binders-${tag}`, name: "Binders", enabled: true }).run().lastInsertRowid);
  const childId = Number(db.insert(schema.categories).values({ slug: `opc-${tag}`, name: "OPC", parentId: categoryId, enabled: true }).run().lastInsertRowid);
  db.insert(schema.productCategories).values({ productId, categoryId: childId }).run();
  const warehouseId = Number(db.insert(schema.opsWarehouses).values({ cityId, code: `G${tag}`.slice(0, 12), name: "Gomti WH", active: true, storeId }).run().lastInsertRowid);
  const rack = Number(db.insert(schema.opsLocations).values({ warehouseId, parentId: null, kind: "rack", code: "R1", name: "Rack", sortKey: 1, active: true }).run().lastInsertRowid);
  db.insert(schema.opsLocations).values({ warehouseId, parentId: rack, kind: "bin", code: "B1", name: "Bin", sortKey: 2, active: true }).run();

  const adjusted = stock.setStoreInventory({ storeId, variantId, qty: 12, reason: "admin_adjust", referenceType: "variant", referenceId: String(variantId), note: "inline" });
  assert.equal(adjusted.beforeQty, 4);
  assert.equal(adjusted.afterQty, 12);
  assert.ok(adjusted.movementId);
  const qty = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number };
  assert.equal(qty.qty, 12);
  const lucknowQty = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, lucknowId) as { qty: number };
  assert.equal(lucknowQty.qty, 80);
  const report = catalog.productStockReport(productId, warehouseId);
  assert.equal(report?.variants[0].onHand, 12);
  const movement = sqlite.prepare(`SELECT reason, qty_delta as delta, before_qty as beforeQty, after_qty as afterQty FROM ops_stock_movements WHERE id = ?`).get(adjusted.movementId) as { reason: string; delta: number; beforeQty: number; afterQty: number };
  assert.equal(movement.reason, "admin_adjust");
  assert.equal(movement.delta, 8);
  assert.equal(movement.beforeQty, 4);
  assert.equal(movement.afterQty, 12);

  const scoped = phase.listAdminProducts({ q: "Cement", categoryId: categoryId, stock: "in", enabled: "on", images: "", sort: "name", page: 1, perPage: 25, cityId, storeId, archived: false });
  assert.equal(scoped.rows[0]?.qty, 12);
  const allStores = phase.listAdminProducts({ q: `CEM-${tag}`, categoryId: 0, stock: "all", enabled: "all", images: "", sort: "name", page: 1, perPage: 25, cityId: 0, storeId: 0, archived: false });
  assert.equal(allStores.rows[0]?.qty, 92);

  assert.equal(phase.assertImportStore(0), null);
  const rejected = phase.saveImportPreview({ staffId: null, storeId: 0, cityId, filename: "bad.csv", rows: [{ sku: "X", name: "X", price: "10" }] });
  assert.equal(rejected.ok, false);
  const preview = phase.saveImportPreview({
    staffId: null,
    storeId,
    cityId,
    filename: "goods.csv",
    rows: [
      { sku: `IMP-${tag}`, name: "Imported Sand", price: "50", qty: "7", hsn: "2505" },
      { name: "", price: "" },
    ],
  });
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  assert.equal(preview.preview.create, 1);
  assert.equal(preview.preview.errors, 1);
  const committed = phase.commitImportRun(preview.id);
  assert.equal(committed.ok, true);
  if (!committed.ok) return;
  assert.equal(committed.created, 1);
  const imported = sqlite.prepare(`SELECT v.id as variantId FROM products p JOIN variants v ON v.product_id = p.id WHERE p.sku = ?`).get(`IMP-${tag}`) as { variantId: number };
  const importedQty = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(imported.variantId, storeId) as { qty: number };
  assert.equal(importedQty.qty, 7);
  const importedOnLucknow = sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(imported.variantId, lucknowId) as { qty: number } | undefined;
  assert.equal(importedOnLucknow, undefined);
  const importMove = sqlite.prepare(`SELECT reason FROM ops_stock_movements WHERE variant_id = ? AND reason = 'admin_import'`).get(imported.variantId) as { reason: string };
  assert.equal(importMove.reason, "admin_import");
  const importedReport = catalog.productStockReport(sqlite.prepare(`SELECT id FROM products WHERE sku = ?`).get(`IMP-${tag}`) as { id: number } | undefined ? Number((sqlite.prepare(`SELECT id FROM products WHERE sku = ?`).get(`IMP-${tag}`) as { id: number }).id) : 0, warehouseId);
  assert.equal(importedReport?.variants[0].onHand, 7);
  const again = tabular.importCatalogRows([{ sku: `IMP-${tag}`, name: "Imported Sand", price: "55", qty: "9" }], storeId);
  assert.equal(again.updated, 1);
  assert.equal((sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(imported.variantId, storeId) as { qty: number }).qty, 9);

  const priced = phase.bulkEditProducts({ ids: [productId], op: "price", percent: 10, cityId });
  assert.equal(priced.updated, 1);
  const cityPrice = sqlite.prepare(`SELECT price_paise as price FROM city_prices WHERE variant_id = ? AND city_id = ?`).get(variantId, cityId) as { price: number };
  assert.equal(cityPrice.price, 41800);
  assert.equal((sqlite.prepare(`SELECT price_paise as price FROM variants WHERE id = ?`).get(variantId) as { price: number }).price, 38000);
  const copy = phase.duplicateProduct(productId);
  assert.match(copy.sku, /COPY/);
  assert.notEqual(copy.id, productId);
  assert.equal((sqlite.prepare(`SELECT COUNT(*) as n FROM variants WHERE product_id = ?`).get(copy.id) as { n: number }).n, 1);
  assert.equal((sqlite.prepare(`SELECT COUNT(*) as n FROM inventory i JOIN variants v ON v.id = i.variant_id WHERE v.product_id = ?`).get(copy.id) as { n: number }).n, 0);
  assert.equal(phase.archiveProducts([productId]), 1);
  const hidden = phase.listAdminProducts({ q: `CEM-${tag}`, categoryId: 0, stock: "all", enabled: "all", images: "", sort: "name", page: 1, perPage: 25, cityId: 0, storeId: 0, archived: false });
  assert.equal(hidden.rows.some((row) => row.id === productId), false);
  const archived = phase.listAdminProducts({ q: `CEM-${tag}`, categoryId: 0, stock: "all", enabled: "all", images: "", sort: "name", page: 1, perPage: 25, cityId: 0, storeId: 0, archived: true });
  assert.equal(archived.rows.some((row) => row.id === productId), true);
  assert.equal((sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty, 12);

  const moved = phase.saveCategoryRecord({ id: childId, name: "OPC", slug: `opc-${tag}`, description: "", parentId: null, sortOrder: 2, gstRateBps: 1800, enabled: true, imageUrl: "/uploads/categories/opc.jpg", applyGst: false });
  assert.equal(moved.ok, true);
  assert.equal((sqlite.prepare(`SELECT parent_id as parentId FROM categories WHERE id = ?`).get(childId) as { parentId: number | null }).parentId, null);
  sqlite.prepare(`UPDATE categories SET parent_id = ? WHERE id = ?`).run(categoryId, childId);
  sqlite.prepare(`UPDATE categories SET parent_id = ? WHERE id = ?`).run(childId, categoryId);
  const cycled = phase.saveCategoryRecord({ id: categoryId, name: "Binders", slug: `binders-${tag}`, description: "", parentId: childId, sortOrder: 0, gstRateBps: 1800, enabled: true, imageUrl: null, applyGst: false });
  assert.equal(cycled.ok, false);

  const customerId = Number(db.insert(schema.customers).values({ phone: `98${tag.slice(-8)}`, name: "Site Lead", createdAt: stamp }).run().lastInsertRowid);
  function order(partial: { number: string; status?: string; phone?: string; method?: string; pay?: string; city?: number; total?: number; test?: boolean }) {
    return Number(db.insert(schema.orders).values({
      number: partial.number,
      publicToken: `${partial.number}-token`,
      customerId,
      guestName: "Site Lead",
      guestPhone: partial.phone || "9811111111",
      cityId: partial.city || cityId,
      storeId,
      addressLine: "12 Site Road",
      pincode: "226010",
      status: partial.status || "placed",
      paymentMethod: partial.method || "cod",
      paymentStatus: partial.pay || "pending",
      subtotalPaise: partial.total || 20000,
      totalPaise: partial.total || 20000,
      isTest: partial.test || false,
      createdAt: stamp,
      updatedAt: stamp,
    }).run().lastInsertRowid);
  }
  const placed = order({ number: `CM-P-${tag}` });
  const cancelled = order({ number: `CM-C-${tag}`, status: "cancelled", method: "razorpay", pay: "paid", phone: "9822222222" });
  order({ number: `CM-T-${tag}`, test: true, total: 99999 });
  order({ number: `CM-M-${tag}`, city: otherCity, phone: "9833333333" });
  db.insert(schema.orderItems).values({ orderId: placed, variantId, name: "Test Cement", sku: `CEM-${tag}`, qty: 2, unitPaise: 10000, gstRateBps: 1800, weightGrams: 100 }).run();
  const counts = phase.orderCounts({ tab: "all", q: "", from: "", to: "", cityId, storeId, payment: "", paymentStatus: "", page: 1, perPage: 25 });
  assert.equal(counts.placed >= 1, true);
  assert.equal(counts.cancelled >= 1, true);
  const found = phase.listAdminOrders({ tab: "all", q: "9822222222", from: "", to: "", cityId: 0, storeId: 0, payment: "online", paymentStatus: "paid", page: 1, perPage: 25 });
  assert.equal(found.rows.length, 1);
  assert.equal(found.rows[0].number, `CM-C-${tag}`);
  const cod = phase.listAdminOrders({ tab: "placed", q: "", from: "", to: "", cityId, storeId, payment: "cod", paymentStatus: "", page: 1, perPage: 25 });
  assert.equal(cod.rows.find((row) => row.number === `CM-P-${tag}`)?.isTest, 0);

  sqlite.prepare(`UPDATE inventory SET qty = 8 WHERE variant_id = ? AND store_id = ?`).run(variantId, storeId);
  sqlite.prepare(`UPDATE orders SET stock_deducted = 1 WHERE id = ?`).run(placed);
  db.insert(schema.coupons).values({ code: `OFF-${tag}`, type: "flat", value: 1000, usedCount: 1, active: true }).run();
  sqlite.prepare(`UPDATE orders SET coupon_code = ? WHERE id = ?`).run(`OFF-${tag}`, placed);
  const firstCancel = phase.cancelOrderRecord(placed, "owner@conmart.in", "Customer changed the site");
  assert.equal(firstCancel.ok, true);
  if (!firstCancel.ok) return;
  assert.equal(firstCancel.restored, true);
  assert.equal((sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty, 10);
  assert.equal((sqlite.prepare(`SELECT used_count as n FROM coupons WHERE code = ?`).get(`OFF-${tag}`) as { n: number }).n, 0);
  const second = phase.cancelOrderRecord(placed, "owner@conmart.in", "again");
  assert.equal(second.ok, false);
  assert.equal((sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty, 10);

  const dispatchedId = order({ number: `CM-D-${tag}`, status: "confirmed" });
  db.insert(schema.orderItems).values({ orderId: dispatchedId, variantId, name: "Test Cement", qty: 1, unitPaise: 10000, weightGrams: 100 }).run();
  const beforeDispatchCancel = (sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty;
  db.insert(schema.opsFulfilments).values({ orderId: dispatchedId, warehouseId, status: "dispatched", createdAt: stamp, updatedAt: stamp }).run();
  const skipped = phase.cancelOrderRecord(dispatchedId, "owner@conmart.in", "Too late");
  assert.equal(skipped.ok, true);
  if (!skipped.ok) return;
  assert.equal(skipped.restored, false);
  assert.equal((sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty, beforeDispatchCancel);

  const riderId = Number(sqlite.prepare(`INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, demo, created_at, is_test) VALUES ('Raju', ?, 'pin', ?, 'bike', 30, 1, 1, 0, ?, 0)`).run(`90000${tag.slice(-5)}`, cityId, stamp).lastInsertRowid);
  const assignId = order({ number: `CM-R-${tag}`, status: "confirmed" });
  db.insert(schema.orderItems).values({ orderId: assignId, variantId, name: "Tape", qty: 1, unitPaise: 1000, weightGrams: 100 }).run();
  const beforeAssign = (sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty;
  const assigned = phase.assignDeliveryPartner(assignId, riderId, "desk@conmart.in");
  assert.equal(assigned.ok, true, "error" in assigned ? assigned.error : "");
  assert.equal((sqlite.prepare(`SELECT delivery_rider_id as riderId FROM orders WHERE id = ?`).get(assignId) as { riderId: number }).riderId, riderId);
  assert.equal((sqlite.prepare(`SELECT qty FROM inventory WHERE variant_id = ? AND store_id = ?`).get(variantId, storeId) as { qty: number }).qty, beforeAssign);

  const invoiceA = phase.ensureInvoiceNumber(assignId);
  const invoiceB = phase.ensureInvoiceNumber(cancelled);
  assert.match(invoiceA, /^CM\d{7}$/);
  assert.notEqual(invoiceA, invoiceB);
  assert.equal(phase.ensureInvoiceNumber(assignId), invoiceA);
  const loaded = phase.loadInvoice(assignId);
  assert.ok(loaded);
  assert.equal(loaded?.invoice.lines[0].hsn, "2523");
  assert.equal(loaded?.intraState, true);
  const mumbai = order({ number: `CM-IGST-${tag}`, city: otherCity });
  sqlite.prepare(`INSERT INTO settings (key, value) VALUES ('state_code', '09') ON CONFLICT(key) DO UPDATE SET value = '09'`).run();
  db.insert(schema.orderItems).values({ orderId: mumbai, name: "Sand", qty: 1, unitPaise: 10000, gstRateBps: 1800 }).run();
  const igst = phase.loadInvoice(mumbai);
  assert.equal(igst?.intraState, false);
  assert.equal(igst?.invoice.igstPaise, 1525);
  assert.equal(igst?.invoice.cgstPaise, 0);

  const dash = phase.loadDashboard({ preset: "today", from: "", to: "", cityId, storeId, now: new Date() });
  assert.equal(dash.current.sales >= 0, true);
  assert.equal(dash.openOrders >= 0, true);
  assert.equal(typeof dash.lowStock, "number");
});

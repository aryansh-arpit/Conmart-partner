import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { canAdvanceTask, cashInHand, commissionPaise, couponDecision, deliveryCharge, incentiveForDeliveries, maintenanceFrom, parsePincodeImport, payoutDue, pickupAllowed, rankAutoAssign, resolveCms, resolvePaymentFlags, sellerLegal, summarizeGst, triggerMatches, whatsappHref } from "../src/lib/phase23";
import { deliveryFee } from "../src/lib/pricing";
import { can } from "../src/lib/permissions";

const city = {
  minOrderPaise: 0,
  deliveryBasePaise: 4900,
  freeDeliveryAbovePaise: null as number | null,
  perKmPaise: 1000,
  includedKm: 5,
  perKgPaise: 0,
  surgePercent: 0,
};

test("journal records migration 0012 at 1795027000000 and does not rewrite live rows", () => {
  const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const entry = journal.entries.find((item) => item.tag === "0012_admin_phase2_3");
  assert.equal(entry?.when, 1795027000000);
  const whens = journal.entries.map((item) => item.when);
  assert.ok(whens.every((value, index) => index === 0 || value >= whens[index - 1]));
  const sql = fs.readFileSync(path.join(process.cwd(), "drizzle/0012_admin_phase2_3.sql"), "utf8").replace(/--.*$/gm, "");
  assert.equal(/UPDATE\s+`?(products|categories|inventory|banners|orders)`?/i.test(sql), false);
  assert.equal(/DELETE\s+FROM/i.test(sql), false);
  assert.equal(sql.includes("customer_addresses"), true);
  assert.equal(sql.includes("auto_dispatch_rules"), true);
});

test("slabs, slots, coupons, incentives, dispatch ranking, GST, RBAC, and CMS stay pure", () => {
  assert.equal(deliveryCharge({ subtotalPaise: 80000, weightGrams: 1000, distanceKm: 8, city, slabs: [] }), null);
  const fallback = deliveryFee({ subtotalPaise: 80000, weightGrams: 1000, distanceKm: 8, city });
  assert.equal(deliveryCharge({ subtotalPaise: 80000, weightGrams: 1000, distanceKm: 8, city, slabs: [], slotFeePaise: 500 }), fallback + 500);
  assert.equal(
    deliveryCharge({
      subtotalPaise: 80000,
      weightGrams: 2000,
      distanceKm: 9,
      city,
      slabs: [
        { basis: "order_value", minValue: 0, maxValue: 100000, feePaise: 3000, enabled: true },
        { basis: "order_value", minValue: 50000, maxValue: 100000, feePaise: 1500, enabled: true },
        { basis: "distance", minValue: 0, maxValue: 20, feePaise: 700, enabled: true },
        { basis: "weight", minValue: 0, maxValue: 1000, feePaise: 999, enabled: true },
      ],
    }),
    1500 + 700,
  );
  assert.equal(deliveryCharge({ subtotalPaise: 200000, weightGrams: 0, distanceKm: 1, city: { ...city, freeDeliveryAbovePaise: 149900 }, slabs: [{ basis: "order_value", minValue: 0, maxValue: null, feePaise: 4000, enabled: true }] }), 0);

  const now = "2026-06-01T00:00:00.000Z";
  assert.equal(couponDecision({ active: true, cityId: null, orderCityId: 1, usageLimit: null, usedCount: 0, startsAt: "2026-07-01T00:00:00.000Z", endsAt: null, now, perCustomerLimit: null, customerUses: 0, hasCustomer: false }).ok, false);
  assert.equal(couponDecision({ active: true, cityId: null, orderCityId: 1, usageLimit: null, usedCount: 0, startsAt: null, endsAt: "2026-01-01T00:00:00.000Z", now, perCustomerLimit: null, customerUses: 0, hasCustomer: true }).ok, false);
  const limited = couponDecision({ active: true, cityId: null, orderCityId: 1, usageLimit: 10, usedCount: 1, startsAt: null, endsAt: null, now, perCustomerLimit: 1, customerUses: 1, hasCustomer: true });
  assert.equal(limited.ok, false);
  assert.equal(couponDecision({ active: true, cityId: null, orderCityId: 1, usageLimit: null, usedCount: 0, startsAt: "2026-01-01T00:00:00.000Z", endsAt: "2026-12-01T00:00:00.000Z", now, perCustomerLimit: 2, customerUses: 1, hasCustomer: true }).ok, true);

  const near = { id: 2, online: true, active: true, vehicleType: "bike", maxLoadKg: 30, lat: 26.85, lon: 80.95, activeOrders: 0 };
  const far = { ...near, id: 1, lat: 26.7, lon: 80.7 };
  const busy = { ...near, id: 3, activeOrders: 3 };
  const heavy = { ...near, id: 4, vehicleType: "tempo", maxLoadKg: 3000 };
  const ranked = rankAutoAssign({ loadKg: 10, pickup: { lat: 26.846, lon: 80.946 }, riders: [far, busy, near], maxRadiusKm: 15, maxActiveOrders: 3, matchVehicle: true });
  assert.equal(ranked?.id, 2);
  assert.equal(rankAutoAssign({ loadKg: 10, pickup: { lat: 26.846, lon: 80.946 }, riders: [far], maxRadiusKm: 1, maxActiveOrders: 3, matchVehicle: true }), null);
  assert.equal(rankAutoAssign({ loadKg: 80, pickup: null, riders: [near, heavy], maxRadiusKm: 20, maxActiveOrders: 2, matchVehicle: true })?.id, 4);
  assert.equal(triggerMatches("packing", "", "packed"), true);
  assert.equal(triggerMatches("placed", "", "confirmed"), false);
  assert.equal(canAdvanceTask("created", "picked_up", { proofPickup: true, proofDelivery: true }, { pickup: "", delivery: "" }).ok, false);
  assert.equal(canAdvanceTask("assigned", "picked_up", { proofPickup: true, proofDelivery: false }, { pickup: "photo", delivery: "" }).ok, true);
  assert.equal(canAdvanceTask("picked_up", "delivered", { proofPickup: false, proofDelivery: true }, { pickup: "", delivery: "" }).ok, false);
  assert.equal(pickupAllowed({ orderStatus: "confirmed", fulfilStatus: "picking", restrict: true, proofRequired: false, hasProof: false, next: "PICKED_UP" }).ok, false);
  assert.equal(pickupAllowed({ orderStatus: "confirmed", fulfilStatus: "packed", restrict: true, proofRequired: true, hasProof: false, next: "PICKED_UP" }).ok, false);

  const pay = incentiveForDeliveries({
    basePaise: 4000,
    deliveries: [
      { km: 12, at: "2026-06-01T13:30:00.000Z" },
      { km: 3, at: "2026-06-01T04:30:00.000Z" },
    ],
    rules: [
      { kind: "distance", enabled: true, threshold: 5, amountPaise: 200, perUnit: true, peakStart: "", peakEnd: "" },
      { kind: "time", enabled: true, threshold: 0, amountPaise: 1500, perUnit: false, peakStart: "18:00", peakEnd: "21:00" },
      { kind: "tier", enabled: true, threshold: 2, amountPaise: 5000, perUnit: false, peakStart: "", peakEnd: "" },
    ],
  });
  assert.equal(pay.base, 8000);
  assert.equal(pay.distance, 1400);
  assert.equal(pay.time, 1500);
  assert.equal(pay.tier, 5000);
  assert.equal(pay.total, 8000 + 1400 + 1500 + 5000);
  assert.equal(cashInHand([{ kind: "collected", amountPaise: 50000 }, { kind: "handover", amountPaise: 20000 }]), 30000);
  assert.equal(payoutDue(9000, 4000), 5000);
  assert.equal(commissionPaise(100000, 100), 1000);

  const parsed = parsePincodeImport([{ code: "226010", distance_km: "4.5", eta_minutes: "30", enabled: "1" }, { code: "12", distance_km: "1" }]);
  assert.equal(parsed.ok.length, 1);
  assert.equal(parsed.ok[0].distanceKm, 4.5);
  assert.equal(parsed.errors.length, 1);

  assert.equal(can("owner", "kaarigar.manage", ["dashboard"]), true);
  assert.equal(can("support", "customers.write"), true);
  assert.equal(can("support", "cities.manage"), false);
  assert.equal(can("store_manager", "orders.assign"), true);
  assert.equal(can("support", "orders.read", ["customers"]), false);
  assert.equal(can("support", "customers.read", ["customers"]), true);
  assert.equal(can("rider", "dashboard", []), false);

  const fallbackPage = resolveCms(null, { title: "Privacy policy", body: ["Hard coded."] });
  assert.equal(fallbackPage.fromDb, false);
  assert.equal(fallbackPage.paragraphs[0], "Hard coded.");
  const custom = resolveCms({ title: "Privacy", body: "First paragraph.\n\nSecond paragraph.", seoTitle: "SEO", metaDescription: "Meta" }, { title: "Privacy policy", body: ["Hard coded."] });
  assert.equal(custom.fromDb, true);
  assert.deepEqual(custom.paragraphs, ["First paragraph.", "Second paragraph."]);
  assert.equal(custom.seoTitle, "SEO");
  assert.equal(maintenanceFrom(undefined, "").on, false);
  assert.equal(maintenanceFrom("true", "Back at 6").message, "Back at 6");
  assert.deepEqual(resolvePaymentFlags(null, null), { cod: true, online: true });
  assert.deepEqual(resolvePaymentFlags({ cod: true, online: true }, { cod: false, online: true }), { cod: false, online: true });
  assert.equal(sellerLegal({ store: { gstin: "09STORE" }, city: { gstin: "09CITY", stateCode: "09" }, global: { legalName: "Conmart", gstin: "09GLOBAL", address: "Lucknow", stateCode: "09" } }).gstin, "09STORE");
  assert.equal(whatsappHref("9876543210", "Hello")?.startsWith("https://wa.me/9876543210?text="), true);
});

test("blocked customers, pincode import, slabs, tasks, COD, coupons, kaarigar, and GST use the database", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-p23-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "admin.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "phase23-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "phase23-secret";
  process.env.OTP_DEV_MODE = "true";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  const { prepareCheckout, loadCoupon } = await import("../src/lib/checkout");
  const data = await import("../src/lib/phase23-data");
  const hooks = await import("../src/lib/phase23-hooks");
  const { gstSplitFor } = await import("../src/lib/admin-phase1");
  bootstrap();
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const variant = sqlite.prepare("SELECT id, price_paise as price FROM variants WHERE price_paise BETWEEN 30000 AND 80000 LIMIT 1").get() as { id: number; price: number };
  sqlite.prepare("INSERT INTO customers (phone, email, name, blocked, created_at) VALUES ('919811111111', 'a@example.com', 'Asha', 1, '2026-01-01T00:00:00.000Z')").run();
  const customerId = Number(sqlite.prepare("SELECT id FROM customers WHERE phone = '919811111111'").get() && (sqlite.prepare("SELECT id FROM customers WHERE phone = '919811111111'").get() as { id: number }).id);
  sqlite.prepare("INSERT INTO carts (id, customer_id, updated_at) VALUES ('cart-p23', ?, '2026-06-01T00:00:00.000Z')").run(customerId);
  sqlite.prepare("INSERT INTO cart_items (cart_id, variant_id, qty) VALUES ('cart-p23', ?, 2)").run(variant.id);
  const blocked = prepareCheckout({ cartId: "cart-p23", pinRaw: "226010", couponCode: "", customerId });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.error, /blocked/i);

  const imported = data.importCityPincodes(city.id, "code,distance_km,eta_minutes,enabled\n226099,4,30,1\nbad,1,1,1\n");
  assert.equal(imported.imported, 1);
  assert.equal(imported.errors.length, 1);
  const pin = sqlite.prepare("SELECT distance_km as km, eta_minutes as eta, enabled FROM pincodes WHERE code = '226099'").get() as { km: number; eta: number; enabled: number };
  assert.equal(pin.km, 4);
  assert.equal(pin.eta, 30);
  assert.equal(pin.enabled, 1);

  data.saveFeeSlab({ cityId: city.id, basis: "order_value", minValue: 0, maxValue: null, feePaise: 2500, enabled: true });
  sqlite.prepare("UPDATE customers SET blocked = 0 WHERE id = ?").run(customerId);
  const open = prepareCheckout({ cartId: "cart-p23", pinRaw: "226010", couponCode: "", customerId });
  assert.equal(open.ok, true);
  if (open.ok) {
    const free = open.quote.subtotalPaise >= 149900;
    assert.equal(open.quote.deliveryPaise, free ? 0 : 2500);
  }
  const slot = sqlite.prepare("INSERT INTO delivery_slots (city_id, name, start_time, end_time, fee_paise, enabled, sort_order) VALUES (?, 'Morning', '09:00', '12:00', 800, 1, 0)").run(city.id);
  const withSlot = prepareCheckout({ cartId: "cart-p23", pinRaw: "226010", couponCode: "", customerId, slotId: Number(slot.lastInsertRowid) });
  if (open.ok && withSlot.ok && open.quote.deliveryPaise > 0) assert.equal(withSlot.quote.deliveryPaise, open.quote.deliveryPaise + 800);

  sqlite.prepare("INSERT INTO coupons (code, type, value, min_order_paise, active, used_count, per_customer_limit, starts_at, ends_at) VALUES ('ONCE', 'flat', 1000, 0, 1, 0, 1, '2020-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z')").run();
  assert.equal(loadCoupon("ONCE", city.id, customerId).coupon?.code, "ONCE");
  sqlite.prepare("INSERT INTO orders (number, public_token, customer_id, city_id, address_line, pincode, status, payment_method, coupon_code, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at) VALUES ('CM-ONCE', 'tok', ?, ?, '12 Site Road', '226010', 'delivered', 'cod', 'ONCE', 10000, 0, 0, 0, 10000, '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z')").run(customerId, city.id);
  assert.equal(loadCoupon("ONCE", city.id, customerId).error?.includes("already used"), true);

  const task = data.createDeliveryTask({ cityId: city.id, storeId: null, warehouseId: null, pickupAddress: "Godown 1, Lucknow", pickupContact: "Store", pickupPhone: "9811111111", dropAddress: "Site 12, Gomti Nagar", dropContact: "Asha", dropPhone: "9811111112", items: "Cement bags", qty: 4, valuePaise: 200000, instructions: "Call on arrival", loadKg: 200 });
  assert.equal(task.ok, true);
  if (task.ok) {
    assert.equal(data.setTaskStatus(task.id, "picked_up", {}).ok, false);
    data.saveAutoRule({ cityId: city.id, storeId: 0, enabled: false, triggerStatus: "confirmed", maxRadiusKm: 15, maxActiveOrders: 3, matchVehicle: true, assignmentMode: "direct_assign", proofPickup: true, proofDelivery: true, restrictPickup: true, requestTimeoutSec: 45 });
    assert.equal(data.setTaskStatus(task.id, "assigned", {}).ok, true);
    assert.equal(data.setTaskStatus(task.id, "picked_up", {}).ok, false);
    assert.equal(data.setTaskStatus(task.id, "picked_up", { pickup: "gate photo" }).ok, true);
    assert.equal(data.setTaskStatus(task.id, "delivered", { delivery: "site photo" }).ok, true);
  }
  assert.equal(data.runAutoDispatch(0, "test").ok, false);

  sqlite.prepare("INSERT INTO riders (name, phone, pin_hash, city_id, vehicle_type, max_load_kg, online, active, base_rate_paise, created_at) VALUES ('Ravi', '919800000001', 'x', ?, 'bike', 30, 1, 1, 4000, '2026-01-01T00:00:00.000Z')").run(city.id);
  const riderId = (sqlite.prepare("SELECT id FROM riders WHERE phone = '919800000001'").get() as { id: number }).id;
  const delivered = sqlite.prepare("INSERT INTO orders (number, public_token, customer_id, city_id, delivery_rider_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, assignment_distance_km, created_at, updated_at) VALUES ('CM-COD', 'tok2', ?, ?, ?, '12 Site Road', '226010', 'delivered', 'cod', 'paid', 50000, 0, 0, 0, 50000, 8, '2026-06-01T12:00:00.000Z', '2026-06-01T14:00:00.000Z')").run(customerId, city.id, riderId);
  hooks.recordDeliveredSideEffects(Number(delivered.lastInsertRowid));
  const rows = data.settlementRows(city.id);
  const ravi = rows.find((row) => row.id === riderId);
  assert.ok(ravi);
  assert.equal(ravi?.collected, 50000);
  assert.equal(ravi?.pendingCash, 50000);
  assert.equal(data.recordHandover(riderId, 20000, "evening drop", "owner").ok, true);
  assert.equal(data.settlementRows(city.id).find((row) => row.id === riderId)?.pendingCash, 30000);
  assert.equal(data.recordPartnerPayout(riderId, 1000, "UTR1", "owner").ok, true);

  sqlite.prepare("INSERT INTO kaarigar_partners (name, phone, city_id, code, discount_bps, commission_bps, active, created_at) VALUES ('Yusuf', '919822222222', ?, 'KAARI', 150, 100, 1, '2026-01-01T00:00:00.000Z')").run(city.id);
  const partnerOrder = sqlite.prepare("INSERT INTO orders (number, public_token, customer_id, city_id, address_line, pincode, status, payment_method, coupon_code, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at) VALUES ('CM-K', 'tok3', ?, ?, '12 Site Road', '226010', 'delivered', 'cod', 'KAARI', 100000, 0, 0, 0, 100000, '2026-06-02T00:00:00.000Z', '2026-06-02T00:00:00.000Z')").run(customerId, city.id);
  hooks.recordDeliveredSideEffects(Number(partnerOrder.lastInsertRowid));
  const partner = data.kaarigarRows().find((row) => row.code === "KAARI");
  assert.equal(Number(partner?.earned), 1000);
  assert.equal(data.recordKaarigarPayout(Number(partner?.id), 400, "week", "owner").ok, true);
  assert.equal(Number(data.kaarigarRows().find((row) => row.code === "KAARI")?.pending), 600);

  const product = sqlite.prepare("SELECT id, hsn FROM products WHERE hsn != '' LIMIT 1").get() as { id: number; hsn: string } | undefined;
  const hsn = product?.hsn || "2523";
  if (product) sqlite.prepare("UPDATE products SET hsn = ? WHERE id = ?").run(hsn, product.id);
  const gstOrder = sqlite.prepare("INSERT INTO orders (number, public_token, customer_id, city_id, address_line, pincode, status, payment_method, gstin, subtotal_paise, discount_paise, delivery_paise, tax_paise, total_paise, created_at, updated_at) VALUES ('CM-GST', 'tok4', ?, ?, '12 Site Road', '226010', 'delivered', 'cod', '', 10000, 0, 0, 0, 10000, '2026-06-03T00:00:00.000Z', '2026-06-03T00:00:00.000Z')").run(customerId, city.id);
  sqlite.prepare("INSERT INTO order_items (order_id, name, sku, qty, unit_paise, gst_rate_bps) VALUES (?, 'Cement', 'CEM', 1, 10000, 1800)").run(Number(gstOrder.lastInsertRowid));
  const report = data.gstReport({ from: "2026-06-03", to: "2026-06-03", cityId: city.id, storeId: 0 });
  const split = gstSplitFor(10000, 1800, true);
  const bucket = report.byRate.find((row) => row.key === "1800");
  assert.ok(bucket);
  assert.equal(bucket?.taxablePaise, split.taxablePaise);
  assert.equal(bucket?.cgstPaise, split.cgstPaise);
  assert.equal(bucket?.sgstPaise, split.sgstPaise);
  assert.equal(bucket?.igstPaise, 0);
  const sales = data.salesReport({ from: "2026-06-03", to: "2026-06-03", cityId: city.id, storeId: 0, payment: "cod" });
  assert.equal(sales.rows.some((row) => row.number === "CM-GST"), true);

  const owner = sqlite.prepare("SELECT id FROM staff WHERE role = 'owner' LIMIT 1").get() as { id: number };
  assert.equal(data.saveStaffAreas(owner.id, []).ok, false);
  assert.equal(summarizeGst([{ hsn: "2523", rateBps: 1800, ...split }]).byHsn[0].totalTaxPaise, split.cgstPaise + split.sgstPaise);
});

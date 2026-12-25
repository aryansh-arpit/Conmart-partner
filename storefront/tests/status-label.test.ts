import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-status-label-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "status-label-secret";
process.env.ADMIN_PASSWORD = "test-admin-password";

const STATUSES = [
  { status: "placed", deliveryStatus: "", label: "Placed" },
  { status: "confirmed", deliveryStatus: "", label: "Confirmed" },
  { status: "packed", deliveryStatus: "AT_WAREHOUSE", label: "Packed" },
  { status: "out_for_delivery", deliveryStatus: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { status: "delivered", deliveryStatus: "DELIVERED", label: "Delivered" },
  { status: "cancelled", deliveryStatus: "CANCELLED", label: "Cancelled" },
] as const;

test("late copy appears only for out_for_delivery after ETA", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { customerFacingEta, statusChipLabel, pincodeEtaMinutes } = await import("../src/lib/order-tracking");
  const { showsLateDeliveryCopy } = await import("../src/lib/order-display");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const minutes = pincodeEtaMinutes("226001", city.id) || 45;
  const before = Date.now();
  const after = before + (minutes + 30) * 60_000;
  const createdAt = new Date(before - 10 * 60_000).toISOString();

  for (const row of STATUSES) {
    const order = {
      status: row.status,
      deliveryStatus: row.deliveryStatus,
      createdAt,
      confirmedAt: createdAt,
      pincode: "226001",
      cityId: city.id,
    };
    const onTime = customerFacingEta(order, "en", before);
    const overdueClock = customerFacingEta(order, "en", after);
    assert.equal(statusChipLabel("en", row.status, row.deliveryStatus), row.label, row.status);
    assert.equal(/running late|arriving soon/i.test(onTime.etaText), false, `${row.status} before ETA`);
    assert.equal(onTime.isLate, false, `${row.status} before ETA isLate`);
    if (row.status === "out_for_delivery") {
      assert.equal(showsLateDeliveryCopy(row.status, row.deliveryStatus), true);
      assert.equal(overdueClock.isLate, true);
      assert.equal(overdueClock.etaState, "overdue");
      assert.equal(overdueClock.etaText, "Running late — arriving soon");
    } else {
      assert.equal(showsLateDeliveryCopy(row.status, row.deliveryStatus), false, row.status);
      assert.equal(overdueClock.isLate, false, `${row.status} after ETA`);
      assert.equal(/running late|arriving soon/i.test(overdueClock.etaText), false, `${row.status} after ETA text`);
      if (row.status === "delivered" || row.status === "cancelled") {
        assert.equal(overdueClock.etaState, "none");
      }
    }
  }
});

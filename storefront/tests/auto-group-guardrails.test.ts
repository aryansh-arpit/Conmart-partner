import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseProductAxes, planAutoGroups } from "../src/lib/catalog/auto-group";

test("fractional inches stay one size token instead of splitting after the slash", () => {
  const samples = [
    ['BALL VALVE CPVC 1*1/4"', "1-1/4 inch"],
    ['BALL VALVE CPVC 1*1/2"', "1-1/2 inch"],
    ['BALL VALVE CPVC 1-1/4"', "1-1/4 inch"],
    ['BALL VALVE CPVC 1 1/2"', "1-1/2 inch"],
    ['BALL VALVE CPVC 3/4"', "3/4 inch"],
    ['BALL VALVE CPVC 1/2"', "1/2 inch"],
  ] as const;
  for (const [name, size] of samples) {
    const parsed = parseProductAxes({ name, brand: "" });
    assert.equal(parsed.axes.size, size, name);
    assert.equal(parsed.baseName, "BALL VALVE CPVC", name);
    assert.equal(parsed.baseName.includes("/"), false, name);
  }
  const plans = planAutoGroups(
    [
      { id: 1, name: 'BALL VALVE CPVC 1*1/4"', brand: "", sku: "V14" },
      { id: 2, name: 'BALL VALVE CPVC 1*1/2"', brand: "", sku: "V12" },
    ],
    [],
  );
  const valves = plans.find((plan) => plan.action === "create" && plan.members.length === 2);
  assert.ok(valves);
  assert.deepEqual(
    valves?.members.map((member) => member.options.size).sort(),
    ["1-1/2 inch", "1-1/4 inch"],
  );
});

test("duplicate normalized option values are rejected from a candidate group", () => {
  const saws = planAutoGroups(
    [
      { id: 495, name: "Makita Circular Saw — 110mm", brand: "Makita", sku: "PRD-0495" },
      { id: 496, name: "Makita Circular Saw — 125mm", brand: "Makita", sku: "PRD-0496" },
      { id: 497, name: "Makita Circular Saw — 110mm", brand: "Makita", sku: "PRD-0497" },
    ],
    [],
  );
  const sawPlan = saws.find((plan) => plan.members.some((member) => member.productId === 495 || member.productId === 497));
  assert.ok(sawPlan);
  const sawIds = sawPlan?.members.map((member) => member.productId) || [];
  assert.equal(sawIds.includes(495) && sawIds.includes(497), false);
  const sawOptions = (sawPlan?.members || []).map((member) => member.options.size);
  assert.equal(new Set(sawOptions).size, sawOptions.length);

  const ties = planAutoGroups(
    [
      { id: 1, name: "Generic Cable Tie Pack of 100", brand: "Generic", sku: "TIE-100-A" },
      { id: 2, name: "Generic Cable Tie Pack of 100", brand: "Generic", sku: "TIE-100-B" },
    ],
    [],
  );
  assert.equal(
    ties.some((plan) => plan.action === "create" && plan.members.some((member) => member.productId === 1) && plan.members.some((member) => member.productId === 2)),
    false,
  );
});

test("mixed-axis Birla White Cement titles are not grouped together", () => {
  const plain = parseProductAxes({ name: "Birla White Cement [White Cement]", brand: "Birla White" });
  const packed = parseProductAxes({ name: "Birla White Cement (50Kg)", brand: "Birla White" });
  assert.notEqual(
    Object.keys(plain.axes).sort().join(","),
    Object.keys(packed.axes).sort().join(","),
  );
  const plans = planAutoGroups(
    [
      { id: 23, name: "Birla White Cement [White Cement]", brand: "Birla White", sku: "PRD-0023" },
      { id: 24, name: "Birla White Cement (50Kg)", brand: "Birla White", sku: "PRD-0023-50" },
    ],
    [],
  );
  assert.equal(
    plans.some((plan) => plan.members.some((member) => member.productId === 23) && plan.members.some((member) => member.productId === 24)),
    false,
  );
});

test("11mm board is not appended to the curated 25mm Prowud group", () => {
  const plans = planAutoGroups(
    [
      { id: 1, name: "Century Prowud HDHMR-Premium Plus board 25mm 8x4", brand: "Century", sku: "PRW-25-8" },
      { id: 2, name: "Century Prowud HDHMR-Premium Plus board 25mm 10x4 ft", brand: "Century", sku: "PRW-25-10" },
      { id: 3, name: "Century Prowud HDHMR-Premium Plus board 11mm", brand: "Century", sku: "PRW-11" },
    ],
    [
      {
        productId: 1,
        groupId: 44,
        groupName: "Century Prowud HDHMR-Premium Plus board 25mm",
        brand: "Century",
        groupAxes: ["size"],
        options: { size: "8×4" },
      },
      {
        productId: 2,
        groupId: 44,
        groupName: "Century Prowud HDHMR-Premium Plus board 25mm",
        brand: "Century",
        groupAxes: ["size"],
        options: { size: "10×4 ft" },
      },
    ],
  );
  assert.equal(
    plans.some((plan) => plan.action === "extend" && plan.members.some((member) => member.productId === 3)),
    false,
  );
});

test("boot does not call autoGroupProducts and still seeds the paint catalog", async () => {
  const bootstrapSource = fs.readFileSync(path.join(process.cwd(), "src/lib/bootstrap.ts"), "utf8");
  assert.equal(bootstrapSource.includes("autoGroupProducts"), false);
  assert.equal(bootstrapSource.includes("ensurePaintCatalog"), true);
  const importSource = fs.readFileSync(path.join(process.cwd(), "src/lib/tabular.ts"), "utf8");
  const adminAction = fs.readFileSync(path.join(process.cwd(), "src/lib/actions/admin-phase1.ts"), "utf8");
  const adminPage = fs.readFileSync(path.join(process.cwd(), "src/app/admin/(panel)/products/page.tsx"), "utf8");
  assert.equal(importSource.includes("autoGroupProducts()"), true);
  assert.equal(adminAction.includes("autoGroupProducts"), true);
  assert.equal(adminPage.includes("Preview Auto-Group"), true);
  assert.equal(adminPage.includes("Auto-Group Products"), true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-autogroup-boot-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  const sqlite = getSqlite();
  const groups = sqlite.prepare("SELECT COUNT(*) as n FROM product_groups").get() as { n: number };
  const members = sqlite.prepare("SELECT COUNT(*) as n FROM product_group_members").get() as { n: number };
  assert.equal(groups.n, 0);
  assert.equal(members.n, 0);
  const shades = sqlite.prepare("SELECT COUNT(*) as n FROM paint_shades WHERE catalog = 'asian_paints_tint'").get() as { n: number };
  assert.ok(shades.n >= 48);
  const colour = sqlite.prepare("SELECT COUNT(*) as n FROM products WHERE shade_required = 1 AND shade_picker = 'asian_paints_tint'").get() as { n: number };
  const enamel = sqlite.prepare("SELECT COUNT(*) as n FROM products WHERE shade_required = 1 AND shade_picker = 'enamel_ready'").get() as { n: number };
  assert.equal(colour.n, 7);
  assert.equal(enamel.n, 2);
});

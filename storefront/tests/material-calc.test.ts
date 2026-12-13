import assert from "node:assert/strict";
import test from "node:test";
import { cementEstimate, tmtKgPerMetre } from "../src/lib/material-calc";

test("cement calculator matches the 10 by 10 foot M20 example", () => {
  const result = cementEstimate({
    length: 10,
    width: 10,
    thickness: 5,
    lengthUnit: "ft",
    thicknessUnit: "in",
    count: 1,
    mix: "M20",
    wastagePct: 3,
  });
  assert.equal(result.bags, 10);
  assert.ok(result.sandCft > 15 && result.sandCft < 22);
  assert.ok(result.waterL > 200 && result.waterL < 280);
});

test("tmt weight uses diameter squared over 162", () => {
  assert.equal(Math.round(tmtKgPerMetre(12) * 1000) / 1000, Math.round((144 / 162) * 1000) / 1000);
});

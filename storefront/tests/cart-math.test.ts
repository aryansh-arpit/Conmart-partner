import assert from "node:assert/strict";
import test from "node:test";
import { cartTotals, clampQty, maxQtyFor, minOrderState, setLineQty } from "../src/lib/cart-math";

test("min order shortfall for a 480 rupee cart against a 499 minimum", () => {
  const s = minOrderState(48000, 49900);
  assert.equal(s.below, true);
  assert.equal(s.shortfallPaise, 1900);
  assert.equal(s.minPaise, 49900);
  assert.equal(s.percent, 96);
});

test("min order met exactly and above", () => {
  assert.equal(minOrderState(49900, 49900).below, false);
  assert.equal(minOrderState(49900, 49900).percent, 100);
  assert.equal(minOrderState(120000, 49900).shortfallPaise, 0);
});

test("min order unknown or zero never blocks", () => {
  assert.equal(minOrderState(100, null).below, false);
  assert.equal(minOrderState(100, 0).below, false);
  assert.equal(minOrderState(0, 50000).percent, 0);
});

test("max qty is capped by stock and 999", () => {
  assert.equal(maxQtyFor(0), 0);
  assert.equal(maxQtyFor(7), 7);
  assert.equal(maxQtyFor(5000), 999);
});

test("clampQty removes at zero, caps growth at stock, allows shrinking", () => {
  assert.equal(clampQty(0, 10, 1), 0);
  assert.equal(clampQty(-3, 10, 1), 0);
  assert.equal(clampQty(5, 10, 4), 5);
  assert.equal(clampQty(11, 10, 10), 10);
  assert.equal(clampQty(8, 5, 9), 8);
  assert.equal(clampQty(3, 5, 9), 3);
  assert.equal(clampQty(5000, 5000, 998), 999);
});

test("setLineQty updates or removes a line and totals follow", () => {
  const lines = [
    { itemId: 1, qty: 2, unitPaise: 10000 },
    { itemId: 2, qty: 1, unitPaise: 28000 },
  ];
  assert.deepEqual(cartTotals(lines), { count: 3, subtotalPaise: 48000 });
  const plus = setLineQty(lines, 1, 3);
  assert.deepEqual(cartTotals(plus), { count: 4, subtotalPaise: 58000 });
  const removed = setLineQty(plus, 2, 0);
  assert.equal(removed.length, 1);
  assert.deepEqual(cartTotals(removed), { count: 3, subtotalPaise: 30000 });
  assert.equal(lines[0]!.qty, 2);
});

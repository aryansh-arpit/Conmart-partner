// Smoke test for add-on card cart controls on the product page.
// Mirrors the handler logic in customer-app/app/product/[slug].tsx (optimistic write + queued sync).
import { readFileSync } from "node:fs";
import { createMockBackend } from "../packages/shared/src/mock";
import type { CartLine, CartPayload } from "../packages/shared/src/types";

const src = readFileSync(new URL("../customer-app/app/product/[slug].tsx", import.meta.url), "utf8");
const usesCapturedId = src.includes("let itemId = line.itemId;");
const oldLookupBails = /const current = findLine\(variantId, slug\);\s*\n\s*if \(!current \|\| current\.itemId < 0\)/.test(src);
console.log("source uses captured itemId:", usesCapturedId, "| old lookup-after-removal present:", oldLookupBails);

type Mode = "fixed" | "old";
function makeUi(mode: Mode) {
  const m = createMockBackend();
  let cart: CartPayload = m.cart("lucknow");
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (t: () => Promise<void>) => { queue = queue.then(t, t); };
  const findLine = (variantId: number, slug: string) => cart.lines.find((l) => l.variantId === variantId) ?? cart.lines.find((l) => l.slug === slug);
  const addCardItem = (item: { variantId: number; slug: string; title: string }) => {
    const existing = findLine(item.variantId, item.slug);
    cart = existing
      ? { ...cart, lines: cart.lines.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l)) }
      : { ...cart, lines: [...cart.lines, { itemId: -item.variantId, variantId: item.variantId, productId: item.variantId, name: item.title, slug: item.slug, variantName: "Standard", qty: 1, unitPaise: 100, gstRateBps: 1800, weightGrams: 0, image: null, stock: 40, listing: "priced" } as CartLine] };
    enqueue(async () => { cart = m.addItem({ city: "lucknow", variantId: item.variantId, qty: 1, preview: { name: item.title, slug: item.slug } }); });
  };
  const setCardItemQty = (variantId: number, slug: string, qty: number) => {
    const line = findLine(variantId, slug);
    if (!line) return;
    const nextQty = Math.max(0, qty);
    cart = nextQty <= 0 ? { ...cart, lines: cart.lines.filter((l) => l !== line) } : { ...cart, lines: cart.lines.map((l) => (l === line ? { ...l, qty: nextQty } : l)) };
    enqueue(async () => {
      if (mode === "old") {
        const current = findLine(variantId, slug);
        if (!current || current.itemId < 0) { cart = m.cart("lucknow"); return; }
        cart = nextQty <= 0 ? m.setQty(current.itemId, 0, "lucknow") : m.setQty(current.itemId, nextQty, "lucknow");
        return;
      }
      let itemId = line.itemId;
      if (itemId < 0) {
        const server = m.cart("lucknow");
        const match = server.lines.find((l) => l.variantId === variantId) ?? server.lines.find((l) => l.slug === slug);
        if (!match) { if (nextQty <= 0) { cart = server; return; } throw new Error("not in cart"); }
        itemId = match.itemId;
      }
      cart = nextQty <= 0 ? m.setQty(itemId, 0, "lucknow") : m.setQty(itemId, nextQty, "lucknow");
    });
  };
  const derivedQty = (variantId: number, slug: string) => findLine(variantId, slug)?.qty ?? 0; // same as cartQtyFor
  return { m, addCardItem, setCardItemQty, derivedQty, idle: () => queue, uiLines: () => cart.lines };
}

const probe = createMockBackend();
const cement = probe.product("adani-acc-suraksha-power-ppc-cement-50-kg-bag-prd-0332", "lucknow")!.product;
const trowel = cement.addons!.find((a) => /trowel/i.test(a.title))!;
const item = { variantId: trowel.variantId, slug: trowel.slug, title: trowel.title };
let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log((ok ? "PASS " : "FAIL ") + label, detail ?? ""); if (!ok) failures++; };

for (const mode of ["old", "fixed"] as Mode[]) {
  console.log("--- mode", mode);
  // Case 1: add, wait for sync, minus to 0
  let ui = makeUi(mode);
  ui.addCardItem(item);
  await ui.idle();
  const afterAdd = ui.derivedQty(item.variantId, item.slug);
  ui.setCardItemQty(item.variantId, item.slug, afterAdd - 1);
  const optimistic = ui.derivedQty(item.variantId, item.slug);
  await ui.idle();
  const uiQty = ui.derivedQty(item.variantId, item.slug);
  const serverLines = ui.m.cart("lucknow").lines.filter((l) => l.variantId === item.variantId).length;
  const ok = afterAdd === 1 && optimistic === 0 && uiQty === 0 && serverLines === 0;
  if (mode === "fixed") check("add -> minus to 0: ADD returns (derived qty 0) and server line gone", ok, { afterAdd, optimistic, uiQty, serverLines });
  else console.log("old behaviour:", { afterAdd, optimistic, uiQty, serverLines }, ok ? "(passed?)" : "(bug reproduced: line comes back)");

  if (mode !== "fixed") continue;
  // Case 2: add and immediately minus before the add sync finishes
  ui = makeUi(mode);
  ui.addCardItem(item);
  ui.setCardItemQty(item.variantId, item.slug, 0);
  await ui.idle();
  check("quick add then minus to 0 before sync", ui.derivedQty(item.variantId, item.slug) === 0 && ui.m.cart("lucknow").lines.length === 0, ui.m.cart("lucknow").lines.length);

  // Case 3: add, +, +, minus to 2, then remove from cart screen equivalent
  ui = makeUi(mode);
  ui.addCardItem(item);
  await ui.idle();
  ui.setCardItemQty(item.variantId, item.slug, 2);
  ui.setCardItemQty(item.variantId, item.slug, 3);
  await ui.idle();
  check("plus twice -> qty 3", ui.derivedQty(item.variantId, item.slug) === 3 && ui.m.cart("lucknow").lines[0]?.qty === 3);
  ui.setCardItemQty(item.variantId, item.slug, 2);
  await ui.idle();
  check("minus -> qty 2", ui.derivedQty(item.variantId, item.slug) === 2 && ui.m.cart("lucknow").lines[0]?.qty === 2);
  ui.setCardItemQty(item.variantId, item.slug, 1);
  ui.setCardItemQty(item.variantId, item.slug, 0);
  await ui.idle();
  check("minus to 1 then 0 -> removed", ui.derivedQty(item.variantId, item.slug) === 0 && ui.m.cart("lucknow").lines.length === 0);
  // re-add after removal
  ui.addCardItem(item);
  await ui.idle();
  check("ADD again after removal -> qty 1", ui.derivedQty(item.variantId, item.slug) === 1 && ui.m.cart("lucknow").lines.length === 1);
}
console.log(failures ? `${failures} failure(s)` : "all checks passed");
process.exit(failures ? 1 : 0);

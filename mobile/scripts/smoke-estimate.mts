import { createMockBackend } from "../packages/shared/src/mock";
import { getCatalogProduct, catalogLineWeight } from "../packages/shared/src/catalog";
import { cartLoad, loadLabel, vehicleForLoadKg } from "../packages/shared/src/weight";
import { CATALOG_SNAPSHOT } from "../packages/shared/src/catalog.snapshot";

const IB = "ebco-wardrobe-pullout-ironing-board-wpib-4360-at-prd-0239";
const snap = CATALOG_SNAPSHOT as any;
const list: any[] = Array.isArray(snap) ? snap : snap.products;
const cement = list.find((p) => /cement/i.test(p.title) && /50\s?kg/i.test(p.title)) ?? list.find((p) => p.categorySlug === "cement-and-binders");
console.log("cement pick:", cement.slug, "|", cement.title);
let fail = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(ok ? "PASS" : "FAIL", name, extra); if (!ok) fail++; };

for (const city of ["lucknow", "kanpur"]) {
  const ib = getCatalogProduct(IB, city)! as any;
  check(`[${city}] ironing board unit weight > 0`, ib.unitWeightKg > 0, `unit=${ib.unitWeightKg} estimated=${ib.weightEstimated}`);
  const m = createMockBackend();
  const det: any = (m as any).product(IB, city).product;
  const v = det.variants[0];
  // simulate a line added before the fix, with weight 0 and a legacy slug
  m.addItem({ city, variantId: v.id, qty: 1, preview: { name: det.name, slug: `item-${v.id}`, weightGrams: 0, unitPaise: v.pricePaise } });
  const cart = m.cart(city);
  const l = cart.lines[0];
  const load = cartLoad(cart.lines);
  const label = loadLabel(load.kg, load.estimated);
  check(`[${city}] existing ironing board line recomputed`, l.weightGrams > 0, `line=${l.weightGrams}g est=${l.weightEstimated} -> "${label}"`);
  check(`[${city}] label never 0 kg`, !/\b0 kg/.test(label));

  const cd: any = (m as any).product(cement.slug, city).product;
  const m2 = createMockBackend();
  m2.addItem({ city, variantId: cd.variants[0].id, qty: 2, preview: { name: cd.name, slug: cement.slug, weightGrams: 0 } });
  const c2 = m2.cart(city);
  const cl = cartLoad(c2.lines);
  check(`[${city}] cement x2 = 100 kg`, cl.kg === 100, `${cl.kg} kg`);
  check(`[${city}] cement x2 vehicle Loader`, /loader/i.test(vehicleForLoadKg(cl.kg)), `${vehicleForLoadKg(cl.kg)} -> "${loadLabel(cl.kg, cl.estimated)}"`);
}
// mixed cart
{
  const m = createMockBackend();
  const ib: any = (m as any).product(IB, "lucknow").product;
  const cd: any = (m as any).product(cement.slug, "lucknow").product;
  m.addItem({ city: "lucknow", variantId: ib.variants[0].id, qty: 1, preview: { name: ib.name, slug: IB } });
  m.addItem({ city: "lucknow", variantId: cd.variants[0].id, qty: 1, preview: { name: cd.name, slug: cement.slug } });
  const l = cartLoad(m.cart("lucknow").lines);
  console.log("mixed ironing+cement:", loadLabel(l.kg, l.estimated));
}
console.log("unknown label:", loadLabel(0, false));
// coverage
let known = 0, est = 0, none = 0; const byCat: Record<string, { est?: number; n: number; known: number }> = {};
for (const p of list) {
  const w = catalogLineWeight(p.slug)!;
  const c = (byCat[p.categorySlug] ??= { n: 0, known: 0 }); c.n++;
  if (w.weightKg == null) none++; else if (w.estimated) est++; else { known++; c.known++; }
}
console.log(`coverage: stated=${known} estimated=${est} unknown=${none} of ${list.length}`);
for (const [k, v] of Object.entries(byCat)) console.log(" ", k, JSON.stringify(v));
console.log(fail ? `FAILURES: ${fail}` : "ALL PASS");

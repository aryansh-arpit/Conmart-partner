import { createMockBackend } from "../packages/shared/src/mock";
import { CATALOG_SNAPSHOT } from "../packages/shared/src/catalog.snapshot";
const m = createMockBackend();
let known = 0;
const byCat: Record<string, [number, number]> = {};
for (const p of CATALOG_SNAPSHOT.products) {
  const d = m.product(p.slug, "lucknow")!.product;
  const w = d.variants[0]!.weightKg ?? null;
  const k = p.categorySlug ?? "?";
  byCat[k] ??= [0, 0];
  byCat[k]![1]++;
  if (w != null) { known++; byCat[k]![0]++; }
}
for (const s of ["adani-acc-suraksha-power-ppc-cement-50-kg-bag-prd-0332", "fevicol-grippo-wg-prd-0334"]) {
  const d = m.product(s, "lucknow")!.product;
  console.log(s, "weight", d.variants[0]!.weightKg, "addons", d.addons?.map((a) => [a.title.slice(0, 25), a.weightKg]));
}
console.log("known weight", known, "of", CATALOG_SNAPSHOT.products.length);
console.log(byCat);
for (const p of CATALOG_SNAPSHOT.products.filter((x) => /\d\s*(kg|l|ml|g)\b/i.test(x.title)).slice(0, 12)) {
  console.log(JSON.stringify(p.title), m.product(p.slug, "lucknow")!.product.variants[0]!.weightKg);
}
const unitRe = /(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|gram|grams|l|ltr|litre|litres|liter|liters|ml)\b/i;
for (const p of CATALOG_SNAPSHOT.products) {
  const w = m.product(p.slug, "lucknow")!.product.variants[0]!.weightKg ?? null;
  if (w == null && unitRe.test(p.title)) console.log("MISS", JSON.stringify(p.title));
}

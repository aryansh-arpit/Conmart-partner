import { createMockBackend } from "../packages/shared/src/mock";
import { CATALOG_SNAPSHOT } from "../packages/shared/src/catalog.snapshot";
const m = createMockBackend();
const d = m.product("fevicol-grippo-wg-prd-0334", "lucknow")!.product;
console.log("fevicol specs", d.specs?.length, JSON.stringify(d.specs));
console.log("fevicol faqs", d.faqs.length, "addons", d.addons?.map((a) => [a.slug.slice(0, 30), a.pricePaise, a.variantId, !!a.image, a.reason]));
console.log("fevicol summary", JSON.stringify(d.summary));
let specs = 0, specs5 = 0, faqs = 0, addons = 0, summary = 0, manuSummary = 0, addonBad = 0;
for (const p of CATALOG_SNAPSHOT.products) {
  const r = m.product(p.slug, "lucknow");
  if (!r) continue;
  const x = r.product;
  if ((x.specs?.length ?? 0) > 0) specs++;
  if ((x.specs?.length ?? 0) >= 5) specs5++;
  if (x.faqs.length) faqs++;
  if (x.addons?.length) addons++;
  if (x.summary) summary++;
  if (/^(manufacturer|brand|model)\s*:/i.test(x.summary)) manuSummary++;
  for (const a of x.addons ?? []) {
    const t = m.product(a.slug, "lucknow");
    if (!t || t.product.variants[0]!.id !== a.variantId) addonBad++;
  }
}
console.log({ total: CATALOG_SNAPSHOT.products.length, withSpecs: specs, withSpecs5plus: specs5, withFaqs: faqs, withAddons: addons, withProseSummary: summary, specLikeSummary: manuSummary, addonVariantMismatch: addonBad });
const k = m.product("fevicol-grippo-wg-prd-0334", "kanpur")!.product;
console.log("city price lucknow/kanpur", d.variants[0]!.pricePaise, k.variants[0]!.pricePaise, "addon", d.addons?.[0]?.pricePaise, k.addons?.[0]?.pricePaise);
const a = d.addons![1]!;
const cart = await Promise.resolve(m.cart("lucknow"));
console.log("cart lines before", cart.lines.length);

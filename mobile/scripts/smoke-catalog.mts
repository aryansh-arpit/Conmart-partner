import { createMockBackend } from "../packages/shared/src/mock";
import { categoryImageFor, catalogProductCount } from "../packages/shared/src/catalog";

const m = createMockBackend();
const cats = m.categories();
const withImg = cats.filter((c) => c.image);
console.log("catalogProductCount", catalogProductCount(), "categories", cats.length, "categoriesWithImage", withImg.length);
const home = m.catalog({ city: "lucknow", limit: 4, offset: 0 });
console.log("home featured", home.products.map((p) => [p.name.slice(0, 30), p.pricePaise, !!p.image]));
const cat = m.category("cement-and-binders", "lucknow");
console.log("category cement", cat.products.length, "withImage", cat.products.filter((p) => p.image).length);
const all = cats.flatMap((c) => m.catalog({ city: "lucknow", category: c.slug, limit: 50 }).products);
console.log("sampled products", all.length, "withImage", all.filter((p) => p.image).length);
const s = m.search("cement", "lucknow");
console.log("search cement", s.products.length, "withImage", s.products.filter((p) => p.image).length);
const detail = m.product(cat.products[0]!.slug, "lucknow");
console.log("detail image", !!detail?.product.image, "images", detail?.product.images.length, "variants", detail?.product.variants.length);
const lko = m.catalog({ city: "lucknow", category: "cement-and-binders", limit: 1 }).products[0]!;
const other = m.catalog({ city: "kanpur", category: "cement-and-binders", limit: 1 }).products[0]!;
console.log("city price lucknow/kanpur", lko.pricePaise, other.pricePaise, "catImageFor", !!categoryImageFor("power-tools"));
const urls = [...new Set(all.map((p) => p.image).filter((u): u is string => !!u))];
const sample = urls.filter((_, i) => i % Math.ceil(urls.length / 40) === 0);
let ok = 0;
const bad: string[] = [];
for (const u of sample) {
  const r = await fetch(u, { method: "HEAD" });
  if (r.status === 200) ok += 1; else bad.push(u + " " + r.status);
}
console.log("image sample", sample.length, "http200", ok, bad.slice(0, 5));

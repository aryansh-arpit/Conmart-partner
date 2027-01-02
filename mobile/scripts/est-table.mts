import { catalogLineWeight } from "../packages/shared/src/catalog";
import { CATALOG_SNAPSHOT } from "../packages/shared/src/catalog.snapshot";
const snap: any = CATALOG_SNAPSHOT; const list: any[] = Array.isArray(snap) ? snap : snap.products;
for (const p of list) { const w = catalogLineWeight(p.slug)!; if (w.weightKg == null) console.log("UNKNOWN:", p.slug, p.categorySlug, p.subCategoryName); }
const m = new Map<string, Map<string, number>>();
for (const p of list) { const w = catalogLineWeight(p.slug)!; if (!w.estimated) continue; const k = p.categorySlug; if (!m.has(k)) m.set(k, new Map()); const s = p.subCategoryName ?? "-"; const key = `${s}=${w.weightKg}`; m.get(k)!.set(key, (m.get(k)!.get(key) ?? 0) + 1); }
for (const [k, v] of m) console.log(k, "::", [...v].map(([a, b]) => `${a}(${b})`).join("; "));

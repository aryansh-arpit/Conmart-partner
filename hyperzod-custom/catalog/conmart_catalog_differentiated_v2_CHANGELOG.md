# Conmart catalog differentiated v2 — Changelog

- Renamed output branding from Hyperzod → Conmart; SKU scheme unchanged (CAT/PRD/SKU).
## SKU scheme change (primary delta vs v1)

- **Old (v1):** `HYZ-CAT-####`, `HYZ-PRD-####`, `HYZ-SKU-####`
- **New (v2):** `CAT-####`, `PRD-####`, `SKU-####`
- Reason: Arpit requested no `HYZ` in sku/id.
- Sequences and row order preserved from v1; product↔variant and product↔category links remapped.

## Full notes

- Conmart catalog differentiation v2 — SKU/ID prefix change only vs v1.
- SKU scheme changed per Arpit: Categories CAT-####, Products PRD-####, Variants SKU-#### (zero-padded sequential).
- Removed all HYZ / Hyz / hyz prefixes from sku/id columns and related changelog/audit text. No HYZ in IDs.
- Row order and numeric sequences preserved from v1 so links stay consistent (HYZ-PRD-0007 → PRD-0007, etc.).
- Row counts unchanged vs v1: Categories=259, Products=667, Variants=2112, Name_Rewrite_Audit=667.
- All other v1 differentiation/cleaning retained (names, descriptions, brands, stripped source URLs, clamped stock, etc.).
- Source: rebuilt from /workspace/catalog/Conmart_catalog_differentiated_v1.xlsx; v1 file left intact.
- Prior v1 scheme was HYZ-CAT / HYZ-PRD / HYZ-SKU — fully replaced.
- (from v1) Input rows: Products=668, Variants=2114, Product Types=242.
- (from v1) Output rows: Categories=259 (parents=17, children=242), Products=667, Variants=2112.
- (from v1) Deduped products (same name+type): 1; deduped variant key-collisions: 0.
- (from v1) Stripped: Overview sheet; Product/Image URLs (Shopify CDN); HomeRun seller vendor; App tags; Created/Updated timestamps; Weight (all zero); placeholder barcodes '...'; CloudSearch/AVADA/Wizzy/Do-not-delete collection junk; long scraped descriptions.
- (from v1) Differentiation: product/category names rewritten (units normalized, synonym swaps, punctuation); descriptions replaced with short original retail blurbs; brand inferred from name when vendor was HomeRun.
- (from v1) Name rewrite coverage: 667/667 product names differ from source (case-insensitive).
- (from v1) Units normalized where detectable (kg, L, ml, m, mm, pcs, bag, sqmm, in); prices numeric; ₹ in bulk tiers → 'INR '.
- (from v1) Stock: negative/oversold quantities clamped to 0 for import usability (status noted on Variants).
- (from v1) Ambiguous / needs Arpit decision: (1) Image assets dropped—rehost or leave blank? (2) Keep Services & Charges non-physical SKUs? (3) Exact Conmart import column template vs these headers? (4) Brand heuristic misses? (5) Import clamped stock vs hide oversold? (6) Barcodes almost empty.

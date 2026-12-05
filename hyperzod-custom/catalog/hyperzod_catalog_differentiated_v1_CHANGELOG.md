# Hyperzod catalog differentiated v1 — Changelog

- Hyperzod catalog differentiation v1 — from attached scrape originally labeled 'HomeRun public inventory snapshot' (home-run.co). Original attachment untouched.
- Input rows: Products=668, Variants=2114, Product Types=242.
- Output rows: Categories=259 (parents=17, children=242), Products=667, Variants=2112.
- Deduped products (same name+type): 1; deduped variant key-collisions: 0.
- SKU scheme: Categories HYZ-CAT-####; Products HYZ-PRD-####; Variants HYZ-SKU-####. Source Product/Variant IDs and old SKUs are NOT primary keys.
- Stripped: Overview sheet; Product/Image URLs (Shopify CDN); HomeRun seller vendor; App tags; Created/Updated timestamps; Weight (all zero); placeholder barcodes '...'; CloudSearch/AVADA/Wizzy/Do-not-delete collection junk; long scraped descriptions.
- Differentiation: product/category names rewritten (units normalized, synonym swaps, punctuation); descriptions replaced with short original retail blurbs; brand inferred from name when vendor was HomeRun.
- Name rewrite coverage: 667/667 product names differ from source (case-insensitive).
- Units normalized where detectable (kg, L, ml, m, mm, pcs, bag, sqmm, in); prices numeric; ₹ in bulk tiers → 'INR '.
- Stock: negative/oversold quantities clamped to 0 for import usability (status noted on Variants).
- Ambiguous / needs Arpit decision: (1) Image assets dropped—rehost or leave blank? (2) Keep Services & Charges non-physical SKUs? (3) Exact Hyperzod import column template vs these headers? (4) Brand heuristic misses? (5) Import clamped stock vs hide oversold? (6) Barcodes almost empty.

## Column mapping (Products)

| Original | New |
|---|---|
| Product ID | DROPPED → product_sku HYZ-PRD-#### |
| Product | product_name (rewritten) |
| Product type | category_name + category_sku |
| Vendor | brand (HomeRun stripped; inferred) |
| Tags | tags (cleaned) |
| Collections | collection_hint |
| Available for sale | available |
| Variant count | variant_count |
| Visible stock total | stock_qty_visible (negatives→0) |
| Min/Max selling price | price_min / price_max |
| Min MRP | mrp_min |
| Bulk pricing | bulk_pricing |
| App tag 1/2 | DROPPED |
| Created/Updated at | DROPPED |
| Product URL / Image URL | DROPPED |
| Description | description (short original blurb) |

## Column mapping (Variants)

| Original | New |
|---|---|
| Variant ID / old SKU | DROPPED → sku HYZ-SKU-#### |
| Product ID | product_sku (HYZ-PRD link) |
| Variant + Selected options | variant_label |
| Selling price / MRP | selling_price / mrp |
| Discount % | discount_pct (×100) |
| Visible quantity | stock_qty (clamped) |
| Stock status | stock_status (normalized) |
| Barcode | barcode (placeholders removed) |
| Product/Image URL / Weight | DROPPED |

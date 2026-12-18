# Admin Phase 1 deploy notes

Live target: `www.conmart.in` on AWS Lightsail, branch `staging/storefront-mvp`. Do not deploy this branch to `main` or Render (`partner.conmart.in`).

## What changed

`/admin` now uses a grouped sidebar on desktop and a slide-out menu on iPhone-sized screens. The sticky header has catalog/order/customer search, a city and store switcher (cookie `cm_admin_scope` plus `city` and `store` on the URL), and the Accept Orders toggle.

The dashboard takes Today, 7 Days, 30 Days, or a custom range and shows sales, orders, AOV, open orders, cancellations, new customers, COD versus online, low stock, and out of stock, with the change versus the previous window. Sales exclude test orders and cancelled orders. The city and store switcher filters the numbers. Low stock and out of stock link to the product list.

Products are server-paginated at 25 or 50 rows. Filters cover search, category (including sub-categories), stock, enabled, missing images, and sort. Price and stock save from the row. Stock writes `inventory(variant_id, store_id)` for the store you pick. When that store is linked from `ops_warehouses.store_id`, the same transaction adds an `ops_stock_movements` row (`admin_adjust` or `admin_import`) and moves the bin by the same delta. Bulk edit, duplicate (new SKU, no copied stock), and archive (`products.deleted_at`) are real writes. Archived products stay on old order lines and drop out of the shop.

New products no longer receive quantity 100 at `lucknow-dark-store`. Opening stock is the store and quantity on the form, default 0. The editor stores min and max order quantity, a multi-image gallery (upload, URL, reorder, cover, delete), variants, per-city prices, and per-store stock.

Categories are a parent/child tree using `parent_id` and `image_url`, including image upload and “Apply GST to products”.

Excel and CSV import asks for a store, previews create/update/error rows, then commits only the valid rows into that store. History is `admin_import_runs`. Export is one row per variant and can be limited by city, store, and category. A header-only `.xlsx` template is at `/admin/products/export?format=xlsx&template=1`.

Orders are tabbed (All, Placed, Confirmed, Packing, Out for Delivery, Delivered, Cancelled) with counts and pagination. Packing includes confirmed orders that `/ops` has in picking, picked, or packed. Filters cover text, dates, city, store, payment method, and payment status, with CSV and Excel export. Cancel requires a reason, returns stock once, releases the coupon, and calls the existing ops cancel hook. A dispatched fulfilment does not get that stock back, because dispatch already returned the unpicked units and the picked units have left. Rider assignment uses `orders.delivery_rider_id` through the same function as Dispatch. Address and internal note edits are saved on the order. The GST invoice has a sequential `CMYY#####` number, HSN, taxable value, CGST+SGST or IGST, amount in words, print, PDF, and a packing slip.

The sidebar links to Warehouse Ops (`/ops`) and Store Desk (`/desk`). `/ops`, `/desk`, and `/api/v1` routes were not rewritten.

## Migration

`drizzle/0011_admin_phase1.sql`, journal `when` `1795026000000`.

Additive only:

- `products.deleted_at`, `products.min_order_qty`, `products.max_order_qty` (nullable, existing rows stay NULL)
- `orders.invoice_number`, `orders.invoice_issued_at`
- `cities.state_code` (nullable; blank means the seller state, so current cities stay intra-state)
- `admin_import_runs`
- unique index on non-empty invoice numbers

No `UPDATE` of products, categories, inventory, or orders. Boot runs Drizzle migrate as it does today. `min_order_qty` NULL is treated as 1 in the shop and admin.

## Rollback

1. Deploy the previous `staging/storefront-mvp` build.
2. Leave the new columns and `admin_import_runs` in place. The previous app ignores them.
3. Do not drop columns on the live database. Invoice numbers already issued should stay.
4. Archived products have `deleted_at` set. To show one again, set `deleted_at` back to NULL.

## Verification

From `storefront/`:

- `npm test`
- `npx tsc --noEmit`
- `npx next build`

Then, on a staging copy of the database:

- Open `/admin` on a desktop width and at 390×844. Sidebar, search, city switcher, and Accept Orders all respond.
- Change a product’s stock for a store linked to an ops warehouse. `/ops` lookup for that product shows the same quantity, and `ops_stock_movements` has `admin_adjust`.
- Import a small CSV with a non-Lucknow store selected. Preview lists errors before commit. Stock lands on that store only.
- Cancel a non-dispatched order and confirm inventory returns once. Assign a delivery partner and confirm `delivery_rider_id` matches Dispatch.
- Open an order invoice and the PDF. Intra-state orders show CGST and SGST. A city whose `state_code` differs from Settings shows IGST.

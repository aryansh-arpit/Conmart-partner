# Admin Phase 2, Phase 3, and Autozod auto-dispatch

Branch: `cursor/admin-hyperzod-phase2-3`  
Base: `staging/storefront-mvp` (`1dbf4da`, Admin Phase 1)  
Scope: `storefront/` only. Do not deploy this branch to `main` (that auto-deploys partner.conmart.in).

## What changed

Phase 2, Phase 3, and Autozod-style fleet tools sit on the Phase 1 admin shell (grouped sidebar, city/store switcher, `/ops` and `/desk` stock).

- Customers: searchable, city-filtered, paginated CRM with LTV, block/unblock (enforced at login and checkout), addresses, notes, khata, and CSV/Excel export. Abandoned carts list live `carts` rows and open a WhatsApp draft. Nothing is sent automatically.
- Delivery: per-city pincode table with inline edit, toggle, and CSV import/export, on top of the existing textarea. Delivery fee slabs and slots feed checkout only when configured; otherwise the city base / per-km / per-kg formula is unchanged.
- Riders: COD ledger (collected on delivered COD orders vs handover) and partner payouts (base rate plus distance, peak, and tier incentives). `/ops` dispatch and rider tracking are unchanged.
- Auto-dispatch: per-city rules default **off**. Trigger (`placed` / `confirmed` / `packed`), radius, active-order cap, vehicle match, direct assign vs request-with-timeout, proof of pickup, proof of delivery, and restrict pickup before ready. Manual godown tasks and a live fleet console share `/admin/dispatch`.
- Marketing: coupon start, end, and per-customer limits are enforced in cart validation. Push campaigns log a send, dry run, or a clear skip when Expo is off or there are no tokens. Kaarigar partners default to 1.5% customer discount and 1% commission on delivered goods value, with payouts and CSV/Excel.
- Phase 3: COD and Razorpay toggles per site and city (keys stay in env; the page only shows configured / not configured). Optional city and store legal name, GSTIN, address, and state code fall back to global settings. Sales and HSN/rate GST reports export CSV and `.xlsx`. Staff area checkboxes keep `owner` at full access and leave the four existing roles alone until a custom set is saved. Audit log filters and CSV/Excel. CMS pages override public policy copy only when a body is saved. Maintenance mode defaults off; `/admin`, `/ops`, `/desk`, and `/api/health` stay up.

## Migration

`drizzle/0012_admin_phase2_3.sql`  
Journal `when`: `1795027000000`  
Tag: `0012_admin_phase2_3`

Additive only: new columns and tables. It does not `UPDATE` or `DELETE` products, categories, inventory, banners, or orders. `npm start` / the existing Drizzle migrator applies it on boot. `ensureAdditive` also adds `riders.base_rate_paise` if a database was created before riders existed.

New tables: `customer_addresses`, `delivery_fee_slabs`, `delivery_slots`, `rider_cod_entries`, `partner_payouts`, `auto_dispatch_rules`, `delivery_tasks`, `rider_incentive_rules`, `push_campaigns`, `kaarigar_partners`, `kaarigar_ledger`, `staff_permissions`, `role_permissions`, `cms_pages`, `payment_toggles`.

## Rollback

1. Deploy the previous storefront build (`staging/storefront-mvp` at `1dbf4da` or later without this branch).
2. Leave the new tables in place. The previous build does not read them.
3. Do not drop columns on `customers`, `coupons`, `cities`, `stores`, `orders`, or `riders` while any Phase 2 process is still running. If you must revert the schema, take a SQLite backup first, then drop only the new tables and the new columns listed above. Existing orders, stock, and catalog rows are not rewritten by this migration.

## Verification

- `npm test` — 93 passed
- `npx tsc --noEmit` — passed
- `npx next build` — passed
- Desktop and iPhone-width (390×844) screenshots: `/opt/cursor/artifacts/admin-p23-*.png`

Checklist before pointing a non-production host at this build:

- [ ] Migration `0012_admin_phase2_3` is the latest row in `__drizzle_migrations` (`created_at` 1795027000000)
- [ ] Auto-assign is off for every live city
- [ ] Maintenance mode is off
- [ ] COD and online toggles match the city you expect (both default on)
- [ ] Razorpay badge says configured only when `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set; the values are not shown
- [ ] A blocked test customer cannot log in or check out; an unblocked customer can
- [ ] `/api/health`, `/admin`, `/ops`, and `/desk` answer while maintenance is on
- [ ] `/ops` stock movements and order status still share the website inventory

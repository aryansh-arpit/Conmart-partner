# Conmart storefront

The customer shop for [conmart.in](https://conmart.in). It replaces the Hyperzod store. The Kaarigar Partner desk stays in the repo root and is a separate Render service.

Lucknow is live. Kanpur, Gurgaon, Ayodhya and Gorakhpur are in the city list with pincodes, turned off until you enable them. Each open pincode has its own ETA. Up to 3 km aims for 45 minutes, up to 8 km for 60, up to 14 km for 90, and up to 20 km for 120. Leave the ETA blank on the city desk to keep that distance default, or type minutes after the distance.

## Staging

Branch `staging/storefront-mvp` is the shop MVP. Do not merge it to `main`. `main` auto-deploys the live partner desk. `render.yaml` is production and is not the staging service. The staging Blueprint is `render.staging.yaml` at the repo root. Create a **new** Blueprint (or a new free web service) with that path. Do not sync it onto the existing production Blueprint, and do not attach a custom domain.

The free service has no disk. `DATABASE_URL` is `file:/tmp/storefront.db`. Every boot with an empty database loads `data/seed/catalog-source.json` (667 construction SKUs from the product workbook) and `data/seed/custom-source.json` (13 made-to-order products). Orders disappear when the free instance restarts. Set `ADMIN_PASSWORD` before the first boot. If it is missing while `ENV` is `production` or `staging`, the process stays up, the owner is not created, and `/api/health` returns 503 with the reason.

`OTP_DEV_MODE=true` shows the login code in a yellow test banner on the customer login sheet. The code is hashed in SQLite. It is not written to the server log. When `MSG91_AUTH_KEY` (or `MSG91_AUTHKEY`) and `MSG91_OTP_TEMPLATE_ID` are set, MSG91 sends the SMS and the banner is hidden.

Customer login is mobile number and SMS OTP only. The Google button is not shown. The Google callback routes stay in place if `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set later. Register this redirect URI, with no trailing slash on the origin:

`{APP_BASE_URL}/api/auth/google/callback`

Product photos are optimized with `next/image`. `/api/media` proxies and caches `cdn-upload.hyperzod.app` (resized when `sharp` is installed) and returns a placeholder if the CDN is down, so the browser does not depend on Hyperzod.

Custom frames, doors, grills, gates, windows and shutters use the default rates from the custom workbook. Admin → Custom rates is where Arpit confirms or edits them. Until confirmed, the product page says the figure is provisional and still offers request-a-quote. Partner webhooks stay off unless `PARTNER_WEBHOOK_URL` is set.

Policy pages under `/policies` are drafts marked for Arpit to review.

## Run it locally

Use Node 26 (current LTS). Node 22 also runs the app.

```bash
cd storefront
npm ci
npm test
npm run build
npm start
```

Open http://127.0.0.1:3000

On an empty database the first boot loads `data/catalog.json` (727 products imported from the public Hyperzod catalog) and creates the owner login.

- Email: `owner@conmart.in`
- Password: `conmart-local` when `ADMIN_PASSWORD` is unset and `ENV` is not `production`

`npm run dev` is the hot-reload server.

## Warehouse ops

The touchscreen desk is `/ops` (PIN login, separate from the customer and admin cookies). The older store desk for accepting placed orders is `/desk`.

Demo warehouse data is manual and refuses `ENV=production` or `ENV=staging`:

```bash
cd storefront
npm run seed:ops
```

That creates Lucknow warehouse `LKO-WH1`, racks A and B, bins A-01, A-02 and B-01, two suppliers, an open PO when the catalog has a priced variant, and one staff ID per role. Demo PINs, not for a live warehouse: Receiver `RCV01` / `1111`, Picker `PCK01` / `2222`, Packer `PKR01` / `3333`, Dispatcher `DSP01` / `4444`, Supervisor `SUP01` / `5555`, Manager `MGR01` / `6666`.

Production bootstrap does not create demo staff or racks. It is safe to run more than once, including when `ENV=production`. Put a 4–6 digit PIN in the environment. The script does not print it.

```bash
cd storefront
OPS_BOOTSTRAP_PIN=•••• npm run ops:bootstrap
```

That ensures warehouse `LKO-WH1` (Conmart Lucknow Warehouse, Lucknow) and manager `MGR-ARPIT` (Arpit Agarwal) on that warehouse. A second run leaves an existing PIN unchanged.

GRN photos are written to `OPS_PHOTO_DIR`. When it is unset, files go to `data/ops-photos` in the storefront directory. On a disk, set `OPS_PHOTO_DIR=/opt/conmart/data/ops-photos`.

Refresh the catalog from Hyperzod:

```bash
npm run import:hyperzod
```

That rewrites `data/catalog.json`. Delete `data/storefront.db` and start again if you want a clean load. Re-running the importer against a database that already has products does not happen automatically, so staff edits are kept.

## What it costs on Render

One **starter** web service and a **1 GB disk**. SQLite is the file on that disk. A disk cannot be shared, so the service stays at one instance. There is no separate Postgres bill.

The partner desk stays on its own starter service, because it has its own disk and should keep receiving webhooks if the shop is redeployed. Together that is two starter services plus two small disks. A Render Postgres database would add another monthly database charge, which this shop does not need at Lucknow's current size.

## Deploy

`render.yaml` at the repo root already describes `conmart-storefront`.

1. Merge this branch to `main`.
2. In Render, open the existing Blueprint and sync it (or New → Blueprint if this repo is not connected yet).
3. When Render asks, set `ADMIN_PASSWORD`. Leave MSG91, Resend, Razorpay and the partner webhook blank for the first boot. `SECRET_KEY` is generated. `OTP_DEV_MODE` is `false`, so customer login will not send codes until MSG91 is filled in. Guest checkout and cash on delivery still work.
4. Add the DNS records below at GoDaddy. Render then issues the certificate for `conmart.in` and `www.conmart.in`.
5. Open `https://conmart.in`, log in at `/admin/login`, and confirm the Lucknow pincodes and the GST legal name before the first real invoice.

Health check: `/api/health`.

## GoDaddy DNS

Render does not publish an IPv6 address. Remove any `AAAA` records and any domain forwarding / parking records on `@` and `www` before you add these.

| Type | Name | Value |
|---|---|---|
| A | `@` | `216.24.57.1` |
| CNAME | `www` | `conmart-storefront.onrender.com` |

Leave the existing `partner` CNAME pointed at the partner service. Do not change it.

If Render shows a different `*.onrender.com` hostname for the storefront service, use that hostname as the `www` CNAME target. TTL can be 600 seconds (or 1 minute) while you are checking.

## Environment

| Variable | Purpose |
|---|---|
| `ENV` | `development` or `production`. Production refuses to boot a new database without `ADMIN_PASSWORD`. |
| `DATABASE_URL` | `file:./data/storefront.db` locally, `file:/data/storefront.db` on Render. |
| `SECRET_KEY` | Signs OTP hashes. |
| `APP_BASE_URL` | Public origin, no trailing slash. Used for canonical links, the sitemap, and absolute `/api/v1` image URLs when `NEXT_PUBLIC_SITE_URL` is unset. |
| `ADMIN_EMAIL` | Owner login. Default `owner@conmart.in`. |
| `ADMIN_PASSWORD` | Owner password. Created only when the staff table is empty. Required when `ENV` is `production` or `staging`. |
| `OTP_DEV_MODE` | `true` returns the login code to the login sheet as a yellow test banner. Off in production unless set to `true`. Codes are not written to the server log. |
| `MSG91_AUTH_KEY` | MSG91 auth key for the login OTP SMS. `MSG91_AUTHKEY` is accepted as the same value. |
| `MSG91_OTP_TEMPLATE_ID` | DLT-approved OTP template id. Required together with the auth key. |
| `MSG91_SENDER_ID` | DLT sender id, sent when the template needs it. |
| `MSG91_ORDER_TEMPLATE_ID` | Optional order-status SMS flow. |
| `RESEND_API_KEY` | Optional. Sends the admin new-order email. |
| `EMAIL_FROM` | From address on that Resend account. |
| `ADMIN_NOTIFY_EMAIL` | Inbox for new orders. Falls back to the store email in Settings. |
| `RAZORPAY_KEY_ID` | Razorpay key. Online payment is hidden until both Razorpay values are set. |
| `RAZORPAY_KEY_SECRET` | Razorpay secret. |
| `GOOGLE_CLIENT_ID` | Google sign-in. Hidden until this and the secret are both set. |
| `GOOGLE_CLIENT_SECRET` | Google sign-in secret. Redirect URI is `{APP_BASE_URL}/api/auth/google/callback`. |
| `PARTNER_WEBHOOK_URL` | Optional POST to the Kaarigar desk when an order moves, so partner codes such as `YUSUF50` can still earn commission. Left empty, nothing is sent. |
| `PARTNER_WEBHOOK_SECRET` | Sent as `?secret=` on that URL. |
| `HYPERZOD_TENANT` | Only used by the import script. Default `conmart.hyperzod.me`. |
| `HYPERZOD_API_BASE` | Default `https://api.hyperzod.app`. |
| `NEXT_PUBLIC_SITE_URL` | Optional public origin for absolute image URLs in `/api/v1`. Falls back to `APP_BASE_URL`, then `https://www.conmart.in`. |
| `TEST_PHONE_NUMBERS` | Comma-separated mobiles for sandbox login. Unset means no test phones. OTP for these numbers is `TEST_OTP_CODE`, SMS is never sent, and it works while `CUSTOMER_OTP_DISPATCH=true`. |
| `TEST_OTP_CODE` | Fixed 6-digit OTP for `TEST_PHONE_NUMBERS`. Required for those numbers to sign in. Not returned by the API and not written to the log. |
| `SANDBOX_ORDERS` | `true` lets a test phone place an order while Accept orders is off. Default off. It does not turn Accept orders on for anyone else. |

## Sandbox testing

Leave this off on the live shop. Set it only on a staging service when the mobile apps need an end-to-end pass without real SMS or real customer orders.

1. Set `TEST_PHONE_NUMBERS` to the handset numbers, comma-separated, and `TEST_OTP_CODE` to a 6-digit code the apps will type. Do not put that code in the repo or in a log.
2. Those numbers can request OTP even when `CUSTOMER_OTP_DISPATCH=true` and MSG91 is configured. Conmart does not call MSG91 for them.
3. Set `SANDBOX_ORDERS=true` only if those phones must check out while Accept orders is off. Any other phone still gets the closed-store response. With `SANDBOX_ORDERS` unset, test phones follow the same Accept orders switch as everyone else.
4. Orders from those phones are stored with `is_test = 1` (migration `0009_sandbox`, journal `when` `1795024000000`). They stay out of the admin dashboard and the payments totals, they do not send customer SMS, WhatsApp, email, partner webhooks, or customer push, and they show a TEST tag on the order board, the store desk, dispatch, and the warehouse queue.
5. On Admin → Riders, tick **Test rider** for the handset that should run the delivery. Smart assign offers a test order only to a test rider, and a live order only to a live rider. The test rider can accept, mark at warehouse, pick up, and deliver.
6. Absolute product image URLs use `NEXT_PUBLIC_SITE_URL`, then `APP_BASE_URL`, then `https://www.conmart.in`. A product with no photo returns `imageUrl: null`.

`GET /api/v1/health` returns `{ ok: true, data: { status, time, version, buildId, db: "ok" } }` when the database answers. `buildId` is `RENDER_GIT_COMMIT`, then `BUILD_ID`, then `SOURCE_VERSION`, then `local`.

## Catalog import

The public Hyperzod routes used, with header `x-tenant: conmart.hyperzod.me`:

- `GET /store/v1/catalog/products?page=`
- `GET /store/v1/catalog/productCategories?merchant_id=`

Images in that catalog are on `cdn-upload.hyperzod.app`, not Shopify. The import keeps those URLs. Hyperzod's `product_inventory` was `1` on most in-stock rows, which is a flag rather than a count. The import stores that count when it is greater than 1, and opens in-stock rows at 100 on the Lucknow dark store otherwise. Out-of-stock rows start at 0. Change quantities in Admin → Products.

No product in the live catalog had a separate FAQ block. The product page still has an FAQ accordion, and staff can add questions on the product.

CSV and Excel use the same header row. `npm` admin import accepts `.csv` and `.xlsx`. A sample is `data/catalog-sample.csv`.

| Column | Required | Notes |
|---|---|---|
| `sku` | recommended | Upsert key when present |
| `name` | yes | |
| `category` | yes | Created if the name is new |
| `price` | yes | Rupees, for example `1030` or `1030.50` |
| `compare_price` | no | MRP / strike price |
| `summary` | no | Short text shown first |
| `details` | no | Longer description, plain text or HTML |
| `brand` | no | |
| `size` | no | Variant size |
| `grade` | no | Variant grade, for example OPC 53 |
| `image_urls` | no | Pipe-separated `https://` URLs |
| `in_stock` | no | `true` or `false` |
| `qty` | no | Quantity at the Lucknow dark store |
| `gst_rate` | no | Percent. Default 18. Cement category defaults to 28 |
| `weight_grams` | no | Used for the per-kg delivery slab |
| `faqs` | no | `Question\|Answer ;; Question\|Answer` |
| `enabled` | no | `true` or `false` |

## Staff roles

Owner, store manager, support, rider. The owner can open every admin screen. A store manager accepts orders on `/ops` and edits stock for their store. Support updates orders, customers and reads coupons. A rider uses `/rider` on their phone for assigned orders only.

Cash on delivery is on. Razorpay appears only when both keys are set. Khata is available at checkout for a logged-in customer whose limit covers the order.

`YUSUF50` is seeded as a 1.5% coupon, the same rate the partner desk already uses.

## Security

- Production HTTP requests are redirected to HTTPS. The browser is told to stay on HTTPS (HSTS) only when `ENV=production`.
- Staff, customer, and cart cookies are `HttpOnly` and `SameSite=Lax`. They are marked `Secure` in production. `OTP_DEV_MODE=true` can stay on with `ENV=production` until MSG91 DLT IDs arrive; it does not turn Secure cookies or HSTS off.
- Rate limits use nginx `X-Real-IP`. A spoofed `X-Forwarded-For` value is ignored when `X-Real-IP` is present.
- Staff passwords are hashed with Argon2id. Older scrypt hashes are upgraded on the next successful login.
- Every admin page and action checks the signed-in role on the server. A store manager cannot open owner settings by typing the URL.
- Login, OTP, and checkout are rate limited in SQLite (30 seconds and 5 sends an hour per mobile number, 20 sends an hour per IP). Parcha scans are limited to 10 per IP every 10 minutes. Voice/list parse is limited to 30 per IP every 10 minutes. OTP codes are hashed, expire in 5 minutes, and lock after 5 wrong tries. The plain code is not stored or logged unless `OTP_DEV_MODE=true` and MSG91 is not configured.
- Mutations reject a foreign `Origin`. The catalog download rejects cross-site requests.
- Checkout, login, and OTP inputs are checked with Zod. Prices, delivery, coupons, and stock are read from the database again at checkout. The browser cannot send a price.
- Razorpay's return signature is checked, then the payment is fetched from Razorpay and the amount must match the order. `POST /api/razorpay/webhook` checks `RAZORPAY_WEBHOOK_SECRET` before it marks an order paid.
- Responses send a content security policy, `X-Frame-Options: DENY`, `nosniff`, and a locked-down permissions policy.
- Admin changes, including login failures and two-factor changes, are written to the audit log.
- The owner can turn on an authenticator-app code under Settings. It stays off until they confirm a code.
- `npm audit` reports no high or critical issues. SheetJS was removed because its advisories are unfixed. Excel import and export use a small reader and writer instead. The old ESLint plugin tree pulled an unfixed `picomatch` advisory, so linting is `tsc --noEmit`.

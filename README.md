# Kaarigar Partner

The practice shop is at `/try` on this same service (`https://partner.conmart.in/try`). It is not the live website. Orders saved there are marked TEST and are not sent to Hyperzod.

The customer shop is a separate Next.js app in [`storefront/`](storefront/README.md). It is meant for conmart.in. This Python app stays the partner commission desk on partner.conmart.in.

Conmart Kaarigar Partner is the commission desk for electricians, plumbers and small contractors who recommend [Conmart](https://conmart.hyperzod.me), the 60-minute construction-materials store in Lucknow. Each partner has a personal coupon code. When a customer uses it and the order is delivered, the partner earns **1%** of the goods value **after the 1.5% discount**, excluding the delivery fee. Payout is weekly on UPI.

Cities on the partner record: Lucknow, Kanpur, Gurgaon, Ayodhya, Gorakhpur, or any other name you type.

## Money, in one example

Customer orders ₹10,000 of material and applies `YUSUF50`:

| Step | Amount |
|---|---|
| Goods (delivery excluded) | ₹10,000 |
| Customer discount, 1.5% | ₹150 |
| Net, the commission base | ₹9,850 |
| Partner commission, 1% | ₹98.50 |

Commission is stored only when the order is completed / delivered. A later cancel or refund reverses it. Repeating the same webhook does not credit twice. A payout marked paid reduces the balance.

## Run it locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 43123
```

Open http://127.0.0.1:43123

If `ADMIN_PASSWORD` is unset, the login page shows the local password `conmart-local`. The `.env.example` password is `change-me`.

Yusuf is created on first boot: code `YUSUF50`, city Lucknow, phone and UPI blank.

Simulate a delivered order (second terminal):

```bash
python scripts/simulate_order.py
```

That posts created → accepted → ready → collected → completed for order `9001`, then posts completed again. The first completed event credits ₹98.50 and logs a dry-run WhatsApp message. The retry does not credit again. Add `--cancel` to reverse it, or `--order-id 9008` for a fresh order.

```bash
python scripts/simulate_order.py --cancel
pytest -q
```

## Environment

| Variable | Purpose |
|---|---|
| `ENV` | `development` or `production`. Production refuses to boot without `ADMIN_PASSWORD` and `SECRET_KEY`. |
| `ADMIN_PASSWORD` | Desk login. One shared password. |
| `SECRET_KEY` | Signs the login cookie. |
| `DATABASE_URL` | Default `sqlite:///./data/conmart.db`. A `postgres://` or `postgresql://` URL is used as Postgres (Neon works). |
| `WEBHOOK_SECRET` | If set, Hyperzod must send it as `?secret=` or header `X-Webhook-Secret` or `Authorization: Bearer`. |
| `MESSAGING_MODE` | `dry_run` (default), `whatsapp`, `sms`, or `both`. |
| `MSG91_AUTHKEY` | MSG91 auth key. |
| `MSG91_WHATSAPP_NUMBER` | Integrated WhatsApp sender, with country code. |
| `MSG91_WHATSAPP_TEMPLATE_NAME` | Approved template for a commission credit. |
| `MSG91_WHATSAPP_TEMPLATE_NAMESPACE` | Template namespace, if your MSG91 account still requires it. |
| `MSG91_WHATSAPP_LANGUAGE` | Default `en`. |
| `MSG91_WHATSAPP_PAYOUT_TEMPLATE_NAME` | Weekly statement template. |
| `MSG91_WHATSAPP_REVERSAL_TEMPLATE_NAME` | Cancel / refund template. |
| `MSG91_SMS_TEMPLATE_ID` | MSG91 flow / DLT template id for the SMS fallback. |
| `MSG91_SENDER_ID` | 6-character sender id for SMS. |
| `APP_BASE_URL` | Public URL with no trailing slash, used on the desk’s webhook hint. Production is `https://partner.conmart.in`. |
| `COMMISSION_RATE` | Default `0.01`. |
| `HYPERZOD_API_KEY` | Admin key from Settings → Platform Setup → Webhooks & API Keys. Empty means coupons are not pushed; the partner page shows the manual checklist. |
| `HYPERZOD_TENANT_ID` | Conmart is `9055`. Sent as the `X-Tenant` header. |
| `HYPERZOD_API_BASE` | Default `https://api.hyperzod.app`. |

Dry-run is the default. If `MESSAGING_MODE` is `whatsapp` or `sms` but the auth key, sender number, or template name is missing, the app still only logs. Nothing is sent until those are set. Logged lines show in the server output and on the desk under recent messages.

Messages are skipped for real delivery when the partner has no phone (Yusuf, until you add one). The text is still stored.

## Hyperzod webhook

Public docs used:

- [Order created payload](https://help.hyperzod.com/webhook) — envelope `event` + `payload`, amounts on `cart` and `cart.raw_calculation`, grand total on `order_amount`, `order_status: 1` for a new order. **No coupon field in that sample.**
- [Webhooks & API Keys](https://help.hyperzod.com/webhooks-and-api-keys) — Settings → Platform Setup → Webhooks & API Keys → Create New. The form asks for a name, a URL, and events. It does not document a signature header, so the shared secret lives in the URL.

In Hyperzod:

1. Settings → Platform Setup → Webhooks & API Keys → Create New.
2. Name: `Kaarigar Partner`.
3. URL: copy it from the desk home page. In production it looks like `https://partner.conmart.in/webhooks/hyperzod?secret=YOUR_SECRET`.
4. Events: Order Created, Pending, Accepted, Ready, Collected, Completed, Cancelled, Updated. Add Refunded too if it is in the list.
5. Save, and leave the webhook enabled.

The endpoint `POST /webhooks/hyperzod` stores every body, then tries to read order id, status, coupon, subtotal, discount, delivery fee, delivery tax and grand total. Field names and the numeric status map are in one file: `app/fieldmap.py`. After the first real order, open **Webhooks**, compare the raw JSON with that file, edit the keys if the coupon sits somewhere else, and press **Reprocess**.

Assumed status numbers (the docs do not publish them): 1 pending, 2 accepted, 3 ready, 4–5 collected, 6 completed, 7–8 cancelled, 9–10 refunded. An event name such as `order.completed` wins over the number.

If a partner code is present but the payload has no discount field, the app assumes the 1.5% coupon (`ASSUME_COUPON_DISCOUNT_RATE` in `fieldmap.py`). Set that to nothing if Hyperzod’s subtotal is already net of the discount. An explicit discount, including 0, is never replaced by the assumption.

## Hyperzod coupons

Saving a partner creates or updates their coupon when `HYPERZOD_API_KEY` and `HYPERZOD_TENANT_ID` are both set. Pausing or blocking the partner turns that coupon off. It is not deleted. A code change updates the same coupon instead of making a second one. **Retry Hyperzod sync** on the partner page runs it again.

What the API actually supports:

- The published [JS SDK](https://github.com/hyperzod/hyperzod-sdk-js) only reads storefront coupons: `GET /store/v1/promotional/coupons` and `GET /store/v1/promotional/coupons/available`. Those routes reject POST.
- MindCloud’s published Hyperzod actions (merchants, products, orders) include no coupon action.
- The tenant admin app does write coupons, on `https://api.hyperzod.app`, with headers `X-API-KEY` and `X-Tenant`:
  - `GET /admin/v1/promotional/coupons/list`
  - `POST /admin/v1/promotional/coupons/create`
  - `POST /admin/v1/promotional/coupons/update`
  - `POST /admin/v1/promotional/coupons/status` with `{id, is_active}`
  - `POST /admin/v1/promotional/coupons/delete` (this desk does not delete)
- A missing or invalid key returns `403 Invalid API Key`. The coupon document is the admin form’s section list: order discount, `percentage` `1.5` with no `max_discount_amount`, public, all merchants, all customers, empty order types and payment methods, no minimum, null usage limits, no end date, and combinable flags all false. The title is `Kaarigar Partner – <Name>`.

Without the key, the partner is still saved and the page shows **Create this coupon in Hyperzod manually** with those same values. Sync status on the partner is `manual`, `synced`, or `failed`.

## Purchase and inventory

Open **Purchase** on the desk, or sign in with the warehouse password. Warehouse staff see bills, stock, suppliers and the audit log. They do not see partner commissions, payouts or UPI.

A supplier tax invoice is entered as one bill: supplier (name, address, GSTIN, state), invoice number (unique per supplier), date, e-way bill, buyer’s order, dispatch, and lines with description, batch, HSN, qty, unit, rate, discount % and GST. Tax is CGST+SGST when the supplier’s state code matches the warehouse (Lucknow is `09`, Uttar Pradesh) and IGST otherwise. Round-off goes to the nearest rupee, which is how the sample Vaibhav Enterprises invoice reaches ₹2,74,683. That photo and the field list live in [`docs/samples/`](docs/samples/vaibhav-enterprises-invoice.json). Bill photos are stored on disk. OCR is a hook only (`app/inventory/ocr.py`); it is not called yet.

Lines can be linked to a Hyperzod product, left as non-stock, or created on the spot. A supplier’s item text is remembered, so the next bill suggests the same product. New products continue the `PRD-xxxx` series. Create calls `POST /merchant/v1/catalog/product/create` with category, prices, GST, HSN, and `product_inventory` set to the bill quantity. Categories come from `GET /merchant/v1/catalog/product-category/list`.

Stock writes are absolute. For each product the app re-reads `product_inventory` from `GET /merchant/v1/catalog/product/view`, adds the quantity, and sends `POST /merchant/v1/catalog/product/stock/updateCountBulk` in batches of 200. It then re-reads and marks the line **verified** or **mismatch**. A failed write is queued and retried with backoff (30s, 2m, 10m, 30m, 2h, 6h, up to 8 tries). A timeout is checked before it is written again. Two people posting the same product take a lock so the read-modify-write cannot overlap. Voiding a posted bill subtracts the quantity the same way, and only for lines that actually landed. Every step is in the audit log: who, when, before, after.

The same API key as coupons is sent as `x-api-key`, with `x-tenant: 9055`. `HYPERZOD_AUTH_MODE=bearer` sends `Authorization: Bearer` instead, and does not send both.

### Turn on live stock sync

Dry run is the default. Posting a bill fills the ledger and does not change Hyperzod.

1. Set `HYPERZOD_API_KEY`. Confirm `HYPERZOD_TENANT_ID=9055`, `HYPERZOD_MERCHANT_ID=6aafe99acb3e573746044b52`, and `HYPERZOD_AUTH_MODE=api_key`.
2. Leave `STOCK_SYNC_DRY_RUN=1`. Post one real bill. The line should say dry run, and the ledger should show current `product_inventory` plus the quantity. Hyperzod’s stock count must be unchanged.
3. Set `STOCK_SYNC_DRY_RUN=0` and redeploy (or restart locally).
4. Open that posted bill and press **Retry sync**. The app re-reads stock and adds the quantity once, then re-reads to verify. Pressing it again does not add the quantity a second time.
5. Void subtracts it. A dry-run bill that was already voided is not pushed live later.

`updateCountBulk` had not been exercised against the live store when this was added, which is why dry run stays on until you do the check above. Product create is held back by the same flag: the screen stores the payload and shows a preview until dry run is off.

Set `WAREHOUSE_PASSWORD` only as a bootstrap. Day-to-day sign-in is a staff account: name, mobile number, role (warehouse, accountant, or admin), godowns and city, with an Argon2id password. Warehouse staff see receipts, transfers and live stock for their godowns. They do not open payments or the partner desk.

**Live inventory** (`/purchase/stock`) reads the whole store catalog. It walks `catalog/product/list` page by page and uses `product_inventory` (from the list row, or from the product view when the list omits it). The screen shows the photo, SKU, name, category, price, live stock, last purchase rate and godown split. Search, category and sort apply to that cached copy, and Excel exports the same rows. Open a product for Specifications and Q&amp;A. Those are saved into the product description (`language_translation` key `description`): a "Full product details" block for the labelled specs, and an "FAQ" block of Q: / A: pairs. That is the text the website and app show. `CATALOG_WRITE_DRY_RUN=1` keeps the edit on this desk. Set it to 0 to send `POST /merchant/v1/catalog/product/update`. **Refresh from store** and a background pass every `CATALOG_REFRESH_SECONDS` (default 15 minutes) only read. Purchase orders, goods receipts and bills pick items from this list and show the current count. Stock still changes only through the existing re-read, write and verify path.

`STOCK_POST_ON` is `bill` or `grn` (default `bill`), so a receipt and its bill never both add the same quantity. `STOCK_VALUATION` is `average` or `fifo`.

On Render, `BILL_UPLOAD_DIR=/data/uploads` keeps photos on the disk. New tables are created on boot.

## How to use pictorial

On a product page, an admin can make a black-and-white “how to use” picture and attach it as an extra photo. The cover, price, stock, and listing status are not changed. The tab is hidden unless `HOWTO_ENABLED=1`. It stays off until you set that.

The admin chooses **Web search** (the manufacturer’s page or TDS, and the link is kept) or **I’ll explain** (Hindi, English, or Hinglish). Steps are drafted in English and Hindi. They must be confirmed before a picture is drawn. Each step is line art with no text in the art. Numbers, captions, and the Conmart mark are drawn in the app with Noto Sans and Noto Sans Devanagari. The preview has to look right before **Attach**.

Attach uploads the PNG, reads the full product, and sends that full product to `POST /merchant/v1/catalog/product/update` with the new image appended and `is_cover` false. A copy of the product is saved on the desk first. `CATALOG_WRITE_DRY_RUN=1` (the default) saves the preview and does not write to the store. `HOWTO_DAILY_CAP` limits how many pictures one product can generate per day.

Keys are read from the environment only. If one is missing, the page says which variable to set and does not call that provider. Nothing in this flow is tied to a city. The picture belongs to the product.

| Variable | Purpose |
|---|---|
| `HOWTO_ENABLED` | `1` shows the tab. Default `0`. |
| `HOWTO_LLM_API_KEY` | Key for the step writer. |
| `HOWTO_LLM_BASE_URL` | OpenAI-compatible chat API. Default `https://api.openai.com/v1`. |
| `HOWTO_LLM_MODEL` | Model name for that API. Required when the feature is on. |
| `HOWTO_IMAGE_API_KEY` | Key for line art. |
| `HOWTO_IMAGE_BASE_URL` | OpenAI-compatible image API. Default `https://api.openai.com/v1`. |
| `HOWTO_IMAGE_MODEL` | Image model name. Required when the feature is on. |
| `HOWTO_IMAGE_QUALITY` | Sent as `quality` when set. Default `low`. Leave empty to omit it. |
| `HOWTO_SEARCH_API_KEY` | Key for web search. |
| `HOWTO_SEARCH_BASE_URL` | Tavily-compatible `POST /search`. Default `https://api.tavily.com`. |
| `HOWTO_DAILY_CAP` | Pictures per product per day. Default `4`. |

The Docker image installs `libraqm` so Hindi shapes correctly. The fonts are in `app/howto/fonts/` under the SIL Open Font License.

## MSG91

WhatsApp sends a template, not free text. Submit these to Meta through MSG91, then put the approved names in the env vars and set `MESSAGING_MODE=whatsapp`.

Commission (`MSG91_WHATSAPP_TEMPLATE_NAME`), variables in this order, edited in `commission_components()` in `app/messaging.py`:

```
Kaarigar Partner: Aapke code {{1}} se ₹{{2}} ka order deliver hua. Commission: ₹{{3}}. Aapka kul balance: ₹{{4}}. Payment {{5}} ko UPI par.
```

Reversal (`MSG91_WHATSAPP_REVERSAL_TEMPLATE_NAME`), same five slots: code, order id, commission adjusted, balance, payout day.

```
Kaarigar Partner: Aapke code {{1}} ka order {{2}} cancel ho gaya. Commission ₹{{3}} adjust ho gaya. Aapka kul balance: ₹{{4}}. Payment {{5}} ko UPI par.
```

Payout (`MSG91_WHATSAPP_PAYOUT_TEMPLATE_NAME`):

```
Kaarigar Partner
{{1}} | Code {{2}}
Hafta: {{3}}
Orders: {{4}}
Is hafte ka commission: ₹{{5}}
UPI: {{6}}
UTR: {{7}}
Payment date: {{8}}
```

The dry-run log stores the full Hinglish statement even when the live template is shorter. Match `payout_components()` if you change the variable order.

SMS fallback: `MESSAGING_MODE=sms` or `both`. Use the same Kaarigar Partner sentences. The flow API is `POST https://control.msg91.com/api/v5/flow` with `var1`–`var5` (code, order value, commission, balance, payout day). Names are in `sms_variables()` in `app/messaging.py`. A new MSG91 auth key often has IP security on; whitelist the host’s outbound IP or the calls fail with 401.

WhatsApp endpoint used: `POST https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/` with header `authkey`.

## Desk

- **Partners** — name, phone, trade, area, pincode, city, UPI, code, status (active / paused / blocked). Paused or blocked partners do not earn on new deliveries. A cancel still reverses commission already credited.
- **Partner page** — ledger, running balance, manual adjustment (no WhatsApp).
- **Orders** — matched codes, plus unmatched if you switch the filter. Manual order entry uses the same credit and reversal rules.
- **Payouts** — who is owed for the selected Mon–Sun week, amount you can edit up to the pending balance, UTR, mark paid, CSV download. One mark-paid per partner per week. A no-order note can be logged without moving money.
- **Webhooks** — raw body, what was extracted, reprocess.
- **Purchase** — supplier bills, stock sync, register, reports, reconciliation. Warehouse login cannot open this list.

## Deploy on Render

The public site is **https://partner.conmart.in**. `APP_BASE_URL` in `render.yaml` is already that URL, so the desk’s webhook hint is `https://partner.conmart.in/webhooks/hyperzod?secret=…`.

Render no longer has a free always-on web service. The blueprint uses a **starter** Docker web service, **one instance**, and a **1 GB disk** mounted at `/data`. The disk holds the SQLite file. A service with a disk cannot be scaled past one instance.

1. Push this repo to GitHub, on branch `main`. `render.yaml` stays at the repository root, next to the `Dockerfile`.
2. In the Render dashboard, choose **New → Blueprint**.
3. Connect GitHub if it is not connected yet, then select this repository. Render reads `render.yaml` from that repo. Leave the Blueprint path as `render.yaml`.
4. When Render asks for values marked `sync: false`, set `ADMIN_PASSWORD`. You can leave the MSG91 variables and `HYPERZOD_API_KEY` empty for the first deploy. `SECRET_KEY` and `WEBHOOK_SECRET` are generated. `HYPERZOD_TENANT_ID` is `9055`. `APP_BASE_URL` is already `https://partner.conmart.in`.
5. Apply the Blueprint. The first deploy builds the Dockerfile. Health check path is `/health`.
6. In the service’s **Settings → Custom Domains**, confirm `partner.conmart.in` (the blueprint requests it). At the DNS host for `conmart.in`, add a **CNAME** for `partner` pointing at the service’s `….onrender.com` hostname. Remove any `AAAA` record on that name. Render issues the certificate after DNS resolves.
7. Open `https://partner.conmart.in`, log in, copy the webhook URL from the home page, and paste it into Hyperzod at **Settings → Platform Setup → Webhooks & API Keys**.
8. Leave `MESSAGING_MODE=dry_run` until the MSG91 templates are approved, then fill the keys and switch the mode. Add `HYPERZOD_API_KEY` the same way when you want coupons created from the desk.

`DATABASE_URL` is `sqlite:////data/conmart.db` and `ENV` is `production`. Do not add a second instance.

A Postgres URL (for example Neon’s free database) works if you change `DATABASE_URL` in the Blueprint. The host still has to stay awake, because a sleeping service misses webhooks.

Schema is created on boot. There is no migration tool yet; if you change columns during early use, stop the service and delete `/data/conmart.db` (that wipes partners and the ledger).

## Layout

```
app/fieldmap.py      coupon keys and order-status numbers — edit this first
app/commission.py    1% of (subtotal − discount), delivery excluded
app/engine.py        credit, reversal, idempotency
app/messaging.py     dry-run, MSG91 WhatsApp, MSG91 SMS
app/inventory/       purchase bills, Hyperzod stock, product create
app/routes/          desk, purchase, and webhook
scripts/simulate_order.py
```

## Open questions

- The public Hyperzod order sample has no coupon field. The first live payload in **Webhooks** will show the real key. Until then, nested `coupon.code` and `coupon_code` are both accepted.
- Completed = status `6` is an assumption. `order.completed` / `delivered` does not need the number. Confirm `6` and `7` against a real completed and cancelled event.
- A partial return fully reverses commission, and the order is flagged. The program says only the returned items should lose commission. Add a manual adjustment for the part that stayed delivered until a payload shows line-level returns.
- If the payload has a subtotal, packaging or other custom charges are not in the commission base. If it only has a grand total, those charges are included after delivery is removed. Confirm which number accounts wants.
- It is not confirmed whether Hyperzod’s subtotal includes GST. The program’s ₹10,000 example is used as given.
- Yusuf’s phone and UPI are unknown.
- The program doc still has placeholders for the support WhatsApp number and email.
- MSG91 template names, namespace, language (`en` vs `hi`), and IP whitelist are not set up yet.
- One mark-paid is allowed per partner per week. If you pay less than the balance, the rest stays pending and is suggested on a later week, not as a second payment on the same week.

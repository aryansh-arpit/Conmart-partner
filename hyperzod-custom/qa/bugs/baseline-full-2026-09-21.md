# CONMART LKO — Full storefront baseline (2026-09-21)

**URL:** https://conmart.hyperzod.me/en  
**Viewport:** 1280×800 CSS px  
**Merchant:** CONMART LKO  
**Observed:** 2026-09-21 10:05–10:10 IST

## Area results

| Area | Result | Notes |
|---|---|---|
| Homepage load | PASS with P3 image issues | Storefront content loaded: header, recommended products, category sections, footer. Product CDN images loaded. Console had no app errors on homepage; one Rewardful warning. A gray store/profile image placeholder is visible near the top and footer `Site logo` is broken. |
| Carousel/banners | PASS (P3 layout issue) | Five banner images loaded and next arrow advanced the track. At desktop, the multi-card track is horizontally clipped at viewport edges/partial cards are visible. |
| Pincode/location gate | PARTIAL / FAIL for direct valid search | Location drawer opens. Existing current address is Prem Nagar/Hazratganj, Lucknow, **226001**, so valid location is selected. Searching exact `226001` returned `No results found`; `000000` also returned `No results found` (expected for invalid). The gate searches area/street text rather than clearly exposing a pincode input. |
| Category browse | PASS | Cement & Binders category opened with product cards, prices, discounts, summaries, and images. Electrical & Lighting also loaded with cards/images. |
| Search | FAIL | Searching `cement` navigated to `/en/search` but the result viewport remained blank. A Sentry request returned HTTP 403 in console. |
| PDP | PASS | Roff Tiles Spacer PDP opened via `?pid=6aafeecb22e7f6d3c40421cd`. Main product image and thumbnail are upright/centered; short summary present. Full product details and Questions & answers accordions both expanded successfully. |
| Cart | PASS | Added one Roff Tiles Spacer (₹60); cart drawer showed quantity 1 and checkout CTA. |
| Checkout/payment | BLOCKED at login | Checkout loaded delivery order type, item, instructions, tip, bill total ₹60, but requires Login before continuing. No payment-method UI was reachable without customer credentials. No payment was attempted. |
| Customer login | PASS UI / auth gate | Login drawer shows email address or phone number and Continue. No Google option (known tenant limitation). No credentials were entered. |
| Admin | PASS session access | `https://conmart.hyperzod.app/dashboard` opened already-authenticated. Orders page loaded and currently shows “There are no records to show”. No Payments/transactions item was visible in the admin navigation; payment methods could not be verified from the surfaced UI. |

## Bugs / issues

### P2 — Direct valid pincode search reports no results
- **Steps:** Open storefront → click location selector → enter `226001` in “Search for area or street name”.
- **Expected:** Lucknow-area pincode accepted/returned a usable location.
- **Actual:** `No results found for “226001”`, despite the current-location entry showing 226001 and the merchant banner claiming Lucknow coverage.
- **URL:** https://conmart.hyperzod.me/en/m
- **Screenshot:** `/workspace/qa/screenshots/2026-09-21_pincode_result.png`

### P2 — Storefront search returns blank page
- **Steps:** Homepage/category header search → enter `cement` → press Enter.
- **Expected:** Search results with construction products.
- **Actual:** Navigates to `https://conmart.hyperzod.me/en/search` and renders a blank content area; console recorded a Sentry envelope 403.
- **Screenshot:** `/workspace/qa/screenshots/2026-09-21_search_cement.png`

### P3 — Missing/placeholder branding images (known)
- **Steps:** Open homepage and scroll to footer.
- **Expected:** Store/profile and footer logo images load.
- **Actual:** Gray placeholder appears in store profile area; footer displays broken `Site logo` image. Header branding is text-only. Logo not installed is a known condition.
- **Screenshots:** `/workspace/qa/screenshots/2026-09-21_home_desktop.png`, `/workspace/qa/screenshots/2026-09-21_carousel.png`

### P3 — Carousel track clips partial cards at desktop edges
- **Steps:** Scroll to carousel near footer; click next arrow.
- **Expected:** Banner slides fit cleanly within the 1280px viewport.
- **Actual:** Slides advance, but the multi-card row shows partial/clipped cards at left/right edges.
- **Screenshot:** `/workspace/qa/screenshots/2026-09-21_carousel_next.png`

### P2 — Guest checkout cannot reach payment methods without credentials
- **Steps:** Add Roff Tiles Spacer → Cart → Checkout.
- **Expected:** Authenticated test session or a clearly documented guest/payment path.
- **Actual:** Checkout loads, then Login is required; payment methods and order-review/place-order controls are not reachable. No credentials were available/entered; no live payment was attempted.
- **Screenshots:** `/workspace/qa/screenshots/2026-09-21_checkout.png`, `/workspace/qa/screenshots/2026-09-21_login.png`

## Image orientation & alignment

- **Recommended products:** Hettich Wicker Basket, JSW Block Grip, Roff Tiles Spacer, and Roff T03 images are upright and centered in equal-height cards. Sample screenshot: `/workspace/qa/screenshots/2026-09-21_home_desktop.png`.
- **Cement & Binders:** Maha PPC, Maha OPC, UltraTech PPC, Ramco OPC, Birla Super OPC, and Birla White Cement images are upright, centered, and not visibly stretched/cropped. `/workspace/qa/screenshots/2026-09-21_category_cement.png`.
- **Electrical & Lighting:** VIP Metal ceiling fan box, VIP Metal Spot Light Box, PVC Casing Capping, Legrand socket, and lower cards are upright/centered with consistent two-column card heights. `/workspace/qa/screenshots/2026-09-21_category_electrical.png`.
- **PDP gallery:** Roff Tiles Spacer main pack shot and thumbnail are upright, centered, and proportionate; no rotation/squashing observed. `/workspace/qa/screenshots/2026-09-21_pdp_roff.png`.
- **Issues:** missing gray store/profile image and broken footer logo (P3 known); carousel edge clipping (P3). No rotated or stretched product shots observed in this sample.

## Screenshots

- `/workspace/qa/screenshots/2026-09-21_home_desktop.png`
- `/workspace/qa/screenshots/2026-09-21_carousel.png`
- `/workspace/qa/screenshots/2026-09-21_carousel_next.png`
- `/workspace/qa/screenshots/2026-09-21_pincode_gate.png`
- `/workspace/qa/screenshots/2026-09-21_pincode_result.png`
- `/workspace/qa/screenshots/2026-09-21_pincode_invalid.png`
- `/workspace/qa/screenshots/2026-09-21_category_cement.png`
- `/workspace/qa/screenshots/2026-09-21_category_electrical.png`
- `/workspace/qa/screenshots/2026-09-21_search_cement.png`
- `/workspace/qa/screenshots/2026-09-21_pdp_roff.png`
- `/workspace/qa/screenshots/2026-09-21_pdp_details_expanded.png`
- `/workspace/qa/screenshots/2026-09-21_pdp_faq_expanded.png`
- `/workspace/qa/screenshots/2026-09-21_cart.png`
- `/workspace/qa/screenshots/2026-09-21_checkout.png`
- `/workspace/qa/screenshots/2026-09-21_login.png`
- `/workspace/qa/screenshots/2026-09-21_admin_dashboard.png`
- `/workspace/qa/screenshots/2026-09-21_admin_orders.png`

## Blockers / safety

- No captcha or blank homepage blocker.
- Customer authentication blocked payment/order verification; credentials were intentionally not invented or entered.
- No real card/UPI payment or live order was submitted.
- Admin was accessible, but there were no orders and no payment-settings/transactions navigation surfaced.

## Updates from Grok Bot (2026-09-21 ~10:13 IST)

- **Pincode P2 reclassified → known platform quirk (P3/doc):** Native location drawer is Places/address search, not a pincode index. Bare `226001` often returns no results even when saved address has that PIN. Workaround: search “Hazratganj Lucknow” / “Prem Nagar Lucknow”. Custom homepage checker is separate Lucknow allowlist.
- **Blank search:** Likely search index misconfigured/empty — not theme. Check admin Search/rebuild; escalate Support if no control. Category browse is workaround.
- **Payments:** Usually Settings → Payments / Gateways or Apps → Razorpay or merchant Settings → Payments. Never configured this project; may need Support.
- **Logo:** Arpit chose Option 2 wordmark — Grok Bot installing into theme (should clear P3 Site logo).
- **Checkout login:** Expected for guests; need test customer OTP from Arpit for payment QA. No box customer session known.


## Fixes landed (Grok Bot) + status

| Item | Status | Notes |
|---|---|---|
| Logo Option 2 wordmark | FIXED | Theme Logo: Desktop/Mobile/Favicon/Footer. Live header shows Conmart mark. Store profile gray square still missing (no upload slot). |
| Search `cement` | FIXED / PASS on recheck | `/en/search?q=cement` returns 5+ results. No rebuild control in admin. |
| Payment methods | FOUND | Path: Settings → Payment Methods (`/settings/paymentmode`). **COD enabled**. Razorpay listed, not configured (untouched). |
| Guest checkout | NOT FOUND | No toggle in Order/Authentication settings. |
| Bare pincode search | DOCUMENTED | Known Places quirk — use area name. |

Screenshots from Grok: `/workspace/conmart-logo-live.png`, `/workspace/qa/fixes/payment-methods.png`, `/workspace/qa/fixes/search-cement.png`

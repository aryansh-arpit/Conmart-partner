# Conmart – Delivery Pricing Research (web only)
_Compiled 28 Sep 2026 (IST). Every number below comes from the linked source. "GAP" means I couldn't find a published figure. Prices are the "starting from" amounts platforms show publicly; the app quote for a real trip will be higher._

---
## 1. Logistics benchmarks (your cost floor per trip)

### Porter – Lucknow (official pages)
| Vehicle | Capacity | Starting fare | Included in base | Source |
|---|---|---|---|---|
| 2-Wheeler | 20 kg | **₹48** | 1.0 km + 25 min of order time; "pricing may vary basis locality"; road tax/parking extra | https://porter.in/two-wheelers/lucknow |
| E-loader | 350 kg | **₹70** | not stated | https://porter.in/rent-mini-trucks-in-lucknow |
| 3-Wheeler | 500 kg | **₹115** | not stated | https://porter.in/rent-mini-trucks-in-lucknow |
| Tata Ace | 750 kg | **₹232** | not stated on Lucknow page | https://porter.in/rent-mini-trucks-in-lucknow |
| Pickup 8ft | 1,250 kg (9×5×6 ft) | **GAP for Lucknow** (not listed on the Lucknow page) | – | capacity from https://porter.in/trucks |

- **Per-km rate: GAP.** Porter doesn't publish per-km rates for any city. Its site only says fares depend on distance, vehicle and locality, and that the app shows the exact quote (https://porter.in/). The trucks page says "Charges for transporting goods via truck start at ₹194 per km", which looks like marketing copy and doesn't fit the ₹232 base fare. Don't rely on it (https://porter.in/trucks).
- **Porter national "booking starts at"** (Google Play listing): 2W ₹40, 3W ₹160, Tata Ace ₹210, **Pickup 8ft ₹300**, Tata 407 ₹625 — https://play.google.com/store/apps/details?id=com.theporter.android.customerapp
- **Nearest-city Pickup 8ft figure:** Delhi page says Pickup 8ft "starting at just ₹310". The same page lists Tata Ace ₹220 in its text and ₹350 in its card, 3W ₹170/₹250, Tata 407 ₹590 — https://porter.in/trucks/delhi
- **Kanpur (expansion city):** 3W ₹180, Tata Ace ₹220, E-loader ₹120 — https://porter.in/trucks/kanpur
- **Historical per-km reference (old, 2018, Chennai):** Ace ₹250 for first 2 km, then ₹18/km; Super Ace ₹300 for first 2 km, then ₹20/km — https://www.thehindubusinessline.com/economy/logistics/porter-launches-mini-truck-service-in-chennai/article64308692.ece
- **Third-party Lucknow estimate (secondary blog, unverified):** Tata Ace base ₹250–350, 8ft truck base ₹450–750; per-km ₹28–45 (mini) and ₹55–90 (medium); waiting ₹40–120 per 30 min; labour ₹350–750 per person — https://www.assureshift.in/blog/tempo-truck-rental-lucknow . Treat these as rough ranges only.

### Rapido (parcel)
- **No official Lucknow rate card found (GAP).** Rapido's Lucknow page only says the fare is shown in the app and depends on distance, time and vehicle — https://rapido.bike/Lucknow/main-page
- A secondary guide gives national parcel ranges of about ₹25–50 base and about ₹8–15/km, with short drops around ₹30–80. It's not official — https://techbii.com/how-much-does-rapido-charge-per-km/
- Anecdote from Lucknow: a parcel booking showed ₹80 in the app (news post) — https://www.linkedin.com/posts/up24network_lucknow-lucknownews-rapido-activity-7437447507149811713-jnD5

### Borzo
- Hyperlocal for business: "from ₹40/₹45", 4 km radius, pickup in 20 min, drop in 30 min — https://borzodelivery.com/in/hyperlocal
- Express from ₹45; end-of-day ₹27 (book before 4 PM) — https://borzodelivery.com/in/blog/porter-vs-borzo-which-courier-is-best-for-business
- **Lucknow coverage unclear (GAP).** That Feb-2025 blog lists only 6 metros, but Borzo has a Lucknow courier-job page (https://borzodelivery.com/in/courier-jobs/courier-job-in-lucknow/bike-delivery).

### Shadowfax
- **No public rate card found (GAP).** The only figure is a secondary estimate of about ₹55 per hyperlocal order, which isn't reliable — https://businessmodelcanvastemplate.com/products/shadowfax-business-model-canvas

---
## 2. Hyperzod – what the docs say is configurable

| Need | Supported? | How / where | Source |
|---|---|---|---|
| **Delivery fee by distance slabs** | YES | Merchant panel › Settings › Delivery. Four types: **None**, **Fixed**, **Set Slabs** (flat fee per distance range, km or miles, with an ETA per slab) and **Per-unit distance** (per-km rate per range, charged cumulatively, with a **base fee** as the minimum) | https://help.hyperzod.com/delivery-fee |
| Delivery tax (e.g. GST on delivery) | YES | Delivery tax % toggle | https://help.hyperzod.com/delivery-fee |
| **Per merchant** | YES | Delivery fee is set per merchant; each merchant can use a different fee type | https://help.hyperzod.com/delivery-fee , https://help.hyperzod.com/order-merchant-panel |
| **Minimum order value** | YES | Merchant › General Settings › Min and Max order value (on subtotal) | https://help.hyperzod.com/order-merchant-panel |
| **Minimum order by distance** | YES | "Subtotal by Distance", e.g. 0–3 km needs subtotal X and 3–6 km needs Y | https://help.hyperzod.com/order-merchant-panel |
| **Free delivery above ₹X** | YES (via promotions) | Offer Builder › **Delivery Fee Discount** ("Free delivery on orders above ₹299"), with a minimum purchase amount. Can be an **Automatic Discount** so no code is needed, and can be limited per merchant, order type, payment method or customer segment | https://help.hyperzod.com/offer-builder |
| **Small-order fee** | YES (via Custom Charges) | Admin › Settings › Order › Custom Charges. Fixed or % charge with **conditional logic on subtotal** (e.g. "if subtotal < €30, add €3"). Can be global or per merchant, and filtered by order type, **payment mode (e.g. COD)** and customer segment | https://help.hyperzod.com/order |
| **Surge / rain fee** | PARTIAL, manual | Docs list "surge charge during rush hours" and "temporary rain fee" as uses of Custom Charges; you switch them on and off. **No automatic time- or demand-based surge is documented (GAP)** | https://help.hyperzod.com/order |
| **Vehicle-type pricing** | Only for the **Pick & Drop** merchant type | Vehicles are set up as "products", each with base buy/sell price and distance-range rates (cost, sell, compare-at). **Not documented for E-commerce stores (GAP)**. A merchant's type can't be changed later | https://help.hyperzod.com/delivery-rates-and-vehicles , https://help.hyperzod.com/add-a-merchant |
| **Per-product / weight-based delivery fee** | **Not documented (GAP)** | Nothing in the delivery-fee docs. Closest option is a custom checkout field shown only for certain categories, which doesn't set a fee | https://help.hyperzod.com/add-a-merchant |
| Zones | Admin/manager access only | Zones split operations by city. **No pricing per zone is documented** | https://help.hyperzod.com/zone-management |
| **Driver tip** | YES | Driver and merchant tips can each be turned on or off. Options: % or fixed presets, a **default** preset, "**Tip Required**" toggle, custom description, limit to certain order types | https://help.hyperzod.com/order |
| **Driver pay (Autozod)** | YES | Driver Earnings builder: **flat per delivery**, **pass-through** (tips and/or delivery fee go straight to the driver), **% of order subtotal**, **distance slabs**, **minimum wage per order**, quick-delivery bonus, hourly. Can be **overridden per driver** | https://help.hyperzod.com/driver-earnings |
| Merchant commission | YES | Separate % + fixed for each order type (delivery, pickup, custom) | https://help.hyperzod.com/add-a-merchant |

**Workaround idea (my inference, not in the docs):** Hyperzod has no weight- or vehicle-based fee for e-commerce stores. One option is to run heavy items (cement, sariya, bricks, tiles) under a separate merchant or order type, e.g. "Custom 2", which the docs say follows the delivery flow and goes to Autozod. That merchant would get its own delivery slabs and minimum order. Test this before relying on it.

---
## 3. Competitor / market charges

| Player | What's published | Source |
|---|---|---|
| **Blinkit** | Free delivery above ₹199 (since 2024). Delivery fee up to ₹30, **handling fee ₹4–11** (introduced 2025), **zero platform fee**; also surge charges | https://www.storyboard18.com/brand-marketing/blinkit-zepto-instamart-raise-fees-as-quick-commerce-goes-mainstream-ws-l-99758.htm (Jun 2026) |
| Blinkit small-cart fee | The fee exists; users report **₹20 small-cart + ₹30 delivery + ₹9 handling on a ₹47 order**. The exact threshold isn't published (GAP). Official FAQ blocked our fetch | https://www.linkedin.com/posts/akash-lal-5a269b124_blinkit-trying-to-order-an-item-worth-47-activity-7483818632901316609-YTFS |
| Instamart / Zepto | Instamart: platform fee ₹2–10, handling about ₹9.8, delivery ₹30, free above ₹199. Zepto: first platform fee ₹2 (2024), ₹15 late-night fee, delivery ₹5–28 above ₹99, later rolled back some fees | Storyboard18 link above |
| **Infra.Market** | **No public delivery fee or minimum order (GAP).** Quote-based B2B model | https://infra.market/ |
| **Brick&Bolt** | Construction contractor, not a materials store. **No delivery-fee data (GAP)** | – |
| **Go BuildMart** (Surat marketplace) | Shipping charges shown at checkout and set per vendor. MOQ set by vendor. "Delivery complete once unloaded up to 10 ft from vehicle" (moving it further is the buyer's job). A search snippet claimed "free delivery above ₹50,000", but **I couldn't find it on their pages. Unverified** | https://gobuildmart.com/terms-and-conditions |
| **SiteSupply (Lucknow)** | Lucknow cement/TMT e-store. Lists cement at ₹335–440/bag and TMT per rod size. Says "no hidden charges or dynamic pricing". **Delivery fee not stated on the page (GAP).** A search snippet claimed free doorstep delivery in Lucknow, but the .co.in page returned an error, so **unverified** | https://sitesupply.in/ |
| Materials Mart (UP), Property Kumbh, RDBPL (Lucknow) | Found, but no delivery fee published or the page timed out (GAP) | https://materielsmart.in/ , https://propertykumbh.com/news/best-building-materials-portal-in-lucknow , https://rdbpl.org/building-material-supply-in-lucknow.php |

---
## 4. Gaps summary
1. Porter per-km rate (any city) and Porter Pickup 8ft base fare for Lucknow aren't published. Get an in-app quote for 3 km, 5 km and 10 km trips from your store for 2W, Ace and Pickup 8ft.
2. No official Rapido, Borzo or Shadowfax rates for Lucknow. Borzo may not operate there.
3. Hyperzod doesn't document weight- or product-based delivery fees, vehicle pricing for e-commerce stores, automatic surge, or zone-based pricing. Confirm with Hyperzod support.
4. No public delivery fee or minimum order for Infra.Market, Brick&Bolt or Lucknow construction-material sellers. Mystery-shop 2–3 local sellers by phone.
5. Blinkit's small-cart threshold isn't published.

# Hyperzod admin audit – 27 Sep 2026, ~10 PM IST (read-only, kuch change nahi kiya)

| Area | Menu path | Abhi ki state |
|---|---|---|
| Payment | Settings → Order Settings → Payment Methods (/settings/paymentmode) | COD ON. Bank Deposit OFF. Custom PG off. Razorpay (aur baaki online gateways) configure/enable nahi. Merchant edit mein "Override admin payment methods" option hai |
| Tenant zone | Settings → Platform Setup → Serviceable Zones | "Lucknow City – CONMART LKO", type radius, Active |
| Merchant zone | Merchants → CONMART LKO → Login → Settings → Serviceable Zone | Radius 20 KM (merchant address search box khali dikhta hai) |
| Delivery charge | Merchant → Settings → Delivery | Fixed ₹0; delivery time text "30 mins" (promise 60 min); delivery tax 0% |
| Min order | Merchant → Settings → Order | Min ₹0, Max ₹0; auto-accept OFF; auto-reject OFF; prep time OFF; notification email/mobile KHALI; order scheduling OFF |
| Store timing | Merchant → Settings → Store Timing | Business hours OFF (00:00–23:59 all days) |
| Tenant order settings | Settings → Order Settings → Order (/settings/order) | Scheduling ON, Driver tip ON (₹5/10/15), Merchant tip OFF, Accept orders ON, Delivery instructions ON, saare order types active (Delivery, Pickup, Pick & Drop, Custom, Custom 2); no custom charges/fields |
| Notifications | Settings → Order Settings → Notifications → Template Settings | Admin/Customer/Merchant – saare order events SMS/Email/Push OFF. Login OTP: SMS OFF, Email ON. Welcome email OFF. Abandoned cart OFF |
| SMS/Email/Push provider | Notifications → Channel Settings → SMS / Email / Push Notification | Koi provider select nahi. MSG91 list mein hai (Configure), Twilio etc. Email: Mailjet/Sendgrid/Brevo/Resend – none. Push: Firebase – not configured |
| Auth | Settings → Access & Roles → Authentication | User Registration ON, Login via verification code ON, User agreement OFF, custom fields OFF, reCAPTCHA OFF |
| Tax/Invoice | Merchants → CONMART LKO → Edit → Taxes | "Include tax in prices" ON, Tax mode = Product Level. GSTIN/invoice setting kahin nahi mila; koi invoice app nahi. Merchant Timezone select nahi (tenant timezone Asia/Kolkata set) |
| Policy pages | Settings → General Settings → Custom Pages | "No pages found". Storefront footer mein sirf "Contact Us" |
| Chat | Settings → General Settings → Chat | Kuch configure nahi |
| Contact | Settings → General Settings → General | CONMART, +91 84179 00834, trade.arpit@gmail.com, Lucknow 226010; street/state khali; tagline "Online Delivery" |
| Webhooks/API | Settings → Platform Setup → Webhooks & API Keys | 4 Hyperzod system webhooks; partner panel webhook NAHI; API keys: none |
| Domain | Settings → Platform Setup → Domain | Locked – "reach out to support" |
| Merchants | Merchants | CONMART LKO + 2 demo "Hyper Store Inc." – teeno Published + Online |
| Coupon | Promotions → Coupons | YUSUF50, Order, 1.5%, Unlimited, used 0, active, start 27 Sep 2026 7:00 PM, no end |

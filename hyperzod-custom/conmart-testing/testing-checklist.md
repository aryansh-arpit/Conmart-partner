# Conmart – 29 Sep Test-Day Checklist

**Store:** https://conmart.hyperzod.me/en/m  ·  **Admin:** https://conmart.hyperzod.app  ·  **Tenant:** 9055
**Rule:** Launch tabhi jab har area PASS ho aur ek poora test order (place → deliver) bina issue ke chal jaaye.
**Kaise bharein:** Har line pe ☐ Pass / ☐ Fail tick karo. Fail ho to "Note" mein screenshot ka naam ya problem likh do.

---

## Pehle yeh chahiye (Arpit se – 29 Sep se pehle)

| # | Kya chahiye | Kis kaam ke liye | Status |
|---|---|---|---|
| P1 | **MSG91** auth key + DLT Sender ID (jaise `CNMART`) + approved OTP template ID | Login OTP SMS. Iske bina koi customer login nahi kar payega, isliye coupon aur checkout bhi nahi | ☐ |
| P2 | **Razorpay** account (Key ID + Key Secret, KYC done) | Online payment (UPI/card). Abhi sirf COD on hai | ☐ |
| P3 | **GSTIN** (CA se) + business ka legal naam + address | GST invoice. Site pe "GST invoice" likha hai, par admin mein GST set nahi hai | ☐ |
| P4 | **Contact details**: WhatsApp no., toll-free (agar hai), support email, dukaan/godown ka address | Chat, Contact Us, policy pages | ☐ |
| P5 | **Policy text** approve karna: Terms, Privacy, Refund/Return, Shipping/Delivery | Custom Pages (abhi ek bhi page nahi bana) | ☐ |
| P6 | **Yusuf ka phone + UPI ID** | Partner panel payout aur WhatsApp message | ☐ |
| P7 | **Delivery charge aur min order ka faisla** (abhi ₹0 delivery, ₹0 min order) | Cart / checkout test | ☐ |
| P8 | **Hyperzod plan ka faisla** (trial ~6 din baaki) + domain `conmart.in` unlock ke liye support ticket | Launch aur custom domain | ☐ |
| P9 | **Render deploy** of partner panel + `partner.conmart.in` DNS (GoDaddy pe CNAME) | Webhook + commission test | ☐ |
| P10 | Ek **test phone number** (real SIM) + ek test delivery address Lucknow mein (20 km ke andar) | Poora test order | ☐ |

> **Top blockers:** P1 (MSG91) ke bina login → coupon → checkout sab ruk jaata hai. P2 (Razorpay) ke bina online payment test nahi hoga. P9 ke bina commission test nahi hoga.

---

## 1. Login / OTP

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 1.1 | Admin: Settings → Order Settings → Notifications → Channel Settings → SMS → **MSG91 → Configure** mein key, Sender ID, template ID daalo | MSG91 select/active dikhe | ☐ Pass ☐ Fail | **MSG91 (P1)** |
| 1.2 | Admin: Notifications → Template Settings → Customer Notifications → **Login OTP** ka SMS toggle ON | Toggle ON (abhi SMS OFF, sirf Email ON hai) | ☐ Pass ☐ Fail | MSG91 (P1) |
| 1.3 | Store pe **Login** dabao, apna mobile number daalo | OTP 30–60 sec mein SMS pe aaye, sender `CNMART` jaisa ho | ☐ Pass ☐ Fail | MSG91 (P1) |
| 1.4 | Sahi OTP daalo | Login ho jaaye, naam/profile dikhe | ☐ Pass ☐ Fail | MSG91 (P1) |
| 1.5 | Galat OTP daalo | Error dikhe, login na ho | ☐ Pass ☐ Fail | MSG91 (P1) |
| 1.6 | Naya number (pehli baar) se sign-up | Account ban jaaye (Settings → Authentication → User Registration = ENABLE hai) | ☐ Pass ☐ Fail | MSG91 (P1) |
| 1.7 | Login box ka text dekho | Abhi "Email address or phone number" likha hai – mobile-only ke liye "Mobile number" hona chahiye | ☐ Pass ☐ Fail | Custom Code save bug (Hyperzod) – support se poochna |
| 1.8 | Logout karke dobara login | Cart/addresses wapas dikhe | ☐ Pass ☐ Fail | MSG91 (P1) |

## 2. Pincode / Service area

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 2.1 | Home pe pincode checker mein Lucknow pincode daalo (jaise 226001, 226010, 226016) | "Delivering to …" hara tick | ☐ Pass ☐ Fail | – |
| 2.2 | Bahar ka pincode daalo (jaise 208001 Kanpur, 110001 Delhi) | "Not available" type message | ☐ Pass ☐ Fail | – |
| 2.3 | Galat format (5 digit / letters) | Error, crash nahi | ☐ Pass ☐ Fail | – |
| 2.4 | Checkout pe address 20 km ke andar (Hazratganj se) | Address accept ho | ☐ Pass ☐ Fail | Zone: "Lucknow City – CONMART LKO", radius, active |
| 2.5 | Address 20 km se bahar (jaise Barabanki) | Checkout pe "not serviceable" | ☐ Pass ☐ Fail | – |
| 2.6 | Weather strip test link kholo: `…/en/m?cmwx=rain` | Rain strip + drops dikhe; normal link pe strip na dikhe (normal mausam mein) | ☐ Pass ☐ Fail | – |

## 3. Search & catalog

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 3.1 | Search: "cement", "ultratech", "pipe", "tile adhesive", "wire" | Sahi products aayein | ☐ Pass ☐ Fail | – |
| 3.2 | Galat spelling: "cemnt", "plyvood" | Kuch relevant aaye ya "no result" saaf dikhe | ☐ Pass ☐ Fail | – |
| 3.3 | Har category (15) kholo – Cement, Electrical, Plumbing, Tiling, Paints, Plywood, Safety… | Products load hon, khali category na ho | ☐ Pass ☐ Fail | – |
| 3.4 | 5 random product pages (PDP) kholo | Photo, MRP vs price, % OFF, accordions (details/FAQ) khulein | ☐ Pass ☐ Fail | – |
| 3.5 | Price check: 5 products ka rate apni rate-list se milao | Rate sahi | ☐ Pass ☐ Fail | – |
| 3.6 | Sort: price low→high / high→low | Sahi order | ☐ Pass ☐ Fail | – |
| 3.7 | Admin: Merchants list dekho | Sirf CONMART LKO customer ko dikhe. **Abhi 2 demo "Hyper Store Inc." merchants bhi Published + Online hain** – launch se pehle hatao/unpublish karo | ☐ Pass ☐ Fail | Arpit ka OK chahiye |

## 4. Cart & min order

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 4.1 | 3 alag products cart mein daalo, qty badhao/ghatao | Subtotal sahi badle | ☐ Pass ☐ Fail | – |
| 4.2 | Item remove karo | Cart update ho | ☐ Pass ☐ Fail | – |
| 4.3 | Delivery charge dekho | Abhi **₹0 fixed** set hai (Merchant → Settings → Delivery). Jo final decide ho woh dikhe | ☐ Pass ☐ Fail | Faisla (P7) |
| 4.4 | Min order se kam ka cart checkout karo | Abhi min order **₹0** hai, isliye koi rok nahi. Agar min order set kiya to warning aani chahiye | ☐ Pass ☐ Fail | Faisla (P7) |
| 4.5 | Delivery time text dekho | Abhi "30 mins" set hai – promise **60 minute** ka hai. Text 60 mins karna hai | ☐ Pass ☐ Fail | Setting change (Arpit OK) |
| 4.6 | Checkout pe **Driver tip** box dekho | Tenant Order settings mein Driver Tip ON hai (₹5/10/15). Chahiye ya nahi – decide karo | ☐ Pass ☐ Fail | Faisla |
| 4.7 | Checkout pe order type dekho | Sirf "Delivery" dikhe (tenant level pe Pickup / Pick & Drop / Custom bhi active hain) | ☐ Pass ☐ Fail | – |
| 4.8 | Schedule order option | Admin mein scheduling ON hai par merchant ki business hours OFF hain, isliye shayad na dikhe – dekho kya aata hai | ☐ Pass ☐ Fail | – |

## 5. Coupon YUSUF50

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 5.1 | Bina login checkout pe coupon lagao | Login maange (expected) | ☐ Pass ☐ Fail | – |
| 5.2 | Login karke `YUSUF50` lagao | **1.5%** discount lage (₹10,000 pe ₹150), delivery pe nahi | ☐ Pass ☐ Fail | MSG91 (login) |
| 5.3 | Checkout coupon list dekho | Note karo: YUSUF50 public list mein dikhta hai ya nahi (coupon "public" set hai) | ☐ Pass ☐ Fail | MSG91 (login) |
| 5.4 | Galat code "YUSUF5" lagao | "Invalid coupon" | ☐ Pass ☐ Fail | MSG91 (login) |
| 5.5 | Order place ke baad Admin → Orders → order kholo | **Coupon code YUSUF50 order details mein dikhe** – screenshot lo | ☐ Pass ☐ Fail | MSG91 (login) |
| 5.6 | Partner panel → Webhooks → woh order kholo | Raw JSON mein coupon code kis key pe hai – note karo (partner panel ke liye zaroori) | ☐ Pass ☐ Fail | Render deploy (P9) |
| 5.7 | Admin → Promotions → Coupons | YUSUF50 ka Usage Count 0 se 1 ho jaaye | ☐ Pass ☐ Fail | – |

## 6. Payment – COD / Online

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 6.1 | Checkout pe payment options dekho | **COD** dikhe (Settings → Order Settings → Payment Methods: sirf COD ON) | ☐ Pass ☐ Fail | – |
| 6.2 | COD se order place karo | Order success page + order number | ☐ Pass ☐ Fail | MSG91 (login) |
| 6.3 | Admin: Payment Methods → **Razorpay** configure karo (Key ID/Secret), toggle ON | Razorpay active | ☐ Pass ☐ Fail | **Razorpay (P2)** |
| 6.4 | UPI se ₹1–10 ka chhota order pay karo | Payment success, order "paid" dikhe | ☐ Pass ☐ Fail | Razorpay (P2) |
| 6.5 | Payment beech mein cancel karo | Order na bane / "payment failed" dikhe, paisa na kate | ☐ Pass ☐ Fail | Razorpay (P2) |
| 6.6 | Online order cancel karke refund | Razorpay dashboard mein refund dikhe | ☐ Pass ☐ Fail | Razorpay (P2) |
| 6.7 | Bank Deposit | OFF hi rehna chahiye (abhi OFF hai) | ☐ Pass ☐ Fail | – |

## 7. Order flow statuses

Admin → Orders → test order kholo aur ek-ek status badlo. Har step ka time note karo.

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 7.1 | Order place hote hi Admin → Orders | Naya order dikhe (Pending/Placed) | ☐ Pass ☐ Fail | – |
| 7.2 | **Accept** karo | Status Accepted; customer app mein update | ☐ Pass ☐ Fail | Auto-accept OFF hai (manual accept) |
| 7.3 | **Ready** karo | Status Ready | ☐ Pass ☐ Fail | – |
| 7.4 | **Picked / Dispatched** karo | Status Picked | ☐ Pass ☐ Fail | – |
| 7.5 | **Completed / Delivered** karo | Status Completed; 60 min ke andar poora hua ya nahi – time likho | ☐ Pass ☐ Fail | – |
| 7.6 | Dusra test order **Cancel** karo | Status Cancelled; customer ko dikhe | ☐ Pass ☐ Fail | – |
| 7.7 | Accept na karo 10 min tak | Auto-reject abhi OFF hai – order pada rahega. Decide karo chahiye ya nahi | ☐ Pass ☐ Fail | – |
| 7.8 | Customer side "My Orders" | Sab status sahi dikhein | ☐ Pass ☐ Fail | MSG91 (login) |

## 8. Notifications

**Abhi ki state:** Admin, Customer, Merchant – teeno ke **saare order notifications (SMS/Email/Push) OFF** hain. Koi email/SMS/push provider configure nahi hai.

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 8.1 | Settings → Order Settings → Notifications → Template Settings: Admin "Order Placed" Email ON karo | Naye order pe Arpit ko email aaye | ☐ Pass ☐ Fail | Arpit ka OK; email provider na ho to Hyperzod default se aata hai ya nahi – test karo |
| 8.2 | Customer: Order Placed / Accepted / Completed / Cancelled – SMS + Email ON | Har status pe customer ko message | ☐ Pass ☐ Fail | SMS ke liye MSG91 (P1) + har event ka DLT template |
| 8.3 | Merchant → Settings → Order → Notification: email + mobile daalo | Abhi dono khali hain – bhar ke test | ☐ Pass ☐ Fail | Contact details (P4) |
| 8.4 | Push notification | Firebase configure nahi hai – web pe skip, app ke time dekhna | ☐ Pass ☐ Fail | Firebase / mobile app |
| 8.5 | Admin panel mein naya order aaye to sound/bell | Sound Settings check karo | ☐ Pass ☐ Fail | – |
| 8.6 | Notifications → Channel Settings → **Show Logs** | Bheje gaye SMS/email ki entry dikhe | ☐ Pass ☐ Fail | – |

## 9. Invoice / GST

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 9.1 | Completed order ka invoice/receipt download karo (customer + admin) | Invoice khule; Conmart naam, address, order items, total | ☐ Pass ☐ Fail | – |
| 9.2 | Invoice pe **GSTIN**, HSN, CGST/SGST breakup | Abhi admin mein GSTIN ka koi setting nahi mila – support se poochna | ☐ Pass ☐ Fail | **GST (P3)** + Hyperzod support |
| 9.3 | Merchant → Edit → Taxes check | "Include tax in prices" ON, Tax Mode = Product Level. Kuch products pe GST % daal ke total check karo | ☐ Pass ☐ Fail | GST (P3) |
| 9.4 | Home page ka "GST invoice" claim | Jab tak GST invoice nahi banta, yeh claim hatana ya CA se baat | ☐ Pass ☐ Fail | GST (P3) |

## 10. Policy pages

**Abhi ki state:** Settings → General Settings → Custom Pages = **"No pages found"**. Footer mein sirf "Contact Us" hai.

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 10.1 | Terms & Conditions page | Bana ho, footer se khule | ☐ Pass ☐ Fail | Policy text (P5) |
| 10.2 | Privacy Policy page | Bana ho, footer se khule | ☐ Pass ☐ Fail | P5 (Razorpay KYC ke liye bhi zaroori) |
| 10.3 | Refund / Return / Cancellation page | Bana ho | ☐ Pass ☐ Fail | P5 |
| 10.4 | Shipping / Delivery policy (60-min, 20 km, charges) | Bana ho | ☐ Pass ☐ Fail | P5 + P7 |
| 10.5 | Contact Us | Phone, WhatsApp, email, address sahi | ☐ Pass ☐ Fail | Contact details (P4). General mein abhi phone +91 84179 00834 + trade.arpit@gmail.com hai, street/state khali |
| 10.6 | Chat (Settings → Chat) | Abhi kuch set nahi – WhatsApp/chat link | ☐ Pass ☐ Fail | P4 |

## 11. Partner panel – webhook + commission credit

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 11.1 | `https://partner.conmart.in/health` kholo | `{"ok": true, ...}` | ☐ Pass ☐ Fail | Render + DNS (P9) |
| 11.2 | Panel login (ADMIN_PASSWORD) | Desk khule, Yusuf · YUSUF50 dikhe | ☐ Pass ☐ Fail | P9 |
| 11.3 | Desk se webhook URL copy → Hyperzod Settings → Platform Setup → **Webhooks & API Keys → Create New** (name "Kaarigar Partner", saare order events) | Webhook list mein 5th row ban jaaye (abhi 4 Hyperzod ke apne webhooks hain) | ☐ Pass ☐ Fail | P9 |
| 11.4 | YUSUF50 wala test order place karo | Panel → Webhooks mein "created" event aaye, Code = YUSUF50 | ☐ Pass ☐ Fail | MSG91 + P9 |
| 11.5 | Order Completed karo | Webhook result "credited"; Yusuf ke ledger mein **1% of (subtotal − 1.5%)** credit. Example: ₹10,000 → ₹98.50 | ☐ Pass ☐ Fail | P9 |
| 11.6 | Raw JSON mein `order_status` number dekho | Completed = **6** hai ya kuch aur? Cancelled = 7/8? `app/fieldmap.py` se milao, galat ho to fix + Reprocess | ☐ Pass ☐ Fail | P9 |
| 11.7 | Wahi webhook dobara aaye (ya Reprocess) | Double credit **na** ho | ☐ Pass ☐ Fail | P9 |
| 11.8 | Dusra YUSUF50 order complete karke phir Cancel | Reversal entry, balance wapas kam | ☐ Pass ☐ Fail | P9 |
| 11.9 | Delivery charge commission mein | Delivery fee commission base mein **nahi** judna chahiye | ☐ Pass ☐ Fail | Delivery charge ₹0 hai – test ke liye thoda charge chahiye |
| 11.10 | Payouts page → Download CSV → Mark paid (UTR daal ke) | Balance 0; payout row "Paid" | ☐ Pass ☐ Fail | Yusuf ka UPI (P6) |
| 11.11 | Messages (dry-run) Desk pe dikhein | Hinglish commission message log ho | ☐ Pass ☐ Fail | Real WhatsApp ke liye MSG91 templates |

## 12. Mobile view

Real phone pe (Android Chrome + agar ho to iPhone Safari) test karo.

| # | Kya karna hai | Expected result | Pass/Fail | Blocked by / Note |
|---|---|---|---|---|
| 12.1 | Home page | Logo, banner, pincode checker, categories – kuch kata/overlap nahi | ☐ Pass ☐ Fail | – |
| 12.2 | Weather strip (`?cmwx=rain`) | Strip readable, drops se button chhupte nahi | ☐ Pass ☐ Fail | – |
| 12.3 | Search + PDP + accordions | Smooth, photos load | ☐ Pass ☐ Fail | – |
| 12.4 | Login OTP auto-fill | OTP SMS se auto-fill ho (Android) | ☐ Pass ☐ Fail | MSG91 (P1) |
| 12.5 | Cart + checkout + address map | Map pe pin lag sake, buttons dabane layak | ☐ Pass ☐ Fail | – |
| 12.6 | Slow network (4G/3G) | Page 5 sec ke andar khule | ☐ Pass ☐ Fail | – |
| 12.7 | Partner panel phone pe | Tables phone pe padhne layak (stack view) | ☐ Pass ☐ Fail | P9 |

---

## Final: Launch sign-off

| Check | ☐ |
|---|---|
| Ek poora COD order: login → YUSUF50 → place → accept → deliver → invoice → commission credit | ☐ |
| Ek online (Razorpay) order + ek refund | ☐ |
| Saare policy pages live | ☐ |
| Demo merchants hide, delivery time 60 min, delivery charge/min order final | ☐ |
| Hyperzod plan le liya, domain conmart.in chalu | ☐ |

**Tester:** ____________  **Date:** 29 Sep 2026  **Sign:** ____________

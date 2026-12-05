# Kaarigar Partner Panel – Arpit ke liye guide

**Kya hai:** Yeh Conmart ka commission desk hai. Har kaarigar (electrician, plumber, painter, carpenter, contractor) ka apna coupon code hota hai. Customer woh code lagata hai to use **1.5% discount** milta hai. Order **deliver (Completed)** hone par kaarigar ko **1% commission** milta hai – discount ke baad wali value pe, **delivery charge chhod ke**. Cancel/refund pe commission wapas kat jaata hai. Payout har **Monday UPI** se, pichhle Mon–Sun ka.

**Example:** ₹10,000 ka maal → 1.5% discount ₹150 → net ₹9,850 → commission **₹98.50**.

**Address (deploy ke baad):** https://partner.conmart.in
**Upar ka menu:** Desk · Partners · Orders · Payouts · Webhooks · (right side) messaging badge + **Log out**

> Yaad rakhein: panel **paisa khud nahi bhejta**. UPI aap apne phone se bhejte ho, panel sirf hisaab rakhta hai aur message log karta hai.

---

## 1. Login

1. https://partner.conmart.in kholo → "Kaarigar Partner" login page aayega.
2. **Admin password** daalo → **Open the desk**.
   - Password wahi hai jo Render pe `ADMIN_PASSWORD` mein set kiya. Ek hi shared password hai (alag-alag users nahi hain).
   - Galat password pe likha aayega: "That password did not match."
   - Laptop pe local chalane par (bina password set kiye) password `conmart-local` hota hai – yeh sirf local ke liye hai.
3. Kaam khatam → upar right **Log out**.

## 2. Desk (home page)

Login ke baad yeh dikhta hai:
- **4 box:** Partners (kitne kaarigar), Pending balance (sabka baaki commission), This week (is hafte ka commission), Webhooks stored.
- **Yellow note:** agar Yusuf (YUSUF50) ka phone ya UPI khali hai to yaad dilata hai – "Add them before Monday's payout".
- **How Monday works** – 3 step ka chhota summary.
- **Webhook URL** – yeh URL copy karke Hyperzod mein daalna hai (niche section 8 dekho). Format: `https://partner.conmart.in/webhooks/hyperzod?secret=...`
- **Recent orders** – last 8 orders (order id, code, status, net, commission).
- **Recent messages** – kaarigar ko jaane wale Hinglish messages. Jab tak MSG91 set nahi hota, yeh sirf **dry-run** (log) hote hain, bheje nahi jaate. Upar right ka badge batata hai mode: "Messages: dry-run" (sirf log), "Messages: keys missing, dry-run" (mode on hai par MSG91 keys adhoori), ya "Messages: whatsapp live" (asli bhej raha hai).

## 3. Naya kaarigar add karna

**Partners → Add partner**

| Field | Kya bharna | Rule |
|---|---|---|
| Name | Kaarigar ka naam | Zaroori |
| Coupon code | Jaise `RAMESH50` | Zaroori, 3–20 letters/digits, unique ho (dobara use nahi ho sakta) |
| Phone | 10-digit mobile | Khali chhod sakte ho. Khali ho to message bheja nahi jaata (sirf log) |
| UPI ID | Jaise `ramesh@okaxis` | Khali chhod sakte ho, par payout ke liye chahiye |
| Trade | Electrician / Plumber / Painter / Carpenter / Contractor / Other | List se chuno ya khali |
| Status | active / paused / blocked | paused/blocked ko naye orders pe commission nahi milta |
| City | Lucknow, Kanpur, Gurgaon, Ayodhya, Gorakhpur ya koi bhi naam | Zaroori |
| Area | Jaise Indira Nagar | Optional |
| Pincode | 6 digit | Optional |

Save karte hi partner ka page khulta hai.

**Search:** Partners page pe naam, code, phone, area ya city se dhoondh sakte ho. List mein har partner ka status, Hyperzod coupon status aur balance dikhta hai.

**Edit:** Partner ka naam click → **Details** section mein badlo → **Save changes**. Code badalne ka asar sirf naye orders pe hota hai.

**Yusuf:** Pehli baar panel chalu hote hi Yusuf apne-aap ban jaata hai – code `YUSUF50`, city Lucknow, phone aur UPI khali. Inko bharna hai.

## 4. Coupon auto-create (Hyperzod mein)

Partner save karte hi panel Hyperzod mein uska coupon banane/update karne ki koshish karta hai – **sirf tab jab Render pe `HYPERZOD_API_KEY` aur `HYPERZOD_TENANT_ID` (9055) set hon**.

- Partner page pe **"Hyperzod coupon"** box mein status dikhta hai:
  - **synced** – coupon Hyperzod mein ban gaya/match karta hai.
  - **manual** – API key set nahi hai. Box ke neeche **"Create this coupon in Hyperzod manually"** checklist aati hai: Promotions → Coupons → Create, Order discount, code, 1.5% (no max cap), Public = Yes, All merchants, All customers, no minimum, unlimited usage, no end date, combinable = No.
  - **failed** – koshish hui par save nahi hua; reason wahin likha hota hai.
- **Retry Hyperzod sync** button – dobara try karta hai.
- Partner ko **paused/blocked** karo to uska coupon Hyperzod mein **off** ho jaata hai (delete nahi hota).
- Code badlo to wahi coupon update hota hai, naya nahi banta.

> **Abhi ki state:** Hyperzod admin (Settings → Platform Setup → Webhooks & API Keys → API Keys) mein **koi API key nahi bani hai**. Isliye abhi status "manual" aayega – naye kaarigar ka coupon haath se banana padega (jaise YUSUF50 banaya tha). Auto-create chahiye to wahan ek API key banakar Render pe `HYPERZOD_API_KEY` mein daalni hogi.

## 5. Ledger (hisaab-kitaab)

Partner page → **Ledger** section. Har entry mein: When (date), Kind, Note, Amount, Balance (running).

Entry ke types:
- **credit** – order Completed hua, commission juda.
- **reversal** – order cancel/refund hua, commission wapas kata.
- **adjustment** – order ki amount badli, ya aapne manual entry ki.
- **payout** – aapne "Mark paid" kiya, balance kam hua.

Upar partner ke naam ke neeche **total balance** dikhta hai. Neeche **Orders** section mein us partner ke saare orders (status, net, on books).

Same order ka webhook do baar aaye to bhi commission **ek hi baar** judta hai.

## 6. Manual entries

### (a) Manual adjustment (partner page pe)
Kab: partial return, galti sudhaarni, bonus.
- **Amount (₹):** `+25` jodne ke liye, `-50` ghatane ke liye (0 nahi chalega).
- **Note:** zaroori – jaise "Partial return on order 9001".
- **Add adjustment** → ledger mein "adjustment" entry. Iska WhatsApp message **nahi** jaata.

> Partial return pe panel poora commission reverse kar deta hai aur order flag hota hai. Jo maal deliver raha uska commission manual adjustment se wapas jod do.

### (b) Manual order (Orders → Manual order)
Kab: jab Hyperzod ka webhook miss ho gaya ho.
- Hyperzod order id, Partner code (list se), Status (Pending / Accepted / Ready / Collected / Completed-delivered / Cancelled / Refunded), Order date, Subtotal (discount se pehle, delivery ke bina), Discount (khali chhodo to 1.5% maan leta hai), Delivery fee, Grand total (optional), Delivery city, Note.
- **Save order** → wahi rules lagte hain: Completed pe credit, Cancel/Refund pe reversal, double credit nahi.

**Orders page:** default "Matched to a partner" dikhata hai; "All stored orders" chuno to bina code wale orders bhi dikhte hain. Order id ya code se search.

## 7. Weekly payout (har Monday)

**Payouts** page kholo.
1. Week: **Previous / Next / This week** buttons se pichhla Mon–Sun chuno. (Monday ko pichhle hafte ka payment hota hai.)
2. Har kaarigar ka card: This week, Pending balance, Phone, UPI.
3. **Download CSV** – us hafte ki file (`conmart-payouts-YYYY-MM-DD.csv`) columns: name, phone, code, city, upi_id, week_start, week_end, week_commission, pending_balance, suggested_payout, already_paid, utr. Isse UPI bhejne mein aasaani.
4. Apne phone/bank se kaarigar ko **UPI bhejo**.
5. Panel mein card pe:
   - **Amount** – suggested amount pehle se bhara hota hai; kam kar sakte ho, par pending balance se zyada nahi.
   - **UTR / reference** – UPI ka UTR number daalo (optional, par daalna achha hai).
   - **Mark paid** → confirm. Balance kam ho jaata hai, card pe "Paid ₹… on date, UTR …" aa jaata hai, aur Hinglish statement message log hota hai.
6. Rules: ek kaarigar ka ek hafte mein **sirf ek** mark-paid. Kam diya to baaki agle hafte suggest hoga.
7. Jis active kaarigar ka us hafte koi order nahi – **"No delivered orders"** box se **Log no-order note** (balance nahi badalta, sirf message log).

## 8. Webhook log

**Webhooks** page: Hyperzod se aaya har POST yahan save hota hai (repeat bhi).
- List: When, Event, Order, Code, Result. Order id, code ya result se search. Latest 100 dikhte hain.
- Kisi row pe click → **Webhook #N**:
  - **What we read** – event, order_id, status, raw_status, coupon_code, subtotal, discount, delivery_fee, delivery_tax, grand_total, net, commission, discount_assumed, city (+ warnings).
  - **Raw body** – Hyperzod ka poora JSON.
  - **Reprocess with current field map** – mapping theek karne ke baad dobara chalao (double credit nahi hota).

**Hyperzod mein webhook lagana (ek baar):** Hyperzod admin → Settings → Platform Setup → **Webhooks & API Keys** → Webhooks → **Create New** → Name `Kaarigar Partner`, URL = Desk wala webhook URL, events: Order Created, Pending, Accepted, Ready, Collected, Completed, Cancelled, Updated (Refunded ho to woh bhi) → Save, enabled rakho.
> Abhi wahan sirf Hyperzod ke apne 4 webhooks hain (Marketing App, Delivery Integrations, Thermal Printer, Update Order Delivery Provider). Kaarigar Partner wala abhi nahi laga.

**29 Sep ko pehle real order ke baad zaroor check karo:**
- Raw JSON mein **coupon code** kis key pe hai? (Panel abhi `coupon_code` aur `coupon.code` dono padh leta hai.)
- **Completed** ka `order_status` number **6** hai? **Cancelled** 7/8? (Yeh andaaza hai, `app/fieldmap.py` mein hai.) Galat ho to developer se fieldmap.py theek karwao, phir **Reprocess**.
- Subtotal mein GST included hai ya nahi.

## 9. Messages (WhatsApp/SMS)

- Default mode **dry_run**: message ka text ban ke Desk pe "Recent messages" mein dikhta hai, bheja nahi jaata.
- Real bhejne ke liye Render pe MSG91 key + approved WhatsApp templates (commission, reversal, payout) daal ke `MESSAGING_MODE=whatsapp` (ya `sms` / `both`) karna hoga.
- Partner ka phone khali ho to message kabhi nahi jaata, sirf save hota hai.

---

### Quick FAQ
- **Commission kab judta hai?** Sirf jab order Completed/Delivered ho.
- **Delivery charge pe commission?** Nahi.
- **Paused partner ka purana order cancel hua?** Tab bhi commission reverse hoga.
- **Galti se credit ho gaya?** Partner page → Manual adjustment mein minus amount + note.
- **Panel band hua/sleep hua to?** Webhook miss ho sakta hai – isliye Render pe always-on (starter) plan hai. Miss hua to Orders → Manual order.

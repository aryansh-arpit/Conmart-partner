# Kaarigar Partner – Sign-up Form (Google Form ready)

**Form title:** Conmart Kaarigar Partner Program – Join karein / Join Now

**Form description:**
> Kaarigar Partner baniye aur har delivered order par 1% commission kamaiye. Aapke customer ko aapke code se 1.5% discount milega. Payment har hafte UPI par.
> Become a Conmart Kaarigar Partner and earn 1% commission on every delivered order. Your customers get 1.5% off with your code. Weekly UPI payouts.
> Madad ke liye / For help: [WhatsApp number]

---

## Section 1 – Aapki jaankari / Your details

| # | Question (Hinglish / English) | Google Form type | Required | Options / Validation |
|---|---|---|---|---|
| 1 | Aapka poora naam / Your full name | Short answer | Yes | – |
| 2 | Mobile number (WhatsApp wala) / Mobile number (on WhatsApp) | Short answer | Yes | Regex: `^[6-9][0-9]{9}$` – "10 digit ka sahi number daalein / Enter a valid 10-digit number" |
| 3 | Kya yahi number WhatsApp par hai? / Is this number on WhatsApp? | Multiple choice | Yes | Haan / Yes; Nahi – alag number dunga / No – I'll share another number |
| 4 | WhatsApp number (agar alag hai) / WhatsApp number (if different) | Short answer | No | Same regex as Q2 |
| 5 | Aapka kaam / Your trade | Multiple choice | Yes | Electrician; Plumber; Painter; Carpenter (Badhai); Mason (Mistri); Tile/Marble fitter; Welder/Fabricator; Chhote contractor / Small contractor; Other (with text) |
| 6 | Kitne saal se yeh kaam kar rahe hain? / Years of experience | Multiple choice | No | 0–2; 3–5; 6–10; 10+ |

## Section 2 – Aapka area / Your area

| # | Question | Type | Required | Options / Validation |
|---|---|---|---|---|
| 7 | Shehar / City | Dropdown | Yes | Lucknow; Other (hum jaldi aa rahe hain / coming soon) |
| 8 | Area / Mohalla / Locality | Short answer | Yes | – |
| 9 | Pincode | Short answer | Yes | Regex: `^[0-9]{6}$` |
| 10 | Aap mahine mein lagbhag kitne sites/customers par kaam karte hain? / Roughly how many sites/customers do you work on per month? | Multiple choice | No | 1–5; 6–15; 16–30; 30+ |

## Section 3 – Payment / Payout

| # | Question | Type | Required | Options / Validation |
|---|---|---|---|---|
| 11 | UPI ID (commission isi par aayega) / UPI ID (commission will be paid here) | Short answer | Yes | Regex: `^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$` – "Sahi UPI ID daalein, jaise naam@okaxis / Enter a valid UPI ID, e.g. name@okaxis" |
| 12 | UPI account kiske naam par hai? / Name on the UPI account | Short answer | Yes | – |

## Section 4 – Code aur sehmati / Code & consent

| # | Question | Type | Required | Options / Validation |
|---|---|---|---|---|
| 13 | Code ke liye pasand ka naam (sirf first name) / Preferred name for your code (first name only) | Short answer | No | Help text: "Code aapke first name + 2 digit hoga, jaise RAJU25. Final code Conmart dega. / Your code will be your first name + 2 digits, e.g. RAJU25. Conmart will assign the final code." |
| 14 | Conmart ke baare mein kaise pata chala? / How did you hear about Conmart? | Multiple choice | No | Dusre kaarigar se / Another kaarigar; Conmart team se / Conmart team; WhatsApp; Dukaan / Shop; Other |
| 15 | Main Conmart Kaarigar Partner Program ke terms maanta/maanti hoon. / I agree to the Conmart Kaarigar Partner Program terms. | Checkbox | Yes | "Haan, main sehmat hoon / Yes, I agree" (link to terms from program.md) |
| 16 | Conmart mujhe WhatsApp par code, offers aur payout statement bhej sakta hai. / Conmart may send me my code, offers and payout statements on WhatsApp. | Checkbox | Yes | "Haan / Yes" |

**Confirmation message (after submit):**
> Dhanyavaad! Aapka form mil gaya hai. Verification ke baad aapka Partner code WhatsApp par bhej diya jaayega.
> Thank you! We've received your form. Your Partner code will be sent on WhatsApp after verification.

---

## Team notes (form mein nahi dikhana / not shown on the form)

- Form responses ko Google Sheet se link karein, phir approved partners ko `partner-tracker.xlsx` → **Partners** sheet mein copy karein.
- Code banane ka rule: first name (uppercase, sirf A–Z) + 2 digit, jaise RAJU25. Pehle Partners sheet mein check karein ki code already na ho.
- Partner ID format suggestion: CP-0001, CP-0002, …
- Status: Pending → Active (code bhejne ke baad) → Paused/Blocked (zaroorat padne par).

# Device QA checklist

Use a phone-width viewport and a desktop viewport. Do not send SMS, WhatsApp, email, or push during this pass.

## First visit
- [ ] Location sheet opens with **Delivery across Lucknow, anywhere**
- [ ] Use current location works when GPS is allowed
- [ ] Denied GPS shows the denied message and still lets you pick an area or PIN
- [ ] Unlisted Lucknow PIN is accepted while served-PIN enforcement is **all Lucknow**
- [ ] No **20 km**, **60–90**, or free-delivery wording
- [ ] Voice button stays hidden

## Catalog
- [ ] Products with no photo show the placeholder
- [ ] Cards and PDP include srcset / renditions
- [ ] Out-of-stock items stay visible, faded, with **Out of Stock**, in-stock first
- [ ] Group cards show **From ₹X** from the cheapest in-stock member

## Orders
- [ ] COD checkout still works
- [ ] Order page and Track show **Need help**
- [ ] Support case can be opened without a phone number
- [ ] Invoice view does not allocate a new invoice number
- [ ] While GSTIN is empty, GST invoice copy says billing details are not finalised

## Admin
- [ ] Missing-image report lists products with no photo
- [ ] Support inbox can reply by email channel
- [ ] Reports and daily reconciliation are read-only
- [ ] Hours stay unenforced and cutoff text stays hidden until the owner sets them
- [ ] Unloading note stays off by default
- [ ] Distance fee engine stays off
- [ ] No support phone number is shown

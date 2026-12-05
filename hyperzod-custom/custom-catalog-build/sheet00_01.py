import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import Workbook
from styles import *

wb = Workbook()
ws = wb.active
ws.title = "00_ReadMe"
COLS = 6
banner(ws, "CONMART — Customize Your Stuff  |  Options database  |  29 Nov 2026 (Asia/Calcutta)", COLS)
ws.merge_cells("A2:F2")
ws["A2"] = (
    "Yeh sheet abhi STORE par upload nahi hui hai. Sirf database + plan hai. "
    "Arpit rates bharne ke baad hi Hyperzod par category/products banayenge. "
    "Koi bhi EXAMPLE price as-is upload mat karna — woh market research ke rough figures hain, Conmart ke rates nahi."
)
ws["A2"].fill = fill_orange
ws["A2"].font = font_bold
ws["A2"].alignment = wrap
ws.row_dimensions[2].height = 48
for i in range(1, 7):
    ws.cell(2, i).fill = fill_orange
    ws.cell(2, i).border = thin

ws.merge_cells("A3:F3")
ws["A3"] = "Sheets is workbook mein"
ws["A3"].font = font_h2

for c, h in enumerate(["Sheet", "Kya hai", "Kaun bhare", "Colour / note"], 1):
    ws.cell(4, c, h)
style_header(ws, 4, 4)
ws.freeze_panes = "A5"
ws.auto_filter.ref = "A4:D16"

rows = [
    ("00_ReadMe", "Yeh guide + customer flow + important limits", "Read only", ""),
    ("01_Hyperzod_Rules", "Hyperzod addons/CSV/API kya support karta hai, kya nahi", "Read only", ""),
    ("02_Products", "13 custom products, category 'Customize Your Stuff' mein", "Arpit: lead time, GST, install include?", "Green = Arpit bharo"),
    ("03_Addon_Groups", "Har product ke option groups (size, material, finish, hardware)", "Arpit: group add/remove notes", ""),
    ("04_Options", "Har selectable choice (teak, 3x7, 32mm, PU polish, etc.)", "Arpit: Arpit_Addon_Price_INR (green)", "Yellow = EXAMPLE only"),
    ("05_Standard_Sizes", "Standard openings, running feet (chaukhat) aur sq ft (door/grill/gate)", "Arpit: sizes add/change", ""),
    ("06_Price_Guide", "Market rates with real sources — rough only", "Read only; Conmart rate nahi", "Yellow = rough market"),
    ("07_Price_Worksheet", "Size x material calculation; Arpit apna per-rft / per-sqft rate daale", "Arpit: green rate columns", "Yellow example rate / total"),
    ("08_Images_Needed", "Kaunsi photos chahiye (hero + 50x50 variant thumbs)", "Arpit: photos / status", ""),
    ("09_CSV_Template", "Hyperzod import columns. Product.ID blank. Status = inactive.", "Prices ke baad finalize", "Abhi placeholder 0 prices"),
    ("10_Arpit_Inputs", "Jo cheezein Arpit se chahiye — checklist", "Arpit fill", "Green"),
    ("11_Upload_Checklist", "Jab prices aa jayein, store par kaise lagana hai (abhi mat karo)", "After approval", ""),
]
for i, r in enumerate(rows, 5):
    for c, v in enumerate(r, 1):
        ws.cell(i, c, v)
        paint_row(ws, i, 4)

ws.merge_cells("A19:F19")
ws["A19"] = "Customer ko site par kaisa dikhega (recommended flow)"
ws["A19"].font = font_h2
flow = [
    "1. Category khole: Customize Your Stuff.",
    "2. Item chune — Wooden Chaukhat, Iron Chaukhat, WPC Chaukhat, Flush Door, Teak/Hardwood Door, Iron Door, Glass Door, Grill, Gate, Window, Railing, Rolling Shutter, ya Other Custom Work.",
    "3. Product page par Hyperzod addons step-by-step dikhenge (required groups skip nahi ho sakte): material/wood type, standard size (3x7, 3.5x7, 4x7, ...), section/thickness, colour/finish/polish, hardware. Jo choice price badhati hai, uska extra amount option ke saath dikhega; total add-to-cart se pehle update hota hai.",
    "4. Agar size list mein nahi hai, 'Custom size' chune aur Product Instructions box mein exact height, width, thickness/section, wall depth (deewar ki motai) feet-inch mein likhe. Photo chahiye ho to checkout par category-scoped upload field laga sakte hain.",
    "5. Add to cart -> checkout -> order punch. Standard size + listed options par price instant hai (base + selected addon prices). Custom size par price ek MINIMUM / 'from' amount ho sakti hai — final amount measurement ke baad adjust karna pad sakta hai (Hyperzod khud height x width x rate calculate nahi karta).",
]
r = 20
for line in flow:
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
    ws.cell(r, 1, line).alignment = wrap
    ws.cell(r, 1).font = font_body
    ws.row_dimensions[r].height = 42 if len(line) > 160 else 28
    r += 1
r += 1
ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
ws.cell(r, 1, "Sabse zaroori limits (please read)").font = font_h2
r += 1
limits = [
    "Hyperzod addon ka price FIXED extra hota hai, base price ke upar add hota hai. Koi built-in formula nahi hai jaise (2 x height + width) x rate, ya height x width x rate. Isliye standard sizes ko pehle se price karke options mein daalna padega (07_Price_Worksheet isi liye hai).",
    "Product Instructions sirf free-text notes hain (jaise pizza pe 'no olives'). Number field, inch validator, ya auto-price nahi milta. Docs yeh nahi kehte ki instructions ko required banaya ja sakta hai — custom size ke liye checkout custom field (category-scoped, required) zyada reliable hai.",
    "Store ki '60 minutes delivery' custom fabrication par apply nahi honi chahiye. Lead time product description mein clearly likhna hoga. Per-product delivery ETA customer ko dikhe, yeh verified nahi — Hyperzod se poochhna hoga. Order Scheduling available hai (service-style date/time).",
    "Abhi store ke 667 products sab FLAT price hain, kisi mein addons/instructions nahi hain, aur kai items ki max quantity 1 hai. Custom products par inventory tracking band (made-to-order), max qty kam se kam 10, status pehle inactive.",
    "EXAMPLE prices market sources se rough hain (kai India-wide, sirf kuch Lucknow listings). Inhe Conmart selling price mat samjho. GST, fitting, transport, hardware aksar alag hote hain — Price_Guide mein noted hai.",
]
for line in limits:
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
    ws.cell(r, 1, line).alignment = wrap
    ws.cell(r, 1).font = font_body
    ws.row_dimensions[r].height = 58
    for i in range(1, 7):
        ws.cell(r, i).fill = fill_pink
        ws.cell(r, i).border = thin
    r += 1
widths(ws, {"A": 28, "B": 78, "C": 42, "D": 36, "E": 18, "F": 18})
finish_sheet(ws, "1:1")
ws.sheet_properties.tabColor = "1B365D"

# ---- rules sheet ----
ws = wb.create_sheet("01_Hyperzod_Rules")
banner(ws, "Hyperzod — native support (research, 29 Nov 2026). Store READ-ONLY check. Kuch change nahi kiya.", 4)
for c, h in enumerate(["Topic", "What Hyperzod supports (documented or observed)", "Source", "Implication for Conmart"], 1):
    ws.cell(2, c, h)
style_header(ws, 2, 4)

rules = [
    ("Product Options / Addons",
     "Catalog > Product (or Catalog > Product Options, then 'Add Existing' on a product). Option Type = Single (one choice) or Multiple (multi-select). Required = yes/no. Limit total quantity / Enable Range min,max. Each Variant has: name, price (ADDED on top of product base selling price), cost price, max quantity, description, image (docs: 50x50 px).",
     "help.hyperzod.com/add-a-product",
     "Yahi native configurator hai. Size, wood type, finish, hardware sab yahi se. Price fixed add-on hai, formula nahi."),
    ("Multi-level (nested) addons",
     "A variant can have a sub-option that appears only after that variant is selected (e.g. Size 3x7 then Wood type). Nesting can continue. Addon price/availability can depend on the selected parent variant (feature announced 4 Dec 2025).",
     "help.hyperzod.com/add-a-product; hyperzod.com/news/refine-your-catalog-with-multi-level-addons",
     "RECOMMENDED for accurate pricing: Size -> Material (full price on the nested material, for that size). Section/finish can stay top-level with deltas if needed. Import syntax is picky (see CSV sheet)."),
    ("Reusable option library",
     "Create an option once under Catalog > Product Options; reuse via Add Existing.",
     "help.hyperzod.com/add-a-product",
     "Share only when prices are identical (e.g. a common colour list with +0). Do NOT share a priced '3x7' option across teak chaukhat and iron chaukhat — rates differ."),
    ("CSV import of options",
     "Merchant panel > Catalogue > Import. Mandatory: Product Name, Selling Price, Cost Price, Product Category. Product.ID MUST be blank for new products. Option columns: Option1.Name, Option1.Type (Single/Multiple), Option1.Enable_Range (YES/NO), Option1.Range (min,max or 0,0), Option1.Required (Yes/No), Option1.View (LIST or CARD), Option1.Variants. Variant string: VariantName,Price,MinQty,MaxQty,Description,ImageURL ; (semicolon between variants). Nested: { child_option,type,required,\"[min,max]\",view,list( var1,... ) }. Empty fields must keep commas. Then review/confirm import.",
     "help.hyperzod.com/csv-product-import",
     "Best bulk path. Nested CSV is fragile — after Arpit fills 07_Price_Worksheet we will generate a validated CSV. Import as Status=inactive first."),
    ("Merchant API (auth required)",
     "Authenticated merchant API exists: merchant/v1/catalog/product/create|update|list|import, and merchant/v1/catalog/product-option/create|update|list|duplicate. No public unauthenticated create-product API found.",
     "Observed in Hyperzod merchant app JS (not a public help article)",
     "CSV or admin UI is the practical path."),
    ("Store (public) product payload",
     "GET https://api.hyperzod.app/store/v1/catalog/products?merchant_id=... and .../catalog/products/getById?id=... with header x-tenant: conmart.hyperzod.me. Observed: has_product_options (bool), product_pricing.type (all 667 current products = 'flat'), product_pricing.dynamic_measurement_value/unit/formatted (all null), product_quantity min/max, is_inventory_enabled. getById on current products had NO product_options array and NO product_instruction_enabled field (none enabled). Storefront JS: if has_product_options OR product_instruction_enabled, Add opens the addon/instructions side panel (ItemAddonConfirm / addItem).",
     "Live store API, 29 Nov 2026 (read-only). Merchant id 6aafe99acb3e573746044b52. 17 categories, 667 products, 0 with addons.",
     "After upload we can verify options on getById. dynamic_measurement looks unused/undocumented — DO NOT rely on it unless Hyperzod confirms."),
    ("Cart behaviour",
     "Store cart: POST /store/v1/cart, GET /store/v1/cart. Selected addons posted as nested product_options with option_id + quantity (and children.product_options). product_instruction is stored on the cart line. Webhook order.created cart_items include product_options[] and meta.custom_form[].",
     "Storefront JS + help.hyperzod.com/webhook",
     "Native add-to-cart already carries options + notes onto the order. A custom JS configurator is unnecessary for standard sizes and would be fragile (theme updates; may not work in a future app)."),
    ("Product Instructions",
     "Per-product toggle. Customer can type special instructions when adding to cart (docs example: 'Extra cheese, no olives').",
     "help.hyperzod.com/add-a-product",
     "Use for exact custom dimensions and site notes. Not a structured size form. Not listed as a CSV column — likely enable manually after import. Required-or-not is undocumented."),
    ("Checkout custom fields",
     "Settings > Order > Checkout Custom Fields (global), or Admin > Merchants > Edit Merchant > Custom Checkout Fields. Can be required. Can be limited by order type AND by product category (e.g. only if cart has a product from 'Customize Your Stuff'). File Upload is a documented field type (ID verification example). Full field-type list is not clearly published (text is implied; do not assume number/date without checking the admin UI).",
     "help.hyperzod.com/order ; help.hyperzod.com/add-a-merchant",
     "Recommended: required 'Opening photo / size note' field scoped only to this category, so regular cement orders are unaffected."),
    ("Area / sq ft pricing",
     "Not documented as a product price mode. Delivery has Fixed / Slabs / Per Unit (distance), which is NOT product area pricing. API has product_pricing.type and dynamic_measurement_* but every live Conmart product is type=flat and measurement=null. Current storefront bundle has no sqft / dynamic_measurement handling.",
     "help.hyperzod.com/delivery-fee; live API 29 Nov 2026",
     "Pre-price standard sizes. For custom sizes use a minimum price + instructions, then adjust if needed. Ask Hyperzod if a measurement price type can be enabled."),
    ("Pay-on-quote / deposit",
     "No 'pay on quote' product type found in help center. Workarounds: (a) product priced as booking advance; (b) Order Approval (GLOBAL — holds ALL orders, including regular q-commerce — usually a bad fit once the store is live); (c) staff follow-up after a custom-size order.",
     "help.hyperzod.com/order (Order Approval)",
     "Do not turn on global Order Approval just for custom items. Prefer instant priced standard sizes; treat custom-size as min price + follow-up."),
    ("Form builder",
     "Store API: GET /store/v1/form-builder/{service}/{type}. Boot payload form_builder.auth is currently []. SDK has FormBuilder.getCustomForm. Not documented as a customer product configurator.",
     "Boot API + storefront JS",
     "Arpit said no separate form. We are not using this or partner.conmart.in for the customer flow."),
    ("Order scheduling / lead time",
     "Order Scheduling lets the customer pick date/time at checkout; docs say enable it for service merchants. Product availability scheduler exists in merchant panel. A store-level delivery time (e.g. 60 min) is separate and would still confuse custom work if shown.",
     "help.hyperzod.com/order ; help.hyperzod.com/merchant-app",
     "Put lead time on each product. Confirm with Hyperzod whether prep time can be per product / hidden from the 60-min promise."),
    ("Current Conmart catalog (observed)",
     "17 categories (Cement, Electrical, Plumbing, Tiling, Paints, Plywood, Door & Glass Hardware, Services & Charges, etc.). No 'Customize Your Stuff' category yet. No chaukhat/door-leaf/grill/gate products (only hardware like hinges, locks, glass handles). All 667 products: flat price, has_product_options=false, many max_quantity=1, inventory often 1.",
     "Live catalog API 29 Nov 2026",
     "New category + 13 products to be added later. Do not copy max qty 1 or inventory 1 onto made-to-order items."),
]
for i, row in enumerate(rules, 3):
    for c, v in enumerate(row, 1):
        ws.cell(i, c, v)
        paint_row(ws, i, 4)
    ws.row_dimensions[i].height = 78
widths(ws, {"A": 28, "B": 78, "C": 42, "D": 48})
finish_sheet(ws)
ws.sheet_properties.tabColor = "1B365D"

path = "/workspace/custom-catalog-build/partial.xlsx"
wb.save(path)
print("saved", path)

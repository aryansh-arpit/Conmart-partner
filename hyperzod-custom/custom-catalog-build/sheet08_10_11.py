import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from openpyxl.worksheet.datavalidation import DataValidation
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")

# ---- images ----
ws = wb.create_sheet("08_Images_Needed")
banner(ws, "Images still needed. Hyperzod product images: PNG/JPEG, docs say 512x512. Addon/variant images: docs say 50x50 (very small — still send a clear crop). Green = Arpit status.", 8)
headers = ["SKU / item", "Image role", "What to shoot or supply", "Required for go-live?", "Suggested filename", "Min size / notes", "Status (Arpit)", "Link or file name once ready"]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 8)
images = [
    ("CATEGORY: Customize Your Stuff", "Category tile / icon", "One clear tile: chaukhat + door / tools, Conmart colours, no text clutter.", "Yes, or a temporary icon", "cat-customize-your-stuff.jpg", "Square, >=512 px"),
    ("CUST-WOOD-CHAUKHAT", "Product hero + 2 gallery", "Installed teak/sal chaukhat in a wall; end-cut of section; optional 3-sided vs 4-sided diagram.", "Yes (hero at least)", "prod-wood-chaukhat-hero.jpg", "512x512+ ; lifestyle ok if cropped square"),
    ("CUST-WOOD-CHAUKHAT", "Variant thumbs (CARD wood type)", "Teak, sal, sheesham, rubberwood sample blocks / section cuts.", "If View=CARD; else optional", "var-wood-teak.jpg etc.", "Docs: 50x50 for option image; supply larger and we can resize"),
    ("CUST-WOOD-CHAUKHAT", "Finish swatches", "Primer, enamel, PU polish close-ups.", "Optional", "var-wood-finish-*.jpg", "50x50 after crop"),
    ("CUST-IRON-CHAUKHAT", "Product hero + gallery", "Installed Japani/GI chaukhat; profile close-up; colour options.", "Yes (hero)", "prod-iron-chaukhat-hero.jpg", "512x512+"),
    ("CUST-IRON-CHAUKHAT", "Variant thumbs", "16g vs 18g profile if visually distinct; colour swatches.", "Optional / CARD", "var-iron-chaukhat-*.jpg", "50x50 after crop"),
    ("CUST-WPC-CHAUKHAT", "Product hero + section cuts", "WPC frame installed (bathroom is ideal) + each section size end-cut.", "Yes (hero)", "prod-wpc-chaukhat-hero.jpg", "512x512+"),
    ("CUST-FLUSH-DOOR", "Product hero + finish faces", "3x7 flush door; MR plain vs laminate vs veneer faces.", "Yes (hero)", "prod-flush-door-hero.jpg", "512x512+"),
    ("CUST-TEAK-DOOR", "Product hero + timber + designs", "Plain teak door, one carved/designer if offered, timber grain close-up.", "Yes (hero)", "prod-teak-door-hero.jpg", "512x512+"),
    ("CUST-IRON-DOOR", "Product hero + designs", "Plain, jali, designer, double-leaf examples from Arpit's actual work.", "Yes (hero)", "prod-iron-door-hero.jpg", "512x512+"),
    ("CUST-GLASS-DOOR", "Product hero + types", "Framed swing, frameless patch, sliding — if all are offered.", "Yes (hero)", "prod-glass-door-hero.jpg", "512x512+"),
    ("CUST-MS-GRILL", "Product hero + designs", "Simple window grill, designer, balcony — from Arpit's sites if possible.", "Yes (hero)", "prod-grill-hero.jpg", "512x512+"),
    ("CUST-MS-GATE", "Product hero + designs", "Basic, designer/CNC, sliding. Real installed photos preferred.", "Yes (hero)", "prod-gate-hero.jpg", "512x512+"),
    ("CUST-WINDOW", "Product hero + materials", "Aluminium sliding, uPVC, MS window examples.", "Yes (hero)", "prod-window-hero.jpg", "512x512+"),
    ("CUST-RAILING", "Product hero + types", "MS balcony, staircase, SS, glass+SS if offered.", "Yes (hero)", "prod-railing-hero.jpg", "512x512+"),
    ("CUST-SHUTTER", "Product hero", "Shop-front rolling shutter, preferably one motorised if offered.", "Yes (hero)", "prod-shutter-hero.jpg", "512x512+"),
    ("CUST-FABRICATION", "Product hero", "A collage or workshop/site photo of mixed custom work (Arpit's fabrication).", "Yes (hero)", "prod-fabrication-hero.jpg", "512x512+"),
    ("How-to graphic (optional, in product description)", "Size guide image", "Simple diagram: how to measure opening width, height, wall depth for a chaukhat.", "Strongly recommended", "guide-measure-opening.jpg", "Landscape ok inside description HTML"),
]
for i, row in enumerate(images, 3):
    for c, v in enumerate(list(row) + ["", ""], 1):
        ws.cell(i, c, v)
    paint_row(ws, i, 8, green={7, 8})
    ws.row_dimensions[i].height = 36
widths(ws, {"A": 28, "B": 28, "C": 52, "D": 22, "E": 32, "F": 28, "G": 18, "H": 28})
finish_sheet(ws)
ws.sheet_properties.tabColor = "6941C6"

# ---- Arpit inputs ----
ws = wb.create_sheet("10_Arpit_Inputs")
banner(ws, "Arpit se yeh cheezein chahiye before anything is created on Hyperzod. Green = fill. Store abhi change nahi karna.", 6)
headers = ["#", "Needed from Arpit", "Why it matters", "Where to fill in this file", "Arpit answer", "Done?"]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 6)
inputs = [
    ("1", "Per-unit selling rates for each Rate code in 07_Price_Worksheet (INR/rft or INR/sq ft), for the woods, gauges, grades and designs he actually sells.",
     "Hyperzod cannot calculate area/rft itself. These rates become the nested addon prices.", "07_Price_Worksheet column G (and notes in H)"),
    ("2", "Which products / woods / designs he actually offers. Delete Burma teak, Tata Eazyfit, rubberwood, glass+SS, motorised shutters, etc. if he does not do them.",
     "Avoid showing options he cannot fulfil.", "02_Products, 04_Options, 05_Standard_Sizes notes"),
    ("3", "Default section for wooden and WPC chaukhat, and deltas (or full rates) for 5x3, 6x3 and each WPC section.",
     "Section changes timber/WPC cost a lot. A single default rate is wrong for a 6 inch frame.", "07 rates + 04_Options Section rows"),
    ("4", "Custom-size MINIMUM price per product (the amount charged when the customer picks Custom size).",
     "Otherwise a custom order can punch at INR 0 / only base price.", "04_Options Custom size rows, column J"),
    ("5", "4-sided frame extra: exact rule (extra width x rate) or a flat extra he is happy with.",
     "A single flat extra is only approximate across 2.5 ft and 5 ft openings.", "04_Options Frame type + note here"),
    ("6", "Finish, colour, hardware, installation: included in the rate, or paid extras? If extras, his add-on amounts.",
     "Stops double-charging or giving free fitting by accident.", "04_Options Finish / Extras / Hardware, column J"),
    ("7", "Iron/steel door: is the price door-only or door+frame set? His INR/sq ft or per-size prices (no reliable market INR/sq ft found).",
     "Customers will otherwise compare apples to oranges.", "02_Products GST/install column + 07 R-IRON-DOOR"),
    ("8", "MS railing rate (INR/rft or INR/sq ft — pick one unit and stick to it).",
     "Public listings use mixed units; we did not invent a mid-rate.", "07 R-RAIL-MS"),
    ("9", "Lead time in days for each product (site-made wood vs Japani frame vs fabrication vs glass).",
     "These are not 60-minute SKUs. Time must be written on the product.", "02_Products column Suggested lead time"),
    ("10", "Are selling prices GST-inclusive? GST % if exclusive. Is transport inside the Lucknow 20 km area included?",
     "Headline market rates usually exclude GST.", "02_Products GST / install included?"),
    ("11", "Booking minimum for CUST-FABRICATION, and whether a site-visit fee exists.",
     "Catch-all product cannot go live at INR 0.", "02_Products base price + 04_Options work type / site visit"),
    ("12", "Standard sizes to add or drop (e.g. 2.75x7, 80x32 inch, extra gate widths).",
     "Keep the list short enough that customers can choose quickly.", "05_Standard_Sizes last column"),
    ("13", "Photos: hero image per product, wood/colour/design thumbs, a 'how to measure opening' diagram if possible.",
     "CARD view and conversion. Docs: 512x512 product, 50x50 option thumbs.", "08_Images_Needed status columns"),
    ("14", "Does Conmart install / fit, or only supply the item? Any service-area limit for installation vs 20 km delivery?",
     "Installation options should not appear if he does not install.", "Here + Extras groups"),
    ("15", "Payment: full prepaid, COD, or booking amount now + balance after measurement? (Razorpay was listed earlier but left untouched; COD was enabled as of Sep 2026 — confirm current.)",
     "Custom-size jobs may need a deposit policy even though Hyperzod has no native pay-on-quote.", "Here"),
]
for i, (n, need, why, where) in enumerate(inputs, 3):
    ws.cell(i, 1, n); ws.cell(i, 2, need); ws.cell(i, 3, why); ws.cell(i, 4, where)
    ws.cell(i, 5, ""); ws.cell(i, 6, "")
    paint_row(ws, i, 6, green={5, 6})
    ws.row_dimensions[i].height = 48
dv = DataValidation(type="list", formula1='"Not started,In progress,Done,Not offered"', allow_blank=True)
ws.add_data_validation(dv)
dv.add(f"F3:F{2+len(inputs)}")
widths(ws, {"A": 6, "B": 54, "C": 40, "D": 36, "E": 36, "F": 16})
finish_sheet(ws)
ws.sheet_properties.tabColor = "067647"

# ---- checklist ----
ws = wb.create_sheet("11_Upload_Checklist")
banner(ws, "Do this only AFTER Arpit fills rates and says yes to upload. This research pass did not change the store.", 5)
headers = ["Step", "Action", "Where", "Status", "Notes"]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 5)
steps = [
    ("0", "Do not import 09_CSV_Template as it stands (placeholder 0 prices, inactive, incomplete nested addons).", "This workbook", "Blocked until rates filled", ""),
    ("1", "Arpit completes 10_Arpit_Inputs and green rate/price cells. Remove options he does not offer.", "10 + 07 + 04", "", ""),
    ("2", "Regenerate a validated Hyperzod CSV with nested Size->Material full prices from column L of 07_Price_Worksheet, plus custom-size minima, finish/hardware deltas. Keep Product.ID blank. Status=inactive. Selling/Cost = agreed base (0 or 1).", "New CSV (to be made later)", "", ""),
    ("3", "Create category 'Customize Your Stuff' in Hyperzod (Catalog > Product Category). Upload category tile image. Do not point DNS or change Coming Soon.", "Merchant / admin catalog", "", "Category does not exist today (17 categories observed)."),
    ("4", "Import CSV (Merchant panel > Catalogue > Import). Review & Confirm. Fix validation errors in the on-screen sheet before confirm.", "help.hyperzod.com/csv-product-import", "", "If 0 cost/sell is rejected, switch base to 1."),
    ("5", "For each new product: enable Product Instructions; turn inventory tracking OFF (or set a high dummy stock); min/max qty 1-10; confirm required option groups; add remaining extras if not in CSV; set lead time in the description (Hinglish + English).", "Product edit screen", "", "Instructions column is not in the public CSV docs."),
    ("6", "Optional but recommended: merchant-level Checkout Custom Field, required, scoped to this category only — 'Opening photo / exact size note' (file upload + text if both exist). Do not add this as a global field on cement orders.", "Admin > Merchants > Edit merchant > Custom Checkout Fields", "", "File upload is documented. Confirm text+file in the UI."),
    ("7", "Upload hero images and option thumbs. Use LIST view until thumbs are ready.", "Product media + option images", "", "Docs: 512x512 product, 50x50 option."),
    ("8", "Test on https://conmart.hyperzod.me ONLY (not www.conmart.in if still Coming Soon). Test: required options block add-to-cart; price changes with size/wood; instructions appear on the cart/order; custom size minimum works; a normal cement SKU is unchanged. Do not place a live order while Accept Orders is off, and do not turn Accept Orders on without Arpit's yes.", "Testing URL + admin order view", "", "Accept Orders is disabled on purpose."),
    ("9", "Ask Hyperzod support the open questions (see below) if anything fails (0-price import, required instructions, per-product lead time vs 60-min banner, measurement pricing).", "Hyperzod North / support", "", ""),
    ("10", "Only after Arpit's yes: set products to active. Keep Coming Soon / Accept Orders policy as he has set it.", "Product status", "", "Do not go live with example market prices."),
]
for i, row in enumerate(steps, 3):
    for c, v in enumerate(row, 1):
        ws.cell(i, c, v)
    paint_row(ws, i, 5, green={4})
    ws.row_dimensions[i].height = 48
nr = 3 + len(steps)
open_q = (
    "Open questions for Hyperzod support: "
    "(a) Can Product Instructions be marked required? Is there a CSV field for it? "
    "(b) Does product_pricing.dynamic_measurement / a non-flat price type exist for INR/sq ft or INR/rft, and can Conmart use it? "
    "(c) Can a product show its own lead time / hide the store's 60-minute delivery promise? "
    "(d) Confirm checkout custom fields: field types available, and category-scoped file upload + text together. "
    "(e) Will import accept Selling Price 0 and Cost Price 0? "
    "(f) Any official store/cart API docs for adding items with product_options (only needed if we ever build a custom widget)?"
)
ws.merge_cells(start_row=nr, start_column=1, end_row=nr, end_column=5)
ws.cell(nr, 1, open_q)
ws.cell(nr, 1).alignment = wrap
ws.cell(nr, 1).font = font_body
ws.row_dimensions[nr].height = 80
for c in range(1, 6):
    ws.cell(nr, c).fill = fill_pink
    ws.cell(nr, c).border = thin
dv2 = DataValidation(type="list", formula1='"Not started,Blocked,In progress,Done,Skipped"', allow_blank=True)
ws.add_data_validation(dv2)
dv2.add(f"D3:D{2+len(steps)}")
widths(ws, {"A": 8, "B": 70, "C": 42, "D": 28, "E": 42})
finish_sheet(ws)
ws.sheet_properties.tabColor = "B42318"

wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("08 10 11 ok")

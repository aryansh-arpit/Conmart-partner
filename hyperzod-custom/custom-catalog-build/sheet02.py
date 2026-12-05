import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("02_Products")
PCOLS = 16
banner(ws, "Products to create under new category: Customize Your Stuff. Green columns = Arpit fills. Do not upload until prices are filled.", PCOLS)
headers = [
    "SKU", "Product name (EN)", "Product name (HI / Hinglish)", "Type group",
    "Short description (storefront)", "Pricing unit", "Base selling price (INR)",
    "Base price note", "Example market context (NOT our price)", "Cost price (INR)",
    "Min qty,Max qty", "Inventory tracking", "Enable Product Instructions",
    "Suggested lead time (days) — ARPIT", "GST / install included? — ARPIT",
    "Import status (first upload)",
]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, PCOLS)
ws.row_dimensions[2].height = 40

products = [
    ("CUST-WOOD-CHAUKHAT", "Wooden Chaukhat (Door Frame)", "Lakdi ki chaukhat", "Frame",
     "Custom wooden door frame (chaukhat/chowkat). Choose wood, opening size, section and finish. 3-sided (no sill) or 4-sided (with dehleez). For non-standard openings choose Custom size and write exact H x W and wall depth in instructions.",
     "INR / running foot (members). Qty for a 3-sided frame = 2xH + W.",
     0, "Keep base = 0. Put the full frame price on Size->Wood nested addons (see 07_Price_Worksheet).",
     "India-wide teak frames often quoted ~Rs 600-900+/rft; sal ~Rs 350-650/rft (Studio Matrx, June 2026, before fitting/GST). Lucknow hardwood listing e.g. Rs 350/ft (IndiaMart).",
     "", "1,10", "OFF (made to order)", "YES", "", "", "inactive"),
    ("CUST-IRON-CHAUKHAT", "Iron / Japani Chaukhat (Steel Door Frame)", "Lohe / Japani chaukhat", "Frame",
     "Pressed steel / Japani / GI door frame. Choose gauge/type, opening size, 3- or 4-sided, colour. Custom size: write exact dimensions and wall depth in instructions.",
     "INR / running foot, or sometimes quoted per set. Worksheet uses rft.",
     0, "Base = 0. Price on Size->Gauge/type addons.",
     "Lucknow IndiaMart listings commonly ~Rs 60-140/ft (Tata Eazyfit listed Rs 60/ft; Japani often ~Rs 90-132/ft). Units and gauge vary — confirm before using.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-WPC-CHAUKHAT", "WPC Chaukhat (Door Frame)", "WPC chaukhat", "Frame",
     "Termite- and water-resistant WPC door frame. Good for bathrooms and damp openings. Choose section, size and colour.",
     "INR / running foot (or factory set). Worksheet uses rft.",
     0, "Base = 0. Price on Size->Section addons.",
     "Lucknow listings ~Rs 120-175/ft typical; one 6x2.5 inch listing at Rs 467/ft (section matters a lot).",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-FLUSH-DOOR", "Flush Door (Engineered Wooden Shutter)", "Flush door / engineered lakdi ka patta", "Door leaf",
     "IS 2202-style flush shutter only (frame is a separate product). Choose size, thickness, grade (MR/BWR/BWP) and finish (plain / laminate / veneer).",
     "INR / sq ft of shutter (H x W). Also commonly quoted per piece for 3x7.",
     0, "Base = 0. Price on Size->Grade/finish addons.",
     "Studio Matrx June 2026: commercial/MR ~Rs 1,200-2,200 per 3x7 shutter, both-side laminate ~Rs 3,000-5,500, veneer designer ~Rs 5,500-9,000+. CenturyPly 2025 list (national, setkar.in): ~Rs 202-396/sq ft by brand/thickness. Frame, hardware, GST extra.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-TEAK-DOOR", "Solid Teak / Hardwood Door", "Sagwan / solid lakdi ka darwaza", "Door leaf",
     "Solid wood door leaf (shutter only). Choose timber (teak / sal / sheesham), size, thickness and polish. Carved/designer as an add-on. Frame sold separately.",
     "INR / sq ft of leaf.",
     0, "Base = 0. Price on Size->Timber addons.",
     "Studio Matrx June 2026, India-wide, leaf only: teak ~Rs 800-1,500+/sq ft (carved much higher); other solid wood ~Rs 800/sq ft or Rs 10,000-25,000+/door. One Lucknow IndiaMart designer teak listing at Rs 1,550/sq ft — single vendor listing, not a market average.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-IRON-DOOR", "Iron / Steel Door", "Lohe ka darwaza", "Door leaf / set",
     "MS / GI steel door. Choose single or double, size, sheet gauge, design (plain / jali / designer) and colour. Confirm with Arpit whether quote is door-only or frame+door set.",
     "INR / sq ft, or per set. Worksheet uses sq ft; also show set-style market context.",
     0, "Base = 0. Price on Size->Design/gauge addons.",
     "Studio Matrx June 2026: pressed/galvanised steel sets ~Rs 8,000-25,000 (India-wide, indicative). Per-sq-ft Lucknow door rates not independently confirmed in this research — Arpit must fill.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-GLASS-DOOR", "Toughened Glass Door", "Glass ka door", "Door / system",
     "Toughened glass door. Choose type (framed swing, frameless patch, sliding), glass thickness, size, tint/frosting and frame material (aluminium / uPVC). Not recommended as the only external security door.",
     "INR / sq ft of opening (system).",
     0, "Base = 0. Price on Size->Type/thickness addons.",
     "Studio Matrx June 2026: toughened framed/frameless systems ~Rs 450-1,200/sq ft (India-wide). Frame, fittings, GST usually part of 'system' or extra — confirm.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-MS-GRILL", "Iron Grill (Window / Balcony)", "Lohe ki jaali / grill", "Fabrication",
     "MS window or balcony grill. Choose type, opening size, bar size, design and finish (primer / enamel / powder coat).",
     "INR / sq ft.",
     0, "Base = 0. Price on Size->Design addons.",
     "Lucknow vendor listing: Indian Steel, Bijnaur — iron window grill Rs 380/sq ft (simple/modern, 10 mm, powder coated; MOQ 100 sq ft listed). Other cities/designs will differ.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-MS-GATE", "Iron Gate", "Lohe ka gate", "Fabrication",
     "MS main / side gate. Choose single, double or sliding; size; design (basic / designer / CNC); finish. Automation as add-on.",
     "INR / sq ft.",
     0, "Base = 0. Price on Size->Design addons.",
     "Lucknow: Anaika Enterprises guide — basic Rs 250-350/sq ft, designer Rs 400-600, automatic from Rs 700/sq ft (marketing page, not a formal quote). Other Lucknow listings for MS/CNC gates often Rs 600-950/sq ft (Vaishno Mata Enterprises).",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-WINDOW", "Window (Aluminium / uPVC / MS)", "Window — aluminium / uPVC / loha", "Window",
     "Made-to-size window. Choose material, type (sliding / casement / fixed), size, glazing and colour. Mosquito mesh optional add-on.",
     "INR / sq ft of opening.",
     0, "Base = 0. Price on Size->Material/type addons.",
     "Studio Matrx: uPVC ~Rs 400-700/sq ft of opening; aluminium glazed systems often inside the Rs 450-1,200/sq ft glass-system band. civilinfo.net Lucknow editorial estimates (3 Aug 2026, explicitly 'not confirmed with a supplier'): aluminium sliding ~Rs 304-713/sq ft, uPVC sliding ~Rs 399-903/sq ft — treat as unverified starting ranges.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-RAILING", "Railing (Balcony / Staircase)", "Railing — balcony / seedhi", "Fabrication",
     "MS / SS / glass+SS railing. Choose location, material, design, height and length (running feet).",
     "INR / running foot, or sometimes INR/sq ft. Worksheet uses rft.",
     0, "Base = 0. Price on Length->Material/design addons.",
     "IndiaMart Lucknow-area listings are mixed units: e.g. ~Rs 180-450/sq ft and some Rs 300-350/ft or higher for designer. Very inconsistent — Arpit rate required.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-SHUTTER", "Rolling Shutter", "Rolling shutter", "Fabrication",
     "MS/GI rolling shutter. Choose operation (manual / gear / motorised), size, slat gauge and colour.",
     "INR / sq ft.",
     0, "Base = 0. Price on Size->Operation/gauge addons.",
     "Lucknow listing: Indian Steel — iron rolling shutter Rs 180/sq ft (manual, painted; MOQ 50 sq ft listed). Motorised will be higher; no motorised rate confirmed in this research.",
     "", "1,10", "OFF", "YES", "", "", "inactive"),
    ("CUST-FABRICATION", "Other Custom Fabrication / Woodwork", "Aur koi custom loha / lakdi ka kaam", "General",
     "Catch-all for work not covered above (window security, shade, custom MS frame, site fabrication, etc.). Customer picks a work type and must describe size and requirement in instructions. Price is a booking / minimum amount until Arpit confirms.",
     "Minimum / booking amount + follow-up (not auto-calculated).",
     "", "ARPIT must set a minimum booking amount (do not leave 0 if this product goes live). Remaining balance collected after measurement/quote.",
     "No single market rate — job-specific.",
     "", "1,5", "OFF", "YES (treat as required via checkout field too)", "", "", "inactive"),
]

green_cols = {10, 14, 15}
yellow_cols = {7, 9}
for i, p in enumerate(products, 3):
    for c, v in enumerate(p, 1):
        ws.cell(i, c, v)
    paint_row(ws, i, PCOLS, green=green_cols, yellow=yellow_cols)
    ws.row_dimensions[i].height = 72

ws.merge_cells("A17:P17")
ws["A17"] = (
    "Notes: (1) Category name exactly: Customize Your Stuff — yeh category store par abhi nahi hai, baad mein create hogi. "
    "(2) Base selling price 0 is intentional so the visible price comes from addons; confirm Hyperzod import accepts 0 (if not, use 1 and subtract in addons). "
    "(3) Green cells Arpit bharenge. (4) Existing store max-qty=1 ko copy mat karna."
)
ws["A17"].fill = fill_orange
ws["A17"].font = font_bold
ws["A17"].alignment = wrap
ws.row_dimensions[17].height = 40
for i in range(1, 17):
    ws.cell(17, i).fill = fill_orange
    ws.cell(17, i).border = thin

widths(ws, {
    "A": 22, "B": 36, "C": 32, "D": 14, "E": 48, "F": 28, "G": 16, "H": 36,
    "I": 44, "J": 16, "K": 14, "L": 18, "M": 22, "N": 18, "O": 22, "P": 18,
})
finish_sheet(ws)
ws.sheet_properties.tabColor = "0F6C5C"
wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("products ok", len(products))

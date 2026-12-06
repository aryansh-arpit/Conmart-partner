import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("03_Addon_Groups")
banner(ws, "Addon groups per product. Type Single = ek hi choice; Multiple = kai select ho sakte hain. Nested_under = multi-level flow.", 11)
headers = [
    "Product SKU", "Group #", "Option name (EN, customer-facing)", "Option name (HI)",
    "Type", "Required", "Enable_Range", "Range (min,max)", "View",
    "Nested under (parent group / variant)", "Why this group / pricing logic",
]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 11)

groups = []
def G(sku, n, en, hi, typ, req, view, nested, why, erange="NO", rng="0,0"):
    groups.append((sku, n, en, hi, typ, req, erange, rng, view, nested, why))

G("CUST-WOOD-CHAUKHAT", 1, "Opening size", "Size (opening)", "Single", "Yes", "LIST", "— (top level)",
  "Required first step. Variant price = 0. Nested wood type carries the FULL frame price for this size at the DEFAULT section (4x2.5 inch) and 3-sided frame. Custom size price = Arpit's minimum.")
G("CUST-WOOD-CHAUKHAT", 2, "Wood type", "Lakdi / wood", "Single", "Yes", "CARD", "Nested under EACH opening-size variant",
  "RECOMMENDED nest. Each wood (Teak, Sal, Sheesham/Hardwood, Rubberwood) gets the full 3-sided price = running_ft x Arpit per-rft rate (from 07_Price_Worksheet).")
G("CUST-WOOD-CHAUKHAT", 3, "Section (width x depth)", "Section / motai", "Single", "Yes", "LIST", "Top level (delta vs default 4x2.5)",
  "Default 4x2.5 = +0. Larger sections (5x3, 6x3) use Arpit's delta or, for more accuracy, nest section under wood (more combinations). Depth should roughly match wall thickness.")
G("CUST-WOOD-CHAUKHAT", 4, "Frame type", "Frame type", "Single", "Yes", "LIST", "Top level",
  "3-sided (no sill) = +0 (already in wood price). 4-sided (with dehleez) adds one more width of timber — delta approx width_ft x wood rate. A single flat delta is approximate; can nest later.")
G("CUST-WOOD-CHAUKHAT", 5, "Finish", "Finish / polish", "Single", "Yes", "LIST", "Top level",
  "Unfinished +0; primer / enamel / PU or melamine polish as Arpit deltas.")
G("CUST-WOOD-CHAUKHAT", 6, "Extras", "Extra kaam", "Multiple", "No", "LIST", "Top level",
  "Optional: anti-termite treatment, holdfasts/fixing kit, installation/fitting. Multiple allowed.")

G("CUST-IRON-CHAUKHAT", 1, "Opening size", "Size (opening)", "Single", "Yes", "LIST", "— (top level)",
  "Same pattern as wooden chaukhat. Variant price 0; nested type/gauge carries full price.")
G("CUST-IRON-CHAUKHAT", 2, "Frame type / gauge", "Type / gauge", "Single", "Yes", "LIST", "Nested under EACH opening-size variant",
  "Japani 18g, Japani 16g, GI/PPGI, Tata Eazyfit (if stocked), SS Japani. Full price per size.")
G("CUST-IRON-CHAUKHAT", 3, "Frame type (sides)", "3-sided / 4-sided", "Single", "Yes", "LIST", "Top level", "3-sided +0; 4-sided add delta (approx).")
G("CUST-IRON-CHAUKHAT", 4, "Wall depth / profile", "Deewar / profile depth", "Single", "Yes", "LIST", "Top level",
  "Common profiles 4, 5, 6 inch to match wall. Price delta if Arpit charges more for deeper profiles.")
G("CUST-IRON-CHAUKHAT", 5, "Colour / finish", "Rang / finish", "Single", "Yes", "CARD", "Top level",
  "Primer only, white, black, brown, other RAL / powder coat.")
G("CUST-IRON-CHAUKHAT", 6, "Extras", "Extra kaam", "Multiple", "No", "LIST", "Top level", "Installation, rust treatment, custom cut-outs.")

G("CUST-WPC-CHAUKHAT", 1, "Opening size", "Size (opening)", "Single", "Yes", "LIST", "— (top level)",
  "Price 0 on size; nested section carries full price (WPC rate changes sharply with section).")
G("CUST-WPC-CHAUKHAT", 2, "Section", "Section (e.g. 4x2.5, 5x2.5, 6x2.5)", "Single", "Yes", "LIST",
  "Nested under EACH opening-size variant", "Full price = rft x Arpit rate for that section.")
G("CUST-WPC-CHAUKHAT", 3, "Colour", "Rang", "Single", "Yes", "CARD", "Top level", "Teak, rosewood, white, grey. Usually +0 if same rate; else delta.")
G("CUST-WPC-CHAUKHAT", 4, "Frame type", "3-sided / 4-sided", "Single", "Yes", "LIST", "Top level", "4-sided adds one width.")
G("CUST-WPC-CHAUKHAT", 5, "Extras", "Extra", "Multiple", "No", "LIST", "Top level", "Fitting / glue / accessories.")

G("CUST-FLUSH-DOOR", 1, "Opening / shutter size", "Size", "Single", "Yes", "LIST", "— (top level)",
  "Price 0; nested grade/finish carries full shutter price (area x rate, or Arpit's per-piece rate for that size).")
G("CUST-FLUSH-DOOR", 2, "Grade & finish", "Grade / finish", "Single", "Yes", "LIST", "Nested under EACH size",
  "MR plain, BWR plain, BWP/marine, laminate one side, laminate both sides, veneer. Full price.")
G("CUST-FLUSH-DOOR", 3, "Thickness", "Motai", "Single", "Yes", "LIST", "Top level",
  "30 / 32 mm default +0; 35 / 38 / 40 mm deltas (brand lists show thickness clearly changes Rs/sq ft).")
G("CUST-FLUSH-DOOR", 4, "Core / lipping", "Core / edge", "Single", "No", "LIST", "Top level",
  "Solid block-board core, hardwood lipping as optional paid upgrades.")
G("CUST-FLUSH-DOOR", 5, "Hardware add-on", "Hardware", "Multiple", "No", "LIST", "Top level",
  "Optional: hinges, lock, handle, tower bolt — or tell customer to buy from Door & Glass Hardware category.")

G("CUST-TEAK-DOOR", 1, "Opening / leaf size", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested timber carries full leaf price.")
G("CUST-TEAK-DOOR", 2, "Timber", "Lakdi", "Single", "Yes", "CARD", "Nested under EACH size",
  "CP/plantation teak, Burma teak (if offered), sal, sheesham. Full price = sqft x Arpit rate. Delete Burma if not sold.")
G("CUST-TEAK-DOOR", 3, "Thickness", "Motai", "Single", "Yes", "LIST", "Top level", "30 / 32 / 35 / 38 / 40 mm.")
G("CUST-TEAK-DOOR", 4, "Design", "Design", "Single", "Yes", "CARD", "Top level",
  "Plain panel +0; moulded / carved / designer as Arpit delta (carved teak can be many times the plain rate).")
G("CUST-TEAK-DOOR", 5, "Finish", "Polish", "Single", "Yes", "LIST", "Top level", "Unfinished, spirit polish, PU/melamine, oil.")
G("CUST-TEAK-DOOR", 6, "Hardware add-on", "Hardware", "Multiple", "No", "LIST", "Top level", "Optional lock/handle/hinges.")

G("CUST-IRON-DOOR", 1, "Opening size", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested design carries full price.")
G("CUST-IRON-DOOR", 2, "Type & design", "Type / design", "Single", "Yes", "CARD", "Nested under EACH size",
  "Single plain, single jali, designer/CNC, double leaf, security with frame (if sold as set — Arpit to confirm). Full price.")
G("CUST-IRON-DOOR", 3, "Sheet gauge", "Gauge / motai", "Single", "Yes", "LIST", "Top level", "18g / 16g / 14g deltas.")
G("CUST-IRON-DOOR", 4, "Colour / finish", "Rang", "Single", "Yes", "CARD", "Top level", "Primer, enamel, powder coat, hammer tone.")
G("CUST-IRON-DOOR", 5, "Hardware / extras", "Hardware / extra", "Multiple", "No", "LIST", "Top level", "Lock, handle, peephole, installation.")

G("CUST-GLASS-DOOR", 1, "Opening size", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested type carries full system price (area x rate).")
G("CUST-GLASS-DOOR", 2, "Door type", "Type", "Single", "Yes", "LIST", "Nested under EACH size",
  "Aluminium framed swing, uPVC framed, frameless patch, sliding. Full price.")
G("CUST-GLASS-DOOR", 3, "Glass", "Glass", "Single", "Yes", "LIST", "Top level",
  "8 / 10 / 12 mm toughened; clear / frosted / tinted. Deltas for thicker or frosted.")
G("CUST-GLASS-DOOR", 4, "Hardware extras", "Hardware", "Multiple", "No", "LIST", "Top level", "Patch fittings upgrade, floor spring, lock, handle, manifestation band.")

G("CUST-MS-GRILL", 1, "Opening size", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested design carries full price (area x rate).")
G("CUST-MS-GRILL", 2, "Use & design", "Use / design", "Single", "Yes", "CARD", "Nested under EACH size",
  "Window simple, window designer, balcony, staircase guard. Full price.")
G("CUST-MS-GRILL", 3, "Bar / section", "Bar size", "Single", "Yes", "LIST", "Top level", "8 / 10 / 12 / 16 mm square or round — deltas.")
G("CUST-MS-GRILL", 4, "Finish", "Finish", "Single", "Yes", "LIST", "Top level", "Red oxide primer, enamel, powder coat.")
G("CUST-MS-GRILL", 5, "Extras", "Extra", "Multiple", "No", "LIST", "Top level", "Installation, rust-proof treatment.")

G("CUST-MS-GATE", 1, "Gate size (W x H)", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested design carries full price (area x rate).")
G("CUST-MS-GATE", 2, "Type & design", "Type / design", "Single", "Yes", "CARD", "Nested under EACH size",
  "Single basic, double basic, designer/CNC, sliding. Full price.")
G("CUST-MS-GATE", 3, "Finish", "Finish", "Single", "Yes", "LIST", "Top level", "Primer, enamel, powder coat, PU.")
G("CUST-MS-GATE", 4, "Extras", "Extra", "Multiple", "No", "LIST", "Top level", "Wicket gate, automation/motor, installation.")

G("CUST-WINDOW", 1, "Window size", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested material/type carries full price.")
G("CUST-WINDOW", 2, "Material & type", "Material / type", "Single", "Yes", "LIST", "Nested under EACH size",
  "Aluminium sliding, aluminium casement, uPVC sliding, uPVC casement, MS window. Full price.")
G("CUST-WINDOW", 3, "Glazing", "Glass", "Single", "Yes", "LIST", "Top level", "5 / 6 mm clear, frosted, toughened upgrade.")
G("CUST-WINDOW", 4, "Colour", "Rang", "Single", "Yes", "CARD", "Top level", "White, brown, grey, woodgrain, powder-coat colour.")
G("CUST-WINDOW", 5, "Extras", "Extra", "Multiple", "No", "LIST", "Top level", "Mosquito mesh, grill combined, installation.")

G("CUST-RAILING", 1, "Length (running feet)", "Length", "Single", "Yes", "LIST", "— (top level)",
  "Price 0; nested material carries full price (length x rate). Custom length uses minimum + instructions.")
G("CUST-RAILING", 2, "Location & material", "Jagah / material", "Single", "Yes", "LIST", "Nested under EACH length",
  "Balcony MS, staircase MS, SS, glass+SS. Full price.")
G("CUST-RAILING", 3, "Height & design", "Height / design", "Single", "Yes", "LIST", "Top level", "Standard 3 ft +0; designer / taller deltas.")
G("CUST-RAILING", 4, "Finish", "Finish", "Single", "Yes", "LIST", "Top level", "Enamel, powder coat, polish (SS).")
G("CUST-RAILING", 5, "Extras", "Extra", "Multiple", "No", "LIST", "Top level", "Installation, custom pattern.")

G("CUST-SHUTTER", 1, "Shutter size (W x H)", "Size", "Single", "Yes", "LIST", "— (top level)", "Price 0; nested operation carries full price (area x rate).")
G("CUST-SHUTTER", 2, "Operation", "Chalane ka tarika", "Single", "Yes", "LIST", "Nested under EACH size",
  "Manual push, gear & rod, motorised. Full price (motorised includes motor only if Arpit says so).")
G("CUST-SHUTTER", 3, "Slat gauge / material", "Gauge / material", "Single", "Yes", "LIST", "Top level", "MS 20g / 18g / GI; deltas.")
G("CUST-SHUTTER", 4, "Colour", "Rang", "Single", "Yes", "CARD", "Top level", "Blue, grey, brown, custom powder coat.")
G("CUST-SHUTTER", 5, "Extras", "Extra", "Multiple", "No", "LIST", "Top level", "Side locks, installation, extra motor warranty.")

G("CUST-FABRICATION", 1, "Work type", "Kaam ka type", "Single", "Yes", "LIST", "— (top level)",
  "Window shade, staircase, custom MS frame, site welding, other. Price on each type = same minimum booking amount unless Arpit sets different minima.")
G("CUST-FABRICATION", 2, "Material", "Saman", "Single", "Yes", "LIST", "Top level", "MS, SS, wood, mixed — usually +0 at booking stage.")
G("CUST-FABRICATION", 3, "Site visit needed?", "Site visit?", "Single", "Yes", "LIST", "Top level", "No / Yes (if Arpit charges a visit fee, put it here).")

for i, g in enumerate(groups, 3):
    for c, v in enumerate(g, 1):
        ws.cell(i, c, v)
    paint_row(ws, i, 11)
    ws.row_dimensions[i].height = 48

widths(ws, {"A": 22, "B": 10, "C": 28, "D": 24, "E": 12, "F": 12, "G": 14, "H": 14, "I": 10, "J": 36, "K": 70})
finish_sheet(ws)
ws.sheet_properties.tabColor = "0F6C5C"
wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("groups ok", len(groups))

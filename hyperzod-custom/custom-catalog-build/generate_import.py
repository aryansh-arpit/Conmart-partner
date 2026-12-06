#!/usr/bin/env python3
"""Generate Conmart custom-product Hyperzod CSV and update the xlsx with Grok defaults."""
import csv, io, re, shutil
from copy import copy
from pathlib import Path
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from styles import *

OUT_CSV = Path("/workspace/Conmart_Custom_Products_import.csv")
OUT_XLSX = Path("/workspace/Conmart_Custom_Products.xlsx")
STEPS = Path("/workspace/Conmart_Custom_Products_IMPORT_STEPS.txt")
SRC_XLSX = Path("/workspace/Conmart_Custom_Products.xlsx")
NOTE = "Grok default - Arpit can change"
LABEL = "Made to order"

def rnd10(x):
    return int(round(float(x) / 10.0) * 10)

def cost_of(sell):
    return max(10, rnd10(sell * 0.75))

# GST-inclusive selling rates (mid of cited exclusive range * 1.18, rounded)
RATES = {
    "TEAK_FRAME": 890,      # 750*1.18
    "SAL_FRAME": 590,       # 500*1.18
    "HW_FRAME": 530,        # 450*1.18
    "RUBBER_FRAME": 410,    # 350*1.18
    "JAP16": 140,           # 120*1.18
    "JAP18": 130,           # 110*1.18
    "WPC_100x63": 180,      # ~150*1.18
    "WPC_125x63": 220,
    "WPC_150x63": 280,
    "FLUSH_MR": 95,         # 1700/21*1.18
    "FLUSH_BWR": 150,       # 2600/21*1.18
    "FLUSH_LAM": 240,       # 4250/21*1.18
    "TEAK_LEAF": 1360,      # 1150*1.18
    "SAL_LEAF": 950,        # 800*1.18
    "GLASS": 950,           # 800*1.18
    "ALU_WIN": 600,
    "UPVC_WIN": 650,        # 550*1.18
    "MS_WIN": 450,
    "GRILL": 450,           # 380*1.18
    "GRILL_DES": 590,       # 450*1.3
    "GATE_BASIC": 350,      # 300*1.18
    "GATE_DES": 700,        # sensible mid of conflicting listings
    "SHUT_MAN": 210,        # 180*1.18
    "SHUT_GEAR": 260,
    "SHUT_MOTOR": 340,
    "RAIL_MS": 400,         # default; listings used mixed units
    "RAIL_SS": 650,
    "IRON_DOOR": 930,       # mid set 16500/21 * 1.18
    "IRON_JALI": 1070,
    "IRON_DES": 1260,
    "FAB_MIN": 2500,
    "SITE_VISIT": 500,
}

RATE_NOTES = {
    "TEAK_FRAME": "GST-inclusive: mid Rs 750/rft (Studio Matrx teak 600-900 India-wide Jun 2026) x 1.18, rounded to 890.",
    "SAL_FRAME": "GST-inclusive: mid Rs 500 (Studio Matrx sal 350-650) x 1.18 = 590.",
    "HW_FRAME": "GST-inclusive: mid Rs 450 (Studio Matrx hardwood 300-600) x 1.18 = 530.",
    "RUBBER_FRAME": "GST-inclusive: mid Rs 350 (Studio Matrx rubberwood 250-450) x 1.18 = 410.",
    "JAP16": "GST-inclusive: mid Rs 120 (Lucknow IndiaMart 16g 108-132, 7 Dec 2025) x 1.18 = 140.",
    "JAP18": "GST-inclusive: mid Rs 110 (Lucknow IndiaMart 18g 99-121) x 1.18 = 130.",
    "WPC_100x63": "GST-inclusive: mid of common Lucknow listings ~150 x 1.18 = 180 /rft for 100x63 mm.",
    "WPC_125x63": "Default: 180 x ~1.2 for larger 125x63 section = 220.",
    "WPC_150x63": "Default: 180 x ~1.55 for 150x63 (section-sensitive; one listing was 467) = 280.",
    "FLUSH_MR": "GST-inclusive: Studio Matrx mid ~1700 per 3x7 MR shutter / 21 sq ft x 1.18 = 95/sq ft.",
    "FLUSH_BWR": "GST-inclusive: mid ~2600 per 3x7 BWR / 21 x 1.18 = 150/sq ft.",
    "FLUSH_LAM": "GST-inclusive: mid ~4250 per 3x7 laminate / 21 x 1.18 = 240/sq ft.",
    "TEAK_LEAF": "GST-inclusive: mid Rs 1150/sq ft (Studio Matrx teak leaf 800-1500) x 1.18 = 1360.",
    "SAL_LEAF": "GST-inclusive: Rs 800/sq ft x 1.18 = 950.",
    "GLASS": "GST-inclusive: mid Rs 800 (Studio Matrx system 450-1200) x 1.18 = 950/sq ft.",
    "ALU_WIN": "GST-inclusive default Rs 600/sq ft (near 550 x 1.18; Lucknow editorial was unverified).",
    "UPVC_WIN": "GST-inclusive: mid Rs 550 (Studio Matrx 400-700) x 1.18 = 650/sq ft.",
    "MS_WIN": "Default Rs 450/sq ft near simple grill rate.",
    "GRILL": "GST-inclusive: Lucknow listing 380 (Indian Steel) x 1.18 = 450/sq ft. Single-vendor base.",
    "GRILL_DES": "Default: simple 450 x 1.3 = 590/sq ft.",
    "GATE_BASIC": "GST-inclusive: mid Rs 300 (Anaika Lucknow basic 250-350) x 1.18 = 350/sq ft.",
    "GATE_DES": "Default Rs 700/sq ft — mid of conflicting Lucknow bands (400-600 vs 600-950).",
    "SHUT_MAN": "GST-inclusive: Lucknow listing 180 (Indian Steel manual) x 1.18 = 210/sq ft.",
    "SHUT_GEAR": "Default: manual 210 x 1.25 = 260/sq ft.",
    "SHUT_MOTOR": "Default: manual 210 x 1.6 = 340/sq ft including motor.",
    "RAIL_MS": "Default Rs 400/rft GST-inclusive for simple ~3 ft MS. Listings used mixed units; no solid mid.",
    "RAIL_SS": "Default: MS 400 x 1.6 = 650/rft.",
    "IRON_DOOR": "GST-inclusive: mid of Studio Matrx steel set 8000-25000 = 16500 / 21 sq ft x 1.18 = 930/sq ft. Unverified as Lucknow leaf-only.",
    "IRON_JALI": "Default: plain 930 x 1.15 = 1070/sq ft.",
    "IRON_DES": "Default: plain 930 x 1.35 = 1260/sq ft.",
    "FAB_MIN": "Booking minimum Rs 2500 GST-inclusive. Final job priced after details/measurement.",
    "SITE_VISIT": "Default site-visit fee Rs 500.",
}

DOOR = [
    ("2.5 ft x 7 ft bathroom", 2.5, 7),
    ("3 ft x 7 ft bedroom", 3, 7),
    ("3.5 ft x 7 ft main", 3.5, 7),
    ("4 ft x 7 ft", 4, 7),
    ("5 ft x 7 ft double leaf", 5, 7),
]
# Custom uses 3x7 qty as minimum
DOOR_CUSTOM = ("Custom size - write exact H x W in instructions", 3, 7)

WIN = [
    ("3 ft x 3 ft", 3, 3),
    ("3 ft x 4 ft", 3, 4),
    ("4 ft x 3 ft", 4, 3),
    ("4 ft x 4 ft", 4, 4),
    ("5 ft x 4 ft", 5, 4),
    ("6 ft x 4 ft", 6, 4),
]
WIN_CUSTOM = ("Custom size - write exact W x H in instructions", 4, 4)

GRILL = WIN + [
    ("6 ft x 3 ft balcony", 6, 3),
    ("8 ft x 3 ft balcony", 8, 3),
    ("10 ft x 3 ft balcony", 10, 3),
]
GRILL_CUSTOM = ("Custom size - write exact W x H in instructions", 4, 4)

GATE = [
    ("3.5 ft x 6 ft side", 3.5, 6),
    ("4 ft x 6 ft single", 4, 6),
    ("5 ft x 6 ft", 5, 6),
    ("8 ft x 6 ft double", 8, 6),
    ("10 ft x 6 ft double", 10, 6),
    ("12 ft x 6 ft", 12, 6),
]
GATE_CUSTOM = ("Custom size - write exact W x H in instructions", 4, 6)

SHUT = [
    ("8 ft x 8 ft", 8, 8),
    ("8 ft x 10 ft", 8, 10),
    ("10 ft x 8 ft", 10, 8),
    ("10 ft x 10 ft", 10, 10),
    ("12 ft x 8 ft", 12, 8),
    ("12 ft x 10 ft", 12, 10),
]
SHUT_CUSTOM = ("Custom size - write exact W x H in instructions", 8, 10)

RAIL = [4, 6, 8, 10, 12, 16, 20]
RAIL_CUSTOM_LEN = 8

def rft3(w, h):
    return 2 * h + w

def area(w, h):
    return w * h

def px(rate, qty):
    return rnd10(rate * qty)

def sanitize(s):
    s = "" if s is None else str(s)
    for a, b in [(",", " "), (";", " "), ("{", " "), ("}", " "), ("(", " "), (")", " "), ('"', "'"), ("\n", " "), ("\r", " ")]:
        s = s.replace(a, b)
    return re.sub(r"\s+", " ", s).strip()

def variant(name, price, desc="", minq=0, maxq=1, nested=None):
    core = f"{sanitize(name)},{int(price)},{int(minq)},{int(maxq)},{sanitize(desc)},"
    if nested:
        core += " " + nested
    return core

def nest(opt_name, variants, typ="single", required="yes"):
    inner = ";".join(variants)
    return "{" + f'{sanitize(opt_name)},{typ},{required},"[0,0]",yes,list({inner})' + "}"

def size_with_nested(sizes, custom, qty_fn, materials, custom_note):
    """materials: list of (name, rate_or_callable, desc). rate is per unit; qty_fn(w,h)->qty."""
    rows = []
    for name, w, h in list(sizes) + [custom]:
        qty = qty_fn(w, h)
        is_custom = name.startswith("Custom")
        desc = custom_note if is_custom else f"Qty {qty:g}"
        nested_vars = []
        for mname, rate, mdesc in materials:
            price = rate(w, h, qty) if callable(rate) else px(rate, qty)
            extra = " Minimum price based on standard mid size. Team may adjust after exact size." if is_custom else ""
            nested_vars.append(variant(mname, price, (mdesc or "") + extra))
        # option name must not use reserved issues
        rows.append(variant(name, 0, desc, nested=nest("Choose type", nested_vars)))
    return ";".join(rows)

def flat_option_variants(items):
    # items: (name, price, desc)
    return ";".join(variant(n, p, d) for n, p, d in items)

# ---------- product definitions ----------
LEAD_FRAME_WOOD = "7-10 din mein ready"
LEAD_FAST = "5-7 din mein ready"
LEAD_TEAK = "10-14 din mein ready"
LEAD_GATE = "10-14 din mein ready"
LEAD_GLASS = "10-14 din mein ready"
LEAD_STD = "7-10 din mein ready"
LEAD_FAB = "7-14 din mein ready after details are confirmed"

DISCLAIMER = (
    " Price is GST-inclusive. Fitting / installation is extra unless you add it later with us. "
    "Made to order - not 60-minute delivery. "
    "If you choose Custom size write exact height width and wall depth in the special instructions box. "
    + NOTE + "."
)

def desc(lead, body):
    return sanitize(f"{body} Lead time: {lead}. {DISCLAIMER}")

products = []  # list of dicts

# 1 wooden chaukhat
wood_mats = [
    ("Teak Sagwan", RATES["TEAK_FRAME"], "Teak frame 3-sided default section 4x2.5 inch"),
    ("Sal wood", RATES["SAL_FRAME"], "Sal frame 3-sided default section 4x2.5 inch"),
    ("Sheesham hardwood", RATES["HW_FRAME"], "Hardwood frame 3-sided default section 4x2.5 inch"),
    ("Rubberwood", RATES["RUBBER_FRAME"], "Rubberwood frame 3-sided default section 4x2.5 inch"),
]
products.append(dict(
    name="Wooden Chaukhat Door Frame",
    sku="CUST-WOOD-CHAUKHAT",
    desc=desc(LEAD_FRAME_WOOD, "Lakdi ki chaukhat - custom wooden door frame. Choose opening size and wood. Default section is 4x2.5 inch and 3-sided no sill."),
    tags="chaukhat wooden frame custom made to order",
    lead=LEAD_FRAME_WOOD,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, rft3, wood_mats,
                          "Minimum price same as 3x7. Write exact H x W and wall depth in instructions.")),
        ("Section", "Single", "Yes", "LIST",
         flat_option_variants([
             ("3x2.5 inch light internal", -1000, "Cheaper lighter section vs default"),
             ("4x2.5 inch default", 0, "Default already included in wood price"),
             ("5x3 inch main or thick wall", 3500, "Heavier section extra"),
             ("6x3 inch heavy", 5500, "Heavy section extra"),
         ])),
        ("Frame type", "Single", "Yes", "LIST",
         flat_option_variants([
             ("3-sided no sill", 0, "Two jambs plus head - already in wood price"),
             ("4-sided with dehleez", 2100, "Adds a bottom member. Flat extra approx 3.5 ft mid wood rate"),
         ])),
        ("Finish", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Unfinished raw", 0, "Site polish later"),
             ("Primer only", 800, "Ready for site paint"),
             ("Enamel paint", 1800, "Write colour in instructions if needed"),
             ("PU or melamine polish", 3000, "Clear or stained polish"),
         ])),
    ],
))

# 2 iron chaukhat
iron_mats = [
    ("Japani 16 gauge", RATES["JAP16"], "16g Japani/PPGI frame 3-sided"),
    ("Japani 18 gauge", RATES["JAP18"], "18g Japani frame 3-sided budget"),
]
products.append(dict(
    name="Iron Japani Chaukhat Steel Door Frame",
    sku="CUST-IRON-CHAUKHAT",
    desc=desc(LEAD_FAST, "Lohe / Japani chaukhat - steel door frame. Choose size and gauge. Fitting extra."),
    tags="chaukhat iron Japani steel frame custom",
    lead=LEAD_FAST,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, rft3, iron_mats,
                          "Minimum price same as 3x7. Write exact H x W and wall depth in instructions.")),
        ("Frame type", "Single", "Yes", "LIST",
         flat_option_variants([
             ("3-sided no sill", 0, "Already in frame price"),
             ("4-sided with sill", 500, "Adds a bottom member approx 3.5 ft x 16g rate"),
         ])),
        ("Profile depth", "Single", "Yes", "LIST",
         flat_option_variants([
             ("4 inch profile", 0, ""),
             ("5 inch profile default", 0, "Default"),
             ("6 inch profile", 400, "Deeper profile extra"),
         ])),
        ("Colour", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Primer only", 0, "Included"),
             ("White", 400, "Painted"),
             ("Black", 400, "Painted"),
             ("Brown", 400, "Painted"),
             ("Powder coat other colour", 1200, "Write colour in instructions"),
         ])),
    ],
))

# 3 WPC
wpc_mats = [
    ("Section 100x63 mm", RATES["WPC_100x63"], "Common internal WPC section 3-sided"),
    ("Section 125x63 mm", RATES["WPC_125x63"], "Wider WPC section 3-sided"),
    ("Section 150x63 mm", RATES["WPC_150x63"], "Heavy WPC section 3-sided"),
]
products.append(dict(
    name="WPC Chaukhat Door Frame",
    sku="CUST-WPC-CHAUKHAT",
    desc=desc(LEAD_FAST, "WPC chaukhat - termite and water resistant door frame. Good for bathrooms. Choose size and section."),
    tags="chaukhat WPC bathroom custom",
    lead=LEAD_FAST,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, rft3, wpc_mats,
                          "Minimum price same as 3x7. Write exact H x W and wall depth in instructions.")),
        ("Frame type", "Single", "Yes", "LIST",
         flat_option_variants([
             ("3-sided no sill", 0, "Already in section price"),
             ("4-sided with sill", 650, "Adds one width of WPC"),
         ])),
        ("Colour", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Teak tone", 0, "Factory colour included"),
             ("Rosewood tone", 0, "Factory colour included"),
             ("White", 0, "Factory colour included"),
             ("Grey", 0, "Factory colour included"),
         ])),
    ],
))

# 4 flush
flush_mats = [
    ("MR plain to paint", RATES["FLUSH_MR"], "MR-grade plain flush shutter only. Frame is separate."),
    ("BWR plain", RATES["FLUSH_BWR"], "Better moisture resistance. Shutter only."),
    ("Laminate both sides", RATES["FLUSH_LAM"], "Decorative laminate both faces. Write colour in instructions if needed."),
]
products.append(dict(
    name="Flush Door Engineered Wooden Shutter",
    sku="CUST-FLUSH-DOOR",
    desc=desc(LEAD_FAST, "Flush door shutter only - frame is a separate product. Choose size grade and thickness. Hardware not included."),
    tags="flush door shutter custom IS 2202",
    lead=LEAD_FAST,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, area, flush_mats,
                          "Minimum price same as 3x7. Write exact H x W in instructions.")),
        ("Thickness", "Single", "Yes", "LIST",
         flat_option_variants([
             ("30 mm", 0, ""),
             ("32 mm default", 0, "Default internal"),
             ("35 mm", 400, "Thicker shutter extra"),
             ("38 mm", 800, "Thicker shutter extra"),
         ])),
    ],
))

# 5 teak door
leaf_mats = [
    ("Plantation CP teak", RATES["TEAK_LEAF"], "Solid teak leaf only. Frame is separate. Plain panel."),
    ("Sal or hardwood", RATES["SAL_LEAF"], "Solid sal/hardwood leaf only. Frame is separate. Plain panel."),
]
products.append(dict(
    name="Solid Teak or Hardwood Door",
    sku="CUST-TEAK-DOOR",
    desc=desc(LEAD_TEAK, "Sagwan / solid lakdi ka darwaza - leaf only. Frame is a separate product. Choose timber size and finish."),
    tags="teak door sagwan hardwood custom",
    lead=LEAD_TEAK,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, area, leaf_mats,
                          "Minimum price same as 3x7. Write exact H x W in instructions.")),
        ("Thickness", "Single", "Yes", "LIST",
         flat_option_variants([
             ("32 mm", 0, ""),
             ("35 mm default", 0, "Default"),
             ("40 mm", 2500, "Thicker leaf extra"),
         ])),
        ("Design", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Plain panel", 0, "Already in timber price"),
             ("Moulded panel", 4000, "Moulded design extra"),
             ("Designer carved", 12000, "Carved work extra. Complex carving may be re-quoted"),
         ])),
        ("Finish", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Unfinished", 0, ""),
             ("PU or melamine polish", 2500, "Factory/carpenter polish"),
             ("Oil finish", 1500, ""),
         ])),
    ],
))

# 6 iron door
iron_door_mats = [
    ("Single plain", RATES["IRON_DOOR"], "MS/GI plain door. Confirm if you also need a separate iron chaukhat."),
    ("Single jali", RATES["IRON_JALI"], "Door with jali/vent work"),
    ("Designer or CNC", RATES["IRON_DES"], "Designer / cut-work door"),
]
products.append(dict(
    name="Iron Steel Door",
    sku="CUST-IRON-DOOR",
    desc=desc(LEAD_STD, "Lohe ka darwaza. Price is for the door leaf on a per sq ft default. If you need a frame as well order Iron Japani Chaukhat too unless we confirm a set."),
    tags="iron door steel door custom",
    lead=LEAD_STD,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, area, iron_door_mats,
                          "Minimum price same as 3x7. Write exact H x W in instructions.")),
        ("Sheet gauge", "Single", "Yes", "LIST",
         flat_option_variants([
             ("18 gauge", 0, ""),
             ("16 gauge default", 0, "Default"),
             ("14 gauge", 3000, "Heavier sheet extra"),
         ])),
        ("Colour", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Primer only", 0, ""),
             ("Enamel paint", 1200, "Write colour in instructions if needed"),
             ("Powder coat", 2500, ""),
         ])),
    ],
))

# 7 glass
glass_mats = [
    ("Aluminium framed swing", RATES["GLASS"], "Toughened glass swing door system"),
    ("uPVC framed door", RATES["UPVC_WIN"], "uPVC framed glass door system"),
    ("Sliding glass door", RATES["GLASS"], "Sliding toughened glass door system"),
]
products.append(dict(
    name="Toughened Glass Door",
    sku="CUST-GLASS-DOOR",
    desc=desc(LEAD_GLASS, "Glass ka door - toughened glass door system. Not recommended as the only external security door. Choose type and size."),
    tags="glass door toughened custom",
    lead=LEAD_GLASS,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(DOOR, DOOR_CUSTOM, area, glass_mats,
                          "Minimum price same as 3x7. Write exact H x W in instructions.")),
        ("Glass", "Single", "Yes", "LIST",
         flat_option_variants([
             ("8 mm toughened clear", 0, ""),
             ("10 mm toughened clear default", 0, "Default"),
             ("12 mm toughened clear", 3000, "Thicker glass extra"),
             ("Frosted or film", 1200, "Privacy extra"),
         ])),
    ],
))

# 8 grill
grill_mats = [
    ("Window or balcony simple", RATES["GRILL"], "Simple straight-bar MS grill"),
    ("Designer grill", RATES["GRILL_DES"], "Designer pattern MS grill"),
]
products.append(dict(
    name="Iron Grill Window or Balcony",
    sku="CUST-MS-GRILL",
    desc=desc(LEAD_STD, "Lohe ki jaali / grill. Choose opening size and design. Fitting extra."),
    tags="grill jaali custom fabrication",
    lead=LEAD_STD,
    options=[
        ("Opening size", "Single", "Yes", "LIST",
         size_with_nested(GRILL, GRILL_CUSTOM, area, grill_mats,
                          "Minimum price same as 4x4. Write exact W x H in instructions.")),
        ("Bar size", "Single", "Yes", "LIST",
         flat_option_variants([
             ("8 mm", 0, ""),
             ("10 mm default", 0, "Default"),
             ("12 mm", 800, "Thicker bar extra"),
             ("16 mm", 1800, "Heavy bar extra"),
         ])),
        ("Finish", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Red oxide primer", 0, "Included"),
             ("Enamel paint", 800, ""),
             ("Powder coat", 1500, ""),
         ])),
    ],
))

# 9 gate
gate_mats = [
    ("Basic gate", RATES["GATE_BASIC"], "Basic MS gate"),
    ("Designer or CNC gate", RATES["GATE_DES"], "Designer / CNC MS gate"),
]
products.append(dict(
    name="Iron Gate",
    sku="CUST-MS-GATE",
    desc=desc(LEAD_GATE, "Lohe ka gate. Choose size and design. Automation is not included - ask us if you need a motor. Fitting extra."),
    tags="gate iron gate custom fabrication",
    lead=LEAD_GATE,
    options=[
        ("Gate size", "Single", "Yes", "LIST",
         size_with_nested(GATE, GATE_CUSTOM, area, gate_mats,
                          "Minimum price same as 4x6. Write exact W x H in instructions.")),
        ("Finish", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Primer", 0, "Included"),
             ("Enamel paint", 2000, ""),
             ("Powder coat", 4000, ""),
         ])),
    ],
))

# 10 window
win_mats = [
    ("Aluminium sliding", RATES["ALU_WIN"], "Aluminium sliding window"),
    ("uPVC sliding", RATES["UPVC_WIN"], "uPVC sliding window"),
    ("MS iron window", RATES["MS_WIN"], "Mild steel window"),
]
products.append(dict(
    name="Window Aluminium uPVC or MS",
    sku="CUST-WINDOW",
    desc=desc(LEAD_STD, "Made-to-size window. Choose size and material. Mosquito mesh is an optional extra."),
    tags="window aluminium uPVC custom",
    lead=LEAD_STD,
    options=[
        ("Window size", "Single", "Yes", "LIST",
         size_with_nested(WIN, WIN_CUSTOM, area, win_mats,
                          "Minimum price same as 4x4. Write exact W x H in instructions.")),
        ("Glazing", "Single", "Yes", "LIST",
         flat_option_variants([
             ("5 mm clear default", 0, "Default if not already in system"),
             ("6 mm clear", 400, ""),
             ("Frosted", 800, ""),
             ("Toughened upgrade", 2000, ""),
         ])),
        ("Colour", "Single", "Yes", "LIST",
         flat_option_variants([
             ("White", 0, "Included"),
             ("Brown", 0, "Included"),
             ("Grey", 0, "Included"),
             ("Woodgrain", 800, "Premium colour extra"),
         ])),
        ("Extras", "Multiple", "No", "LIST",
         flat_option_variants([
             ("Mosquito mesh", 1200, "Mesh / macchar jaali extra"),
         ])),
    ],
))

# 11 railing
def rail_products_variants():
    mats = [
        ("Balcony or stair MS", RATES["RAIL_MS"], "Mild steel railing default height 3 ft"),
        ("Stainless steel", RATES["RAIL_SS"], "SS railing default height 3 ft"),
    ]
    sizes = [(f"{L} running ft", L, 3) for L in RAIL]
    custom = (f"Custom length - write exact running ft in instructions", RAIL_CUSTOM_LEN, 3)
    return size_with_nested(sizes, custom, lambda w, h: w, mats,
                            "Minimum price same as 8 running ft. Write exact length in instructions.")

products.append(dict(
    name="Railing Balcony or Staircase",
    sku="CUST-RAILING",
    desc=desc(LEAD_STD, "Railing for balcony or staircase. Choose length and material. Default height 3 ft. Fitting extra."),
    tags="railing balcony staircase custom",
    lead=LEAD_STD,
    options=[
        ("Length", "Single", "Yes", "LIST", rail_products_variants()),
        ("Design", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Simple 3 ft height", 0, "Already in length price"),
             ("Designer pattern", 1500, "Designer extra"),
         ])),
        ("Finish", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Enamel paint", 0, "Included for MS"),
             ("Powder coat", 1200, ""),
             ("SS polish", 0, "For SS railing"),
         ])),
    ],
))

# 12 shutter
shut_mats = [
    ("Manual", RATES["SHUT_MAN"], "Manual rolling shutter"),
    ("Gear and rod", RATES["SHUT_GEAR"], "Gear-operated rolling shutter"),
    ("Motorised", RATES["SHUT_MOTOR"], "Motorised rolling shutter including motor"),
]
products.append(dict(
    name="Rolling Shutter",
    sku="CUST-SHUTTER",
    desc=desc(LEAD_STD, "MS/GI rolling shutter. Choose size and operation. Fitting extra."),
    tags="rolling shutter custom fabrication",
    lead=LEAD_STD,
    options=[
        ("Shutter size", "Single", "Yes", "LIST",
         size_with_nested(SHUT, SHUT_CUSTOM, area, shut_mats,
                          "Minimum price same as 8x10. Write exact W x H in instructions.")),
        ("Colour", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Blue", 0, "Included"),
             ("Grey", 0, "Included"),
             ("Brown", 0, "Included"),
             ("Other colour - write in instructions", 800, ""),
         ])),
    ],
))

# 13 fabrication
fab_types = [
    ("Custom MS or iron work - describe in instructions", RATES["FAB_MIN"], "Booking minimum. Final amount after details."),
    ("Custom woodwork - describe in instructions", RATES["FAB_MIN"], "Booking minimum. Final amount after details."),
    ("Shade shed or other site work - describe in instructions", RATES["FAB_MIN"], "Booking minimum. Final amount after details."),
    ("Something else - describe in instructions", RATES["FAB_MIN"], "Booking minimum. Final amount after details."),
]
products.append(dict(
    name="Other Custom Fabrication or Woodwork",
    sku="CUST-FABRICATION",
    desc=desc(LEAD_FAB, "Aur koi custom loha / lakdi ka kaam. This is a booking amount. Describe the job and exact sizes in special instructions. We will confirm the final price."),
    tags="custom fabrication booking",
    lead=LEAD_FAB,
    options=[
        ("Work type", "Single", "Yes", "LIST",
         flat_option_variants([(n, p, d) for n, p, d in fab_types])),
        ("Material", "Single", "Yes", "LIST",
         flat_option_variants([
             ("Mild steel", 0, ""),
             ("Stainless steel", 0, ""),
             ("Wood", 0, ""),
             ("Mixed", 0, ""),
         ])),
        ("Site visit", "Single", "Yes", "LIST",
         flat_option_variants([
             ("No sizes are final", 0, ""),
             ("Yes please visit or call to measure", RATES["SITE_VISIT"], "Site visit fee"),
         ])),
    ],
))

COLUMNS = [
    "Product.ID", "Product.Name", "Product.Description", "Product.SKU", "Product.Price.Compare",
    "Product.Min.Max.Quantity", "Product.Price.Selling", "Product.Price.Cost", "Product.Tax_Percent",
    "Product.Status", "Product.Inventory", "Product.Labels", "Product.Category", "Product.Tags",
    "Product.Images",
]
for i in range(1, 6):
    COLUMNS += [
        f"Option{i}.Name", f"Option{i}.Type", f"Option{i}.Enable_Range", f"Option{i}.Range",
        f"Option{i}.Required", f"Option{i}.View", f"Option{i}.Variants",
    ]

def product_row(p):
    row = {
        "Product.ID": "",
        "Product.Name": p["name"],
        "Product.Description": p["desc"],
        "Product.SKU": p["sku"],
        "Product.Price.Compare": "",
        "Product.Min.Max.Quantity": "1,10",
        "Product.Price.Selling": 1,
        "Product.Price.Cost": 1,
        "Product.Tax_Percent": "",
        "Product.Status": "active",
        "Product.Inventory": "",
        "Product.Labels": LABEL,
        "Product.Category": "Customize Your Stuff",
        "Product.Tags": p["tags"],
        "Product.Images": "",
    }
    for i in range(1, 6):
        for k in ("Name", "Type", "Enable_Range", "Range", "Required", "View", "Variants"):
            row[f"Option{i}.{k}"] = ""
    for i, (name, typ, req, view, variants) in enumerate(p["options"], 1):
        if i > 5:
            raise SystemExit(f"Too many option groups on {p['sku']}")
        row[f"Option{i}.Name"] = name
        row[f"Option{i}.Type"] = typ
        row[f"Option{i}.Enable_Range"] = "NO"
        row[f"Option{i}.Range"] = "0,0"
        row[f"Option{i}.Required"] = req
        row[f"Option{i}.View"] = view
        row[f"Option{i}.Variants"] = variants
    return row

def validate_variants(s, sku, opt):
    errs = []
    if not s:
        return [f"{sku} {opt}: empty variants"]
    if s.count("{") != s.count("}"):
        errs.append(f"{sku} {opt}: unbalanced braces {s.count('{')}/{s.count('}')}")
    if s.count("(") != s.count(")"):
        errs.append(f"{sku} {opt}: unbalanced parens {s.count('(')}/{s.count(')')}")
    # After csv parse this is raw. Check nested pattern
    for m in re.finditer(r"\{([^{}]+)\}", s):
        body = m.group(1)
        if ",list(" not in body.replace(" ", ""):
            # allow spaces: yes,list(
            if not re.search(r",\s*list\s*\(", body):
                errs.append(f"{sku} {opt}: nested block missing list(: {body[:80]}")
        if '"[0,0]"' not in body:
            errs.append(f"{sku} {opt}: nested range missing [0,0]: {body[:80]}")
    # top-level variants split by ; that are not inside {}
    def top_split(text):
        parts, buf, depth = [], [], 0
        for ch in text:
            if ch == "{":
                depth += 1
                buf.append(ch)
            elif ch == "}":
                depth -= 1
                buf.append(ch)
            elif ch == ";" and depth == 0:
                parts.append("".join(buf))
                buf = []
            else:
                buf.append(ch)
        if buf:
            parts.append("".join(buf))
        return parts
    parts = top_split(s)
    if len(parts) < 1:
        errs.append(f"{sku} {opt}: no variants")
    # Optional Multiple groups may have a single add-on (e.g. mosquito mesh).
    for i, part in enumerate(parts, 1):
        core = part.split("{", 1)[0]
        bits = core.split(",")
        # Name,Price,MinQty,MaxQty,Description,Image  => at least 6 fields, last may be empty
        if len(bits) < 6:
            errs.append(f"{sku} {opt} var {i}: expected 6 comma fields got {len(bits)}: {core[:80]}")
            continue
        name, price, minq, maxq = bits[0], bits[1], bits[2], bits[3]
        if not name.strip():
            errs.append(f"{sku} {opt} var {i}: empty name")
        if not re.fullmatch(r"-?\d+", price.strip()):
            errs.append(f"{sku} {opt} var {i}: bad price '{price}' in {name}")
        # description should not have been split if we sanitized
    return errs

def write_csv(path):
    rows = [product_row(p) for p in products]
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, quoting=csv.QUOTE_MINIMAL, extrasaction="raise")
        w.writeheader()
        for r in rows:
            w.writerow(r)
    # validate by re-reading
    errs = []
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != COLUMNS:
            errs.append(f"header mismatch:\n got {reader.fieldnames}\n want {COLUMNS}")
        got = list(reader)
    if len(got) != 13:
        errs.append(f"expected 13 products, got {len(got)}")
    skus = []
    opt_groups = 0
    opt_top_vars = 0
    nested_vars = 0
    for r in got:
        if r.get("Product.ID", "") != "":
            errs.append(f"{r['Product.SKU']}: Product.ID must be blank")
        if r["Product.Category"] != "Customize Your Stuff":
            errs.append(f"{r['Product.SKU']}: bad category")
        if r["Product.Min.Max.Quantity"] != "1,10":
            errs.append(f"{r['Product.SKU']}: qty")
        try:
            if int(r["Product.Price.Selling"]) < 1 or int(r["Product.Price.Cost"]) < 1:
                errs.append(f"{r['Product.SKU']}: selling/cost must be >= 1")
        except Exception as e:
            errs.append(f"{r['Product.SKU']}: selling/cost {e}")
        if r["Product.Inventory"].strip() != "":
            errs.append(f"{r['Product.SKU']}: inventory should be blank to leave tracking off")
        skus.append(r["Product.SKU"])
        for i in range(1, 6):
            name = r[f"Option{i}.Name"].strip()
            var = r[f"Option{i}.Variants"]
            if not name and not var:
                continue
            if not name or not var:
                errs.append(f"{r['Product.SKU']} Option{i}: name/variants mismatch")
                continue
            opt_groups += 1
            typ = r[f"Option{i}.Type"]
            if typ not in ("Single", "Multiple"):
                errs.append(f"{r['Product.SKU']} Option{i} bad type {typ}")
            if r[f"Option{i}.Required"] not in ("Yes", "No"):
                errs.append(f"{r['Product.SKU']} Option{i} bad required")
            if r[f"Option{i}.View"] not in ("LIST", "CARD"):
                errs.append(f"{r['Product.SKU']} Option{i} bad view")
            if r[f"Option{i}.Enable_Range"] != "NO" or r[f"Option{i}.Range"] != "0,0":
                errs.append(f"{r['Product.SKU']} Option{i} range fields")
            errs.extend(validate_variants(var, r["Product.SKU"], f"Option{i}"))
            # counts
            def top_split(text):
                parts, buf, depth = [], [], 0
                for ch in text:
                    if ch == "{":
                        depth += 1; buf.append(ch)
                    elif ch == "}":
                        depth -= 1; buf.append(ch)
                    elif ch == ";" and depth == 0:
                        parts.append("".join(buf)); buf = []
                    else:
                        buf.append(ch)
                if buf: parts.append("".join(buf))
                return parts
            tops = top_split(var)
            opt_top_vars += len(tops)
            for t in tops:
                if "{" in t:
                    inner = t[t.find("list(")+5:t.rfind(")")]
                    # split inner variants at depth 0
                    parts, buf, depth = [], [], 0
                    for ch in inner:
                        if ch in "{(":
                            depth += 1; buf.append(ch)
                        elif ch in "})":
                            depth -= 1; buf.append(ch)
                        elif ch == ";" and depth == 0:
                            parts.append("".join(buf)); buf = []
                        else:
                            buf.append(ch)
                    if buf: parts.append("".join(buf))
                    nested_vars += len([p for p in parts if p.strip()])
    if len(set(skus)) != len(skus):
        errs.append("duplicate SKUs")
    # forbid raw commas inside unquoted issues already handled by csv module
    return errs, {"products": len(got), "option_groups": opt_groups, "top_variants": opt_top_vars, "nested_variants": nested_vars, "skus": skus}

def update_xlsx():
    wb = load_workbook(SRC_XLSX)
    # --- 07 fill rates ---
    ws = wb["07_Price_Worksheet"]
    # map code -> (inclusive rate, note)
    fill_map = {
        "R-TEAK-CHAUKHAT": ("TEAK_FRAME",),
        "R-SAL-CHAUKHAT": ("SAL_FRAME",),
        "R-HW-CHAUKHAT": ("HW_FRAME",),
        "R-RUBBER-CHAUKHAT": ("RUBBER_FRAME",),
        "R-JAP16": ("JAP16",),
        "R-JAP18": ("JAP18",),
        "R-WPC": ("WPC_100x63",),
        "R-FLUSH-MR": ("FLUSH_MR",),
        "R-FLUSH-LAM": ("FLUSH_LAM",),
        "R-TEAK-LEAF": ("TEAK_LEAF",),
        "R-SAL-LEAF": ("SAL_LEAF",),
        "R-GLASS": ("GLASS",),
        "R-UPVC-WIN": ("UPVC_WIN",),
        "R-ALU-WIN": ("ALU_WIN",),
        "R-GRILL": ("GRILL",),
        "R-GATE-BASIC": ("GATE_BASIC",),
        "R-GATE-DES": ("GATE_DES",),
        "R-SHUT-MAN": ("SHUT_MAN",),
        "R-RAIL-MS": ("RAIL_MS",),
        "R-IRON-DOOR": ("IRON_DOOR",),
    }
    for r in range(4, 24):
        code = ws.cell(r, 1).value
        if code in fill_map:
            key = fill_map[code][0]
            ws.cell(r, 7, RATES[key])
            ws.cell(r, 7).number_format = "#,##0.00"
            ws.cell(r, 8, f"{NOTE}. {RATE_NOTES[key]} Fitting extra. GST included.")
            ws.cell(r, 7).fill = fill_green
            ws.cell(r, 8).fill = fill_green
            ws.cell(r, 8).alignment = wrap
            ws.cell(r, 8).font = font_small

    # --- 02 products lead / GST ---
    ws = wb["02_Products"]
    lead_by_sku = {p["sku"]: p["lead"] for p in products}
    for r in range(3, 16):
        sku = ws.cell(r, 1).value
        if sku in lead_by_sku:
            ws.cell(r, 14, lead_by_sku[sku])
            ws.cell(r, 14).fill = fill_green
            ws.cell(r, 15, f"GST-inclusive. Fitting extra. {NOTE}.")
            ws.cell(r, 15).fill = fill_green
            ws.cell(r, 15).alignment = wrap
            # cost still blank is ok; base sell stays 0/1 note
            ws.cell(r, 10, 1)
            ws.cell(r, 10).fill = fill_green
            if sku != "CUST-FABRICATION":
                ws.cell(r, 7, 1)
                ws.cell(r, 7).fill = fill_yellow
            else:
                ws.cell(r, 7, 1)
                ws.cell(r, 7).fill = fill_yellow

    # --- 10 inputs ---
    ws = wb["10_Arpit_Inputs"]
    answers = {
        3: f"{NOTE}. GST-inclusive midpoints filled in 07 column G and sheet 12_Grok_Defaults. See rate table.",
        4: f"{NOTE}. Kept a focused set: dropped Burma teak, Tata Eazyfit, SS Japani, frameless glass as a nest, gate automation, 14x7 gate, 2.5x4 window. Arpit can add later.",
        5: f"{NOTE}. Wood default 4x2.5 inch. Deltas: 3x2.5 -1000; 5x3 +3500; 6x3 +5500 per frame. WPC priced as three sections 180/220/280 per rft.",
        6: f"{NOTE}. Custom size uses the same nested prices as the standard mid size (3x7 doors/frames, 4x4 windows/grills, 4x6 gates, 8x10 shutters, 8 rft railings). Customer must write exact size in instructions.",
        7: f"{NOTE}. 4-sided flat extras: wood +2100, iron +500, WPC +650 (approx 3.5 ft x mid rate).",
        8: f"{NOTE}. Finish/colour are paid extras as listed. Fitting / installation is NOT included in rates.",
        9: f"{NOTE}. Iron door treated as leaf at Rs 930/sq ft GST-inclusive, derived from mid set 16500/21 x 1.18. If you sell a door+frame set, tell us and we will adjust.",
        10: f"{NOTE}. MS railing Rs 400/rft GST-inclusive for ~3 ft simple work. Listings had mixed units.",
        11: f"{NOTE}. Lead times written in each product description and 02_Products: 5-7 / 7-10 / 10-14 din.",
        12: f"{NOTE}. Selling prices are GST-inclusive. Fitting extra. Transport inside the usual Lucknow delivery area follows normal store delivery rules; no separate transport add-on in the CSV.",
        13: f"{NOTE}. CUST-FABRICATION booking minimum Rs 2500. Site visit Rs 500.",
        14: f"{NOTE}. Kept the standard size lists in the CSV (dropped a few very large/rare sizes). Add more after you review.",
        15: f"{NOTE}. Photos still needed - see 08_Images_Needed. Import can proceed without images.",
        16: f"{NOTE}. Assumed supply-only (fitting extra, not offered as an add-on in this CSV).",
        17: f"{NOTE}. Left payment as the store already has it (do not change Accept Orders or payment settings in this pass). Custom jobs may still need a follow-up if size is custom.",
    }
    for r, text in answers.items():
        ws.cell(r, 5, text)
        ws.cell(r, 5).fill = fill_green
        ws.cell(r, 5).alignment = wrap
        ws.cell(r, 5).font = font_body
        ws.cell(r, 6, "Grok default")
        ws.cell(r, 6).fill = fill_green
        ws.row_dimensions[r].height = 56

    # --- 11 checklist ---
    ws = wb["11_Upload_Checklist"]
    ws.cell(3, 4, "Ready — use Conmart_Custom_Products_import.csv")
    ws.cell(3, 4).fill = fill_green
    ws.cell(3, 5, "CSV generated with Grok-default GST-inclusive rates. Still do not import until you decide to. Store was not changed.")
    ws.cell(3, 5).alignment = wrap

    # --- new sheet 12 rates used ---
    if "12_Grok_Defaults" in wb.sheetnames:
        del wb["12_Grok_Defaults"]
    ws = wb.create_sheet("12_Grok_Defaults")
    banner(ws, "Grok default selling rates used in the import CSV — GST-inclusive, fitting extra. Arpit can change.", 7)
    headers = ["Rate key", "Unit", "Selling rate (INR, GST incl.)", "How it was set", "Used by", "Mark", "Cost used in CSV?"]
    for c, h in enumerate(headers, 1):
        ws.cell(2, c, h)
    style_header(ws, 2, 7)
    used_by = {
        "TEAK_FRAME": "CUST-WOOD-CHAUKHAT nested Teak",
        "SAL_FRAME": "CUST-WOOD-CHAUKHAT nested Sal",
        "HW_FRAME": "CUST-WOOD-CHAUKHAT nested Sheesham",
        "RUBBER_FRAME": "CUST-WOOD-CHAUKHAT nested Rubberwood",
        "JAP16": "CUST-IRON-CHAUKHAT 16g",
        "JAP18": "CUST-IRON-CHAUKHAT 18g",
        "WPC_100x63": "CUST-WPC-CHAUKHAT 100x63",
        "WPC_125x63": "CUST-WPC-CHAUKHAT 125x63",
        "WPC_150x63": "CUST-WPC-CHAUKHAT 150x63",
        "FLUSH_MR": "CUST-FLUSH-DOOR MR",
        "FLUSH_BWR": "CUST-FLUSH-DOOR BWR",
        "FLUSH_LAM": "CUST-FLUSH-DOOR laminate",
        "TEAK_LEAF": "CUST-TEAK-DOOR teak",
        "SAL_LEAF": "CUST-TEAK-DOOR sal/hardwood",
        "GLASS": "CUST-GLASS-DOOR alu/sliding",
        "ALU_WIN": "CUST-WINDOW aluminium",
        "UPVC_WIN": "CUST-WINDOW uPVC and glass uPVC door",
        "MS_WIN": "CUST-WINDOW MS",
        "GRILL": "CUST-MS-GRILL simple",
        "GRILL_DES": "CUST-MS-GRILL designer",
        "GATE_BASIC": "CUST-MS-GATE basic",
        "GATE_DES": "CUST-MS-GATE designer",
        "SHUT_MAN": "CUST-SHUTTER manual",
        "SHUT_GEAR": "CUST-SHUTTER gear",
        "SHUT_MOTOR": "CUST-SHUTTER motorised",
        "RAIL_MS": "CUST-RAILING MS",
        "RAIL_SS": "CUST-RAILING SS",
        "IRON_DOOR": "CUST-IRON-DOOR plain",
        "IRON_JALI": "CUST-IRON-DOOR jali",
        "IRON_DES": "CUST-IRON-DOOR designer",
        "FAB_MIN": "CUST-FABRICATION booking",
        "SITE_VISIT": "CUST-FABRICATION site visit",
    }
    units = {k: ("INR/rft" if any(x in k for x in ("FRAME", "JAP", "WPC", "RAIL")) else
                 "INR booking" if k in ("FAB_MIN", "SITE_VISIT") else "INR/sq ft") for k in RATES}
    for i, (k, rate) in enumerate(RATES.items(), 3):
        ws.cell(i, 1, k)
        ws.cell(i, 2, units[k])
        ws.cell(i, 3, rate)
        ws.cell(i, 3).number_format = "#,##0"
        ws.cell(i, 4, RATE_NOTES[k])
        ws.cell(i, 5, used_by.get(k, ""))
        ws.cell(i, 6, NOTE)
        ws.cell(i, 7, "Line prices are selling; product base sell/cost = 1. Option cost prices not in CSV variant string.")
        paint_row(ws, i, 7, green={3, 6})
        ws.row_dimensions[i].height = 36
    widths(ws, {"A": 18, "B": 14, "C": 18, "D": 70, "E": 32, "F": 28, "G": 36})
    finish_sheet(ws)
    ws.sheet_properties.tabColor = "067647"

    # --- import steps sheet ---
    if "13_Import_Steps" in wb.sheetnames:
        del wb["13_Import_Steps"]
    ws = wb.create_sheet("13_Import_Steps")
    banner(ws, "Import steps (store was not changed in this pass). Exact admin path from Hyperzod help.", 3)
    steps = [
        ("0", "Do not skip this: create the category first, then import. Do not turn Accept Orders on unless Arpit says so. Test on https://conmart.hyperzod.me."),
        ("1", "Open Hyperzod admin https://conmart.hyperzod.app. Go to Merchants and use Auto-Login to open the CONMART LKO merchant panel. (help.hyperzod.com/csv-product-import)"),
        ("2", "Create the category. In the merchant panel go to Catalog. Create a new Product Category whose name is exactly: Customize Your Stuff. Save. Add a tile image later if you have one. (help.hyperzod.com/add-a-product says you can create a category when adding products; creating it first avoids a failed import.)"),
        ("3", "In the merchant panel go to Catalogue and click Import. Choose the CSV import method. (help.hyperzod.com/csv-product-import)"),
        ("4", "Upload /workspace/Conmart_Custom_Products_import.csv (the file we generated). Keep Product.ID blank — it already is. Do not edit option syntax in Excel if possible; Excel can break nested braces. If you must open it, re-export as CSV UTF-8."),
        ("5", "On the Review & Edit screen check all 13 rows, category name, prices, and option columns. Fix any highlighted validation errors in that sheet. Then click Confirm Import. (Do not Confirm if the preview looks wrong.)"),
        ("6", "AFTER import, open each of the 13 new products and enable Product Instructions (special notes). This is not a documented CSV column, so it must be turned on in the product editor. Tell customers with Custom size to write exact H x W and wall depth there."),
        ("7", "On each product also confirm: inventory tracking is OFF, min qty 1 and max qty 10, required option groups are required, status is as you want (CSV is set to active), lead time text is in the description."),
        ("8", "Optional: Admin > Merchants > Edit Merchant > Custom Checkout Fields — add a required field scoped only to Customize Your Stuff for an opening photo / size note. Do not make this a global field on cement orders."),
        ("9", "Test only on https://conmart.hyperzod.me: pick a 3x7 teak chaukhat and check the price, pick Custom size and type a note, confirm a cement product is unchanged. Do not place a live order while Accept Orders is off, and do not enable Accept Orders without Arpit's yes."),
    ]
    ws.cell(2, 1, "Step")
    ws.cell(2, 2, "Action")
    ws.cell(2, 3, "")
    style_header(ws, 2, 2)
    for i, (n, t) in enumerate(steps, 3):
        ws.cell(i, 1, n)
        ws.cell(i, 2, t)
        paint_row(ws, i, 2)
        ws.merge_cells(start_row=i, start_column=2, end_row=i, end_column=3)
        ws.row_dimensions[i].height = 48
    widths(ws, {"A": 8, "B": 80, "C": 20})
    finish_sheet(ws)
    ws.sheet_properties.tabColor = "B42318"

    # update readme note
    ws = wb["00_ReadMe"]
    ws["A2"] = (
        "IMPORT CSV is ready: /workspace/Conmart_Custom_Products_import.csv. "
        "Rates in 07 column G and 12_Grok_Defaults are Grok defaults (GST-inclusive midpoints, fitting extra) — Arpit can change. "
        "Store has not been changed. Do not upload example-only prices from 06_Price_Guide; use the import CSV."
    )
    ws["A2"].fill = fill_orange
    ws["A2"].alignment = wrap

    desired = [
        "00_ReadMe", "01_Hyperzod_Rules", "02_Products", "03_Addon_Groups", "04_Options",
        "05_Standard_Sizes", "06_Price_Guide", "07_Price_Worksheet", "08_Images_Needed",
        "09_CSV_Template", "10_Arpit_Inputs", "11_Upload_Checklist", "12_Grok_Defaults",
        "13_Import_Steps",
    ]
    for i, name in enumerate(desired):
        if name in wb.sheetnames:
            wb.move_sheet(name, offset=i - wb.sheetnames.index(name))
    wb.save(OUT_XLSX)
    return list(wb.sheetnames)

def write_steps():
    text = """Conmart — Customize Your Stuff — Hyperzod import steps
Store was not changed in the research/generation pass. Import only when you are ready.
Test on https://conmart.hyperzod.me. Do not turn Accept Orders on unless Arpit says so.

File to upload: /workspace/Conmart_Custom_Products_import.csv

1. Open https://conmart.hyperzod.app. Go to Merchants and use Auto-Login to open the CONMART LKO merchant panel.
   Source: help.hyperzod.com/csv-product-import

2. Create the category first. In the merchant panel go to Catalog and create a Product Category named exactly:
   Customize Your Stuff
   (help.hyperzod.com/add-a-product: you can create a category from the product flow; creating it first is safer for CSV import.)

3. In the merchant panel go to Catalogue and click Import. Choose CSV import.
   Source: help.hyperzod.com/csv-product-import

4. Upload Conmart_Custom_Products_import.csv. Product.ID is already blank (required for new products).
   Prefer not to re-save this file from Excel — Excel can break nested { } option syntax.

5. On the Review & Edit screen check all 13 products, then Confirm Import. Fix any highlighted errors first.

6. AFTER import, open each of the 13 products and enable Product Instructions (not a documented CSV column).
   Also confirm inventory tracking is OFF, quantity 1 to 10, and required addons are required.

7. Optional: Admin > Merchants > Edit Merchant > Custom Checkout Fields — a required opening-photo / size-note field scoped only to this category.

8. Test on https://conmart.hyperzod.me only. Do not place a live order while Accept Orders is off.
"""
    STEPS.write_text(text, encoding="utf-8")

def main():
    write_steps()
    errs, counts = write_csv(OUT_CSV)
    sheets = update_xlsx()
    print("CSV", OUT_CSV, "bytes", OUT_CSV.stat().st_size)
    print("XLSX", OUT_XLSX, "bytes", OUT_XLSX.stat().st_size)
    print("COUNTS", counts)
    if errs:
        print("VALIDATION ERRORS:")
        for e in errs:
            print(" -", e)
        raise SystemExit(1)
    print("VALIDATION OK")
    print("SHEETS", sheets)
    # print a few sample prices
    print("SAMPLE 3x7 sal chaukhat", px(RATES["SAL_FRAME"], rft3(3, 7)))
    print("SAMPLE 3x7 teak chaukhat", px(RATES["TEAK_FRAME"], rft3(3, 7)))
    print("SAMPLE 3x7 teak door", px(RATES["TEAK_LEAF"], area(3, 7)))
    print("SAMPLE 3x7 flush lam", px(RATES["FLUSH_LAM"], area(3, 7)))

if __name__ == "__main__":
    main()

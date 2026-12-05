import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("06_Price_Guide")
banner(ws, "ROUGH market rates with sources. These are NOT Conmart prices. Do not upload them. Many are India-wide or single-vendor listings.", 13)
headers = [
    "Item", "Unit", "Low (INR)", "High (INR)", "Geography", "As-of / published",
    "What it usually includes", "Caveat", "Source", "URL", "Lucknow-specific?", "Confidence", "Use in worksheet?",
]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 13)

# (item, unit, low, high, geo, asof, includes, caveat, source, url, lko, conf, use)
SMF = "https://www.studiomatrx.org/guides/door-frame-cost-india"
SMM = "https://www.studiomatrx.org/guides/door-materials-comparison-india"
SMD = "https://www.studiomatrx.org/guides/flush-door-price-india"
IML = "https://dir.indiamart.com/lucknow/door-frames.html"
CIV = "https://civilinfo.net/rates/doors-windows/lucknow/"
guide = [
    ("Teak (CP/Burma) door FRAME — chaukhat", "INR / running foot", 600, 900, "India-wide (not Lucknow-specific)", "June 2026 (last verified June 2026)", "Frame timber/section only, usually planed. Excludes fitting, hardware, finishing, GST.", "Rate climbs with section size (4x2.5 vs 5x3 can differ a lot). '+' means premium grades can exceed 900.", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Example only (mid 750 used in 07)"),
    ("Sal wood door FRAME", "INR / running foot", 350, 650, "India-wide", "June 2026", "Frame timber only; fitting/GST extra.", "Default Indian site-made chaukhat; seasoning and anti-termite matter.", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Example only (mid 500)"),
    ("Other hardwood (sheesham, marandi, local) FRAME", "INR / running foot", 300, 600, "India-wide", "June 2026", "Frame timber only.", "Quality varies by species and seasoning.", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Example only (mid 450)"),
    ("Rubberwood FRAME", "INR / running foot", 250, 450, "India-wide", "June 2026", "Frame timber only.", "Must be treated against borer.", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Example only (mid 350)"),
    ("Steel / IS 4351 pressed FRAME", "INR / running foot (often sold as a set)", 250, 500, "India-wide", "June 2026", "Frame only, typically before fitting/GST.", "Different product from cheap Japani sheet frames.", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Context only"),
    ("Frame fixing labour (site-made)", "INR / door", 400, 1200, "India-wide", "June 2026", "Labour to set plumb and fix.", "Not timber cost.", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Extras option only"),
    ("Holdfasts / fixing hardware", "INR / door", 150, 600, "India-wide", "June 2026", "Hardware only.", "", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Extras option only"),
    ("Anti-termite treatment of timber frame", "INR / door", 100, 400, "India-wide", "June 2026", "Treatment only.", "", "Studio Matrx — Door Frame Cost in India 2026", SMF, "No", "Indicative range", "Extras option only"),
    ("Hardwood / sagwan door FRAME (Lucknow listing)", "INR / running foot", 350, 350, "Lucknow listing (Avadh Timber Merchant)", "Seen 29 Nov 2026 on IndiaMart Lucknow door-frames directory", "Unclear (listing says hardwood / sagwan, height 8 ft). Fitting/GST unknown.", "Single vendor listing, not a survey. Section size not fully specified.", "IndiaMart — Door Frames in Lucknow (Avadh Timber Merchant)", IML, "Yes (listing)", "Low — single listing", "Context only"),
    ("Japani 16 gauge chaukhat (Lucknow range box)", "INR / running foot", 108, 132, "Lucknow (IndiaMart category range)", "7 Dec 2025 (range box on IndiaMart Lucknow page, as previously indexed)", "Unclear whether fitting/GST included; gauge/profile matter.", "Directory range, not a signed quote. Other listings on the same page run ~Rs 60-140/ft or per piece (e.g. 3x7 Japani Rs 2,800/piece).", "IndiaMart — Door Frames in Lucknow", IML, "Yes (directory range)", "Medium-low", "Example only (mid 120)"),
    ("Japani 18 gauge chaukhat (Lucknow range box)", "INR / running foot", 99, 121, "Lucknow (IndiaMart category range)", "7 Dec 2025 (as previously indexed)", "Unclear inclusions.", "Same caveats as 16g range.", "IndiaMart — Door Frames in Lucknow", IML, "Yes (directory range)", "Medium-low", "Example only (mid 110)"),
    ("Tata Eazyfit iron doorframe (Lucknow listing)", "INR / running foot", 60, 60, "Lucknow listing (Iron Man)", "Seen 29 Nov 2026", "Unknown.", "Unusually low vs other Japani listings; verify before any use. Do not use as default.", "IndiaMart — Door Frames in Lucknow (Iron Man)", IML, "Yes (listing)", "Low", "No — too uncertain"),
    ("WPC chaukhat (Lucknow listings, common sections)", "INR / running foot", 120, 175, "Lucknow listings (several vendors on IndiaMart)", "Seen 29 Nov 2026", "Usually frame profile only.", "Section size changes price sharply. A 6x2.5 inch listing was Rs 467/ft (Satya Ventures). Plastwood listed Rs 151/ft with multiple sections.", "IndiaMart — Door Frames in Lucknow", IML, "Yes (listings)", "Medium-low", "Example only (mid 150 for common section)"),
    ("Wooden door FRAME sal/hardwood 100x63 mm (Lucknow editorial)", "INR / running foot", 209, 589, "Lucknow editorial estimate", "3 Aug 2026; page itself says needs update / not confirmed with a supplier", "Unknown.", "Do not treat as a quote.", "civilinfo.net — Doors & Windows Price in Lucknow", CIV, "Editorial only", "Low", "No"),
    ("Flush door — commercial / MR plain, typical 3x7, 32 mm", "INR / shutter", 1200, 2200, "India-wide", "June 2026", "Shutter only. Frame, hardware, GST extra.", "Grade/core/brand change the price a lot.", "Studio Matrx — Flush Door Price in India 2026", SMD, "No", "Indicative range", "Example for 3x7 MR (mid 1700)"),
    ("Flush door — both-side laminate, typical 3x7", "INR / shutter", 3000, 5500, "India-wide", "June 2026", "Shutter only.", "", "Studio Matrx — Flush Door Price in India 2026", SMD, "No", "Indicative range", "Example for 3x7 laminate (mid 4250)"),
    ("Flush door — BWP/marine plain, typical 3x7", "INR / shutter", 2800, 4500, "India-wide", "June 2026", "Shutter only.", "", "Studio Matrx — Flush Door Price in India 2026", SMD, "No", "Indicative range", "Context"),
    ("Flush door — veneered/designer, typical 3x7", "INR / shutter", 5500, 9000, "India-wide", "June 2026", "Shutter only. High end can exceed 9,000.", "", "Studio Matrx — Flush Door Price in India 2026", SMD, "No", "Indicative range", "Context"),
    ("CenturyPly flush doors (national list, IS 2202)", "INR / sq ft", 202, 396, "National brand list (not Lucknow retail)", "Price list file dated/posted Sep 2025 (setkar.in)", "List rate per sq ft by brand line and thickness (e.g. Club Prime 25 mm Rs 239 to 45 mm Rs 396; Bond Sainik 15-yr 25 mm Rs 223 to 40 mm Rs 325).", "Dealer/Lucknow street price may differ. GST and shutter conversion extra. Use only as brand-list context.", "setkar.in — CenturyPly Flush Doors Price List 2025 (PDF)", "https://setkar.in/wp-content/uploads/2025/09/Centuryply-Flush-Doors-price-list-2025.pdf", "No", "List price (national)", "Context (optional Rs/sq ft examples)"),
    ("Solid teak DOOR LEAF", "INR / sq ft of leaf", 800, 1500, "India-wide", "June 2026", "Leaf only. Frame, hardware, fitting, GST extra. Carved work is much higher (Rs 25,000-1,50,000+ per door noted).", "Grade (plantation vs Burma) and carving dominate. Not a Lucknow survey.", "Studio Matrx — Door Materials Compared (India) 2026", SMM, "No", "Indicative range", "Example only (mid 1150)"),
    ("Other solid wood (sal/mango/sheesham) DOOR LEAF", "INR / sq ft (or per door)", 800, 800, "India-wide", "June 2026", "Leaf only. Also quoted Rs 10,000-25,000+/door.", "Single ~Rs 800/sq ft figure in their table; treat as rough.", "Studio Matrx — Door Materials Compared (India) 2026", SMM, "No", "Indicative", "Example only (800)"),
    ("Designer teak door (Lucknow listing)", "INR / sq ft", 1550, 1550, "Lucknow listing", "IndiaMart product page (38 mm pure teak designer PU polish, 2057x914 mm)", "Unclear if frame included.", "Single listing, not an average.", "IndiaMart product listing, Lucknow", "https://www.indiamart.com/proddetail/38mm-pure-teak-designer-pu-polish-door-2856422331630.html", "Yes (listing)", "Low", "No"),
    ("Steel / pressed door SET", "INR / set", 8000, 25000, "India-wide", "June 2026", "Typically a set (leaf + often the steel frame) — confirm. GST extra unless stated.", "Very wide range. No solid Lucknow per-sq-ft door survey in this research.", "Studio Matrx — Door Materials Compared (India) 2026", SMM, "No", "Indicative range", "Context — Arpit must price"),
    ("Toughened glass door SYSTEM", "INR / sq ft of system", 450, 1200, "India-wide", "June 2026", "System (glass + frame/fittings) as described; GST may be extra.", "Frameless/patch and thicker glass sit at the high end. Not Lucknow-specific.", "Studio Matrx — Door Materials Compared (India) 2026", SMM, "No", "Indicative range", "Example only (mid 800)"),
    ("uPVC door/window opening", "INR / sq ft of opening", 400, 700, "India-wide", "June 2026", "Typical uPVC framed opening rate in that guide.", "Windows vs doors vary; confirm glass spec.", "Studio Matrx — Door Materials Compared (India) 2026", SMM, "No", "Indicative range", "Example only (mid 550)"),
    ("Aluminium sliding window (Lucknow editorial)", "INR / sq ft", 304, 713, "Lucknow editorial estimate", "3 Aug 2026; 'not confirmed with a supplier'", "Powder coated, 5 mm glass (as stated).", "Unverified starting range only.", "civilinfo.net — Doors & Windows Price in Lucknow", CIV, "Editorial only", "Low", "No (use India-wide mid with caution if needed)"),
    ("uPVC sliding window (Lucknow editorial)", "INR / sq ft", 399, 903, "Lucknow editorial estimate", "3 Aug 2026; 'not confirmed with a supplier'", "Multi-chamber, 5 mm glass (as stated).", "Unverified.", "civilinfo.net — Doors & Windows Price in Lucknow", CIV, "Editorial only", "Low", "No"),
    ("MS window grill (Lucknow listing)", "INR / sq ft", 380, 380, "Lucknow (Indian Steel, Bijnaur)", "Seen 29 Nov 2026", "Listing: simple/modern, 10 mm, powder coated. MOQ 100 sq ft listed.", "Single vendor; MOQ may not fit a one-window order. Not a market average.", "Indian Steel — MS Window Grills", "https://www.indiansteele.com/ms-window-grills.html", "Yes (listing)", "Low-medium (one vendor)", "Example only (380)"),
    ("Basic iron gate (Lucknow marketing guide)", "INR / sq ft", 250, 350, "Lucknow (Anaika Enterprises page)", "Seen 29 Nov 2026", "Unclear (guide text).", "Company marketing guide, not a formal quotation.", "Anaika Enterprises — Iron Gate Price in Lucknow", "https://anaikaenterprises.com/iron-gate-fabrication", "Yes (marketing)", "Low-medium", "Example only (mid 300) for BASIC"),
    ("Designer iron gate (Lucknow marketing guide)", "INR / sq ft", 400, 600, "Lucknow (Anaika Enterprises page)", "Seen 29 Nov 2026", "Unclear.", "Marketing guide. Other Lucknow listings for CNC/MS gates are often Rs 600-950/sq ft (Vaishno Mata Enterprises) — ranges disagree.", "Anaika Enterprises — Iron Gate Price in Lucknow", "https://anaikaenterprises.com/iron-gate-fabrication", "Yes (marketing)", "Low-medium", "Example only (mid 500) for DESIGNER — flag conflict"),
    ("MS / CNC gate (Lucknow listings, other vendor)", "INR / sq ft", 600, 950, "Lucknow (Vaishno Mata Enterprises listings)", "Seen 29 Nov 2026", "Listing-dependent; some list colour coating; MOQs 20-100 sq ft appear.", "Vendor list prices, not a survey. Conflicts with the Rs 400-600 'designer' marketing band above.", "Vaishno Mata Enterprises — Mild Steel Gate", "https://www.vaishnomataenterprises.com/mild-steel-gate.html", "Yes (listings)", "Low-medium", "Context"),
    ("Automatic iron gate (Lucknow marketing guide)", "INR / sq ft", 700, 700, "Lucknow (Anaika Enterprises)", "Seen 29 Nov 2026", "'Starting at' Rs 700/sq ft — probably not a complete installed spec.", "Unverified starting figure. Do not prefill automation with this.", "Anaika Enterprises — Iron Gate Price in Lucknow", "https://anaikaenterprises.com/iron-gate-fabrication", "Yes (marketing)", "Low", "No"),
    ("Iron rolling shutter, manual (Lucknow listing)", "INR / sq ft", 180, 180, "Lucknow (Indian Steel, Bijnaur)", "Seen 29 Nov 2026", "Listing: manual, painted, height example 11 ft. MOQ 50 sq ft listed.", "Single vendor. Motorised not priced on that page.", "Indian Steel — Rolling Shutter", "https://www.indiansteele.com/rolling-shutter.html", "Yes (listing)", "Low-medium (one vendor)", "Example only (180) for MANUAL"),
    ("MS railing (Lucknow / IndiaMart mixed listings)", "INR / sq ft or INR / ft (mixed units)", 180, 450, "Mostly Lucknow-area IndiaMart listings", "Seen 29 Nov 2026", "Unknown; some are per ft, some per sq ft, some much higher per ft for designer.", "Units are inconsistent (Rs 180-450/sq ft vs some Rs 300-1,500/ft). Do not use a mid blindly.", "IndiaMart — Mild Steel Railing (Lucknow suppliers appear in the directory)", "https://dir.indiamart.com/impcat/mild-steel-railing.html", "Partial", "Low", "No — Arpit must price"),
    ("GST on factory/branded doors & frames (typical)", "%", 18, 18, "India (typical mentioned in Studio Matrx guides)", "June 2026", "Often excluded from headline rates. Small carpenters may quote without GST invoice.", "Confirm whether Conmart prices are GST-inclusive.", "Studio Matrx door-frame and materials guides", SMF, "N/A", "Typical, not legal advice", "Ask Arpit"),
]
for i, row in enumerate(guide, 3):
    for c, v in enumerate(row, 1):
        ws.cell(i, c, v)
        if c in (3, 4) and isinstance(v, (int, float)):
            ws.cell(i, c).number_format = "#,##0"
    paint_row(ws, i, 13, yellow={3, 4})
    ws.row_dimensions[i].height = 52

nr = 3 + len(guide)
ws.merge_cells(start_row=nr, start_column=1, end_row=nr, end_column=13)
ws.cell(nr, 1, "Worked quantity reminder (Studio Matrx): a 3x7 three-sided chaukhat needs 17 running ft. At an example Rs 500/rft sal rate the timber alone is Rs 8,500, before fitting, hardware, finish and GST. A 'Rs 6,000 door' quote is often the leaf only.")
ws.cell(nr, 1).alignment = wrap
ws.row_dimensions[nr].height = 36
for c in range(1, 14):
    ws.cell(nr, c).fill = fill_orange
    ws.cell(nr, c).border = thin

widths(ws, {"A": 42, "B": 22, "C": 12, "D": 12, "E": 28, "F": 28, "G": 32, "H": 36, "I": 36, "J": 48, "K": 16, "L": 18, "M": 28})
finish_sheet(ws)
ws.sheet_properties.tabColor = "B54708"
wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("guide ok", len(guide))

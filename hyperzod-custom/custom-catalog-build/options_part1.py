# Option rows: (sku, g, group, en, hi, desc, logic, ex_price, ex_note, img, brief, sort, minq, maxq)

def door_sizes():
    return [
        ("2.5 ft x 7 ft (bathroom)", "2.5 x 7 ft (bathroom)", "Standard bathroom opening. 3-sided frame = 16.5 running ft. Leaf area = 17.5 sq ft.", 10),
        ("3 ft x 7 ft (bedroom / internal)", "3 x 7 ft (bedroom)", "Most common internal door. 3-sided frame = 17 rft. Leaf area = 21 sq ft.", 20),
        ("3.5 ft x 7 ft (main)", "3.5 x 7 ft (main)", "Common main-door width. 3-sided frame = 17.5 rft. Leaf area = 24.5 sq ft.", 30),
        ("4 ft x 7 ft", "4 x 7 ft", "Wide single leaf. 3-sided frame = 18 rft. Leaf area = 28 sq ft.", 40),
        ("5 ft x 7 ft (double leaf)", "5 x 7 ft (double)", "Double door opening. 3-sided frame = 19 rft. Leaf area = 35 sq ft.", 50),
        ("Custom size (write exact H x W x wall depth in instructions)", "Custom size (instructions mein exact size likhein)",
         "Not in the list. Write height, width, section/wall depth in the instructions box. Price may be a minimum; team can confirm after measurement.", 90),
    ]

def O(opts, sku, g, group, en, hi, desc, logic, ex_price, ex_note, img="Y", brief="", sort=0, minq=0, maxq=1):
    opts.append((sku, g, group, en, hi, desc, logic, ex_price, ex_note, "", "", minq, maxq, img, brief, sort))

def add_frame_and_wood_doors(opts):
    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-WOOD-CHAUKHAT", 1, "Opening size", en, hi, desc,
          "Variant price = 0; see nested wood prices in 07_Price_Worksheet", 0, "EXAMPLE: 0 on purpose", "N", "Size usually LIST, no thumb required", s)
    woods = [
        ("Teak / Sagwan (CP or plantation)", "Sagwan / teak", "Premium teak frame timber. Rate depends on section and grade (Burma vs plantation). Arpit to specify which teak he sells.",
         "FULL price for selected size at default 4x2.5 inch, 3-sided (rft x teak rate).", "Do not use India-wide mid of Rs 750/rft as our price. See 07_Price_Worksheet example column only.", "Photo of actual teak section / sample", 10),
        ("Sal wood", "Sal", "Standard hard timber for site-made chaukhat. Needs seasoning + anti-termite.",
         "FULL price for selected size at default section, 3-sided.", "Market context ~Rs 350-650/rft India-wide (Studio Matrx). Fill Arpit rate in worksheet.", "Sal section sample", 20),
        ("Sheesham / other hardwood", "Sheesham / hardwood", "Mid-tier hardwood. Quality varies — describe species if needed.",
         "FULL price for selected size, 3-sided.", "Market context ~Rs 300-600/rft India-wide.", "Hardwood sample", 30),
        ("Rubberwood (treated, finger-jointed)", "Rubberwood", "Kiln-dried engineered timber. Confirm Arpit supplies this; delete if not.",
         "FULL price for selected size, 3-sided.", "Market context ~Rs 250-450/rft India-wide.", "Rubberwood sample", 40),
    ]
    for en, hi, desc, logic, note, brief, s in woods:
        O(opts, "CUST-WOOD-CHAUKHAT", 2, "Wood type", en, hi, desc, logic, "", note, "Y", brief, s)
    sections = [
        ("3 x 2.5 inch (light internal)", "3 x 2.5 inch", "Lighter internal frames.", "Delta vs 4x2.5 (often slightly less).", "", "Arpit delta", "Y", "Section end-cut photo", 10),
        ("4 x 2.5 inch (default internal)", "4 x 2.5 inch", "Default assumed in Size->Wood full prices.", "Delta = 0", 0, "EXAMPLE 0 — default", "Y", "Section end-cut photo", 20),
        ("5 x 3 inch (main / thicker wall)", "5 x 3 inch", "Heavier, common on main doors / 9 inch walls.", "Positive delta (more timber per rft).", "", "Arpit delta — can be large", "Y", "Section end-cut photo", 30),
        ("6 x 3 inch (heavy / thick wall)", "6 x 3 inch", "Premium heavy section.", "Positive delta.", "", "Arpit delta", "Y", "Section end-cut photo", 40),
        ("Custom section (write in instructions)", "Custom section", "Non-standard section.", "Delta or 0 + confirm later.", "", "Arpit", "N", "", 90),
    ]
    for en, hi, desc, logic, ex, note, img, brief, s in sections:
        O(opts, "CUST-WOOD-CHAUKHAT", 3, "Section (width x depth)", en, hi, desc, logic, ex, note, img, brief, s)
    O(opts, "CUST-WOOD-CHAUKHAT", 4, "Frame type", "3-sided (no sill / no dehleez)", "3-side (bina dehleez)",
      "Standard Indian internal door frame: two jambs + one head.", "Delta = 0 (base calculation is 2H+W).", 0, "EXAMPLE 0", "N", "", 10)
    O(opts, "CUST-WOOD-CHAUKHAT", 4, "Frame type", "4-sided (with dehleez / threshold)", "4-side (dehleez ke saath)",
      "Adds a bottom member (extra 1 x width running ft).", "Approx delta = width_ft x wood rate. Single flat number is approximate across sizes.", "", "Arpit: either one average extra or nest later", "N", "", 20)
    for en, hi, desc, logic, ex, note, s, img in [
        ("Unfinished (raw, site polish later)", "Kacha / unfinished", "No factory finish.", "0", 0, "EXAMPLE 0", 10, "N"),
        ("Primer / sealant only", "Primer", "Ready for site paint.", "Delta", "", "Arpit", 20, "N"),
        ("Enamel paint (standard colour)", "Enamel paint", "Painted frame. Write colour in instructions if not in list.", "Delta", "", "Arpit", 30, "Y"),
        ("PU / melamine polish", "PU / polish", "Clear or stained polish.", "Delta", "", "Arpit", 40, "Y"),
    ]:
        O(opts, "CUST-WOOD-CHAUKHAT", 5, "Finish", en, hi, desc, logic, ex, note, img, "Finish swatch" if img=="Y" else "", s)
    for en, hi, desc, logic, note, s in [
        ("Anti-termite treatment", "Anti-termite", "Treatment of timber before fixing.", "Flat add-on per frame", "Market context sometimes ~Rs 100-400/door (Studio Matrx) — NOT our price", 10),
        ("Holdfasts + fixing hardware kit", "Holdfast / clamps", "Lugs/screws/anchors to fix frame to masonry.", "Flat add-on", "Market context sometimes ~Rs 150-600 — NOT our price", 20),
        ("Installation / fitting labour", "Fitting / lagana", "Only if Conmart will arrange fitting. Else omit this option.", "Flat add-on per door", "Market context frame fitting ~Rs 400-1,200 (Studio Matrx) — NOT our price. Arpit decide include or not.", 30),
    ]:
        O(opts, "CUST-WOOD-CHAUKHAT", 6, "Extras", en, hi, desc, logic, "", note, "N", "", s)

    # Iron chaukhat
    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-IRON-CHAUKHAT", 1, "Opening size", en, hi, desc, "Variant price = 0; nested type/gauge has full price", 0, "EXAMPLE: 0", "N", "", s)
    for en, hi, desc, logic, note, s in [
        ("Japani / PPGI 18 gauge", "Japani 18 gauge", "Thinner pressed frame, budget.", "FULL price for size, 3-sided", "Lucknow listings often ~Rs 99-121/ft for 18g Japanese patan (IndiaMart range box, 7 Dec 2025) — ROUGH, confirm gauge/profile", 10),
        ("Japani / PPGI 16 gauge", "Japani 16 gauge", "Heavier, more common durable choice.", "FULL price for size, 3-sided", "Lucknow listings often ~Rs 108-132/ft for 16g (IndiaMart range box, 7 Dec 2025) — ROUGH", 20),
        ("GI / MS pressed frame", "GI / MS frame", "Galvanised or mild steel pressed frame (specify what Arpit actually makes).", "FULL price", "India-wide IS 4351 steel frames often ~Rs 250-500/rft or sold as a set (Studio Matrx) — different product class than cheap Japani sheet", 30),
        ("Tata Eazyfit (if stocked)", "Tata Eazyfit", "Delete this variant if Arpit does not supply it.", "FULL price", "One Lucknow listing Rs 60/ft (IndiaMart, Iron Man) — unusually low; verify before any use", 40),
        ("Stainless steel Japani", "SS Japani", "Delete if not offered.", "FULL price", "Lucknow listings ~Rs 90-140/ft or per piece — mixed units, ROUGH", 50),
    ]:
        O(opts, "CUST-IRON-CHAUKHAT", 2, "Frame type / gauge", en, hi, desc, logic, "", note, "Y", "Profile photo", s)
    O(opts, "CUST-IRON-CHAUKHAT", 3, "Frame type (sides)", "3-sided (no sill)", "3-side", "Two jambs + head.", "0", 0, "EXAMPLE 0", "N", "", 10)
    O(opts, "CUST-IRON-CHAUKHAT", 3, "Frame type (sides)", "4-sided (with sill)", "4-side", "Adds bottom member.", "Delta approx width x rate", "", "Arpit", "N", "", 20)
    for en, hi, s in [("4 inch profile", "4 inch", 10), ("5 inch profile", "5 inch", 20), ("6 inch profile", "6 inch", 30),
                      ("Custom / match wall depth (write in instructions)", "Custom wall depth", 90)]:
        O(opts, "CUST-IRON-CHAUKHAT", 4, "Wall depth / profile", en, hi, "Match the wall thickness so the frame sits flush.",
          "Delta vs 5 inch default (Arpit sets default)", 0 if "5 inch" in en else "", "Default can be 5 inch at 0" if "5 inch" in en else "Arpit", "N", "", s)
    for en, hi, s in [("Primer only (red oxide / grey)", "Primer", 10), ("White", "Safed", 20), ("Black", "Kala", 30),
                      ("Brown", "Brown", 40), ("Powder coat — other colour (write in instructions)", "Powder coat / any rang", 50)]:
        O(opts, "CUST-IRON-CHAUKHAT", 5, "Colour / finish", en, hi, "Factory or shop finish.", "Usually +0 if included; else powder-coat delta", "", "Arpit", "Y", "Colour swatch", s)
    O(opts, "CUST-IRON-CHAUKHAT", 6, "Extras", "Installation / fitting", "Fitting", "If Conmart installs.", "Flat add-on", "", "Arpit", "N", "", 10)
    O(opts, "CUST-IRON-CHAUKHAT", 6, "Extras", "Extra rust protection / bitumen on embedded lugs", "Extra rust coat", "Optional.", "Flat add-on", "", "Arpit", "N", "", 20)

    # WPC
    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-WPC-CHAUKHAT", 1, "Opening size", en, hi, desc, "Price 0; nested section has full price", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, s, note in [
        ("75x50 mm (approx 3x2 inch)", "75x50 mm", 10, "Lucknow section lists often start here"),
        ("100x50 mm (approx 4x2 inch)", "100x50 mm", 20, ""),
        ("100x63 mm (approx 4x2.5 inch)", "100x63 mm", 30, "Common internal"),
        ("125x63 mm (approx 5x2.5 inch)", "125x63 mm", 40, ""),
        ("150x63 mm (approx 6x2.5 inch)", "150x63 mm", 50, "One Lucknow listing 6x2.5 inch at Rs 467/ft — section-sensitive"),
    ]:
        O(opts, "CUST-WPC-CHAUKHAT", 2, "Section", en, hi, "WPC rate depends heavily on section size.",
          "FULL price = rft x Arpit rate for this section, for the chosen size", "", note or "Lucknow listings often ~Rs 120-175/ft for common sections (ROUGH)", "Y", "Section photo", s)
    for en, hi, s in [("Teak tone", "Teak rang", 10), ("Rosewood / walnut tone", "Rosewood", 20), ("White", "Safed", 30), ("Grey", "Grey", 40)]:
        O(opts, "CUST-WPC-CHAUKHAT", 3, "Colour", en, hi, "Factory colour.", "Usually +0", 0, "EXAMPLE 0 unless Arpit charges more", "Y", "Colour swatch", s)
    O(opts, "CUST-WPC-CHAUKHAT", 4, "Frame type", "3-sided (no sill)", "3-side", "", "0", 0, "EXAMPLE 0", "N", "", 10)
    O(opts, "CUST-WPC-CHAUKHAT", 4, "Frame type", "4-sided (with sill)", "4-side", "Adds one width of WPC.", "Delta", "", "Arpit", "N", "", 20)
    O(opts, "CUST-WPC-CHAUKHAT", 5, "Extras", "Installation / fitting", "Fitting", "If offered.", "Flat", "", "Arpit", "N", "", 10)

    # Flush
    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-FLUSH-DOOR", 1, "Opening / shutter size", en, hi, desc + " Frame is a separate product.",
          "Price 0; nested grade/finish has full shutter price", 0, "EXAMPLE 0", "N", "", s)
    for i, (en, hi, desc, logic, note) in enumerate([
        ("MR-grade plain (to be painted)", "MR plain", "Interior dry rooms. Moisture-resistant glue, unfinished.", "FULL price for the selected size", "Studio Matrx 2026: ~Rs 1,200-2,200 per typical 3x7 shutter (India-wide, excl. frame/GST)"),
        ("BWR-grade plain", "BWR plain", "Better moisture resistance (kitchen / semi-damp).", "FULL price", "Studio Matrx 2026: ~Rs 2,000-3,200 per 3x7 shutter"),
        ("BWP / marine-grade plain", "BWP / marine", "Bathrooms and damp walls.", "FULL price", "Studio Matrx 2026: ~Rs 2,800-4,500 per 3x7 shutter"),
        ("Pre-laminated (one side)", "Laminate 1 side", "Factory laminate on one face.", "FULL price", "Studio Matrx 2026: ~Rs 2,200-4,000 per 3x7 shutter"),
        ("Laminated both sides", "Laminate dono side", "Decorative laminate both faces, sealed edges. Write laminate colour in instructions if needed.", "FULL price", "Studio Matrx 2026: ~Rs 3,000-5,500 per 3x7; some national retail lists ~Rs 210-300+/sq ft"),
        ("Veneered / designer (polished)", "Veneer / designer", "Natural veneer, grooves, polish.", "FULL price", "Studio Matrx 2026: ~Rs 5,500-9,000+ per 3x7 shutter"),
    ], 1):
        O(opts, "CUST-FLUSH-DOOR", 2, "Grade & finish", en, hi, desc, logic, "", note, "Y", "Door face photo", i * 10)
    for en, hi, s, note in [
        ("30 mm", "30 mm", 10, "Often slightly cheaper than 32 mm on brand lists"),
        ("32 mm (default internal)", "32 mm", 20, "Default; delta 0"),
        ("35 mm", "35 mm", 30, "Brand lists show a step-up (e.g. CenturyPly Club Prime 2025 list 32 mm Rs 289 vs 35 mm Rs 313 /sq ft — NATIONAL LIST, not Lucknow retail)"),
        ("38 mm", "38 mm", 40, ""),
        ("40 mm", "40 mm", 50, ""),
    ]:
        O(opts, "CUST-FLUSH-DOOR", 3, "Thickness", en, hi, "Thicker shutters cost more per sq ft on brand lists.", "Delta vs 32 mm default", 0 if "default" in en else "", note, "N", "", s)
    O(opts, "CUST-FLUSH-DOOR", 4, "Core / lipping", "Standard core (as supplied)", "Standard core", "Default.", "0", 0, "EXAMPLE 0", "N", "", 10)
    O(opts, "CUST-FLUSH-DOOR", 4, "Core / lipping", "Solid block-board core upgrade", "Solid core upgrade", "Heavier, less drum sound.", "Delta", "", "Arpit", "N", "", 20)
    O(opts, "CUST-FLUSH-DOOR", 4, "Core / lipping", "Hardwood lipping / edge band upgrade", "Hardwood edge", "Better edge durability.", "Delta", "", "Arpit", "N", "", 30)
    for en, hi, s in [("Hinges (3-4 nos, SS butt)", "Hinges", 10), ("Mortise / cylindrical lock", "Lock", 20),
                      ("Handle / pull", "Handle", 30), ("Tower bolt", "Tower bolt", 40)]:
        O(opts, "CUST-FLUSH-DOOR", 5, "Hardware add-on", en, hi, "Optional. Customer can also order hardware from the existing Door & Glass Hardware category.", "Flat add-on", "", "Arpit — or remove group and keep hardware as separate SKUs", "N", "", s)

    # Teak door
    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-TEAK-DOOR", 1, "Opening / leaf size", en, hi, desc + " Frame sold separately.", "Price 0; nested timber has full leaf price", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, desc, note, s in [
        ("Plantation / CP teak", "CP / plantation teak", "The usual sagwan commercial teak. Arpit to define grade.", "FULL price = area x Arpit teak rate. Studio Matrx India-wide leaf ~Rs 800-1,500+/sq ft (June 2026).", 10),
        ("Burma teak (only if offered)", "Burma teak", "Delete if not sold.", "FULL price, typically higher.", 20),
        ("Sal solid wood", "Sal", "Solid sal leaf.", "FULL price. Studio Matrx groups other solid wood around ~Rs 800/sq ft or Rs 10,000-25,000+/door.", 30),
        ("Sheesham / hardwood", "Sheesham", "Solid hardwood leaf.", "FULL price.", 40),
    ]:
        O(opts, "CUST-TEAK-DOOR", 2, "Timber", en, hi, desc, "FULL price for selected size", "", note, "Y", "Timber sample + door photo", s)
    for en, s in [("32 mm", 10), ("35 mm", 20), ("38 mm", 30), ("40 mm", 40)]:
        O(opts, "CUST-TEAK-DOOR", 3, "Thickness", en, en, "Leaf thickness.", "Delta vs 32 or 35 mm default", 0 if en == "35 mm" else "", "Arpit sets default", "N", "", s)
    for en, hi, s, note in [
        ("Plain / simple panel", "Sadharan panel", 10, "Default +0"),
        ("Moulded panel", "Moulded", 20, "Delta"),
        ("Designer / carved", "Carved / designer", 30, "Can be much higher; Studio Matrx notes carved teak Rs 25,000-1,50,000+ per door — India-wide, not a Lucknow quote"),
    ]:
        O(opts, "CUST-TEAK-DOOR", 4, "Design", en, hi, "Design complexity drives teak door price more than almost anything else.", "Delta vs plain (or full price if Arpit prefers to nest design)", "", note, "Y", "Design photo", s)
    for en, hi, s in [("Unfinished", "Kacha", 10), ("Melamine / PU polish", "PU polish", 20), ("Oil / wax", "Oil", 30)]:
        O(opts, "CUST-TEAK-DOOR", 5, "Finish", en, hi, "Factory or carpenter finish.", "Delta vs unfinished", 0 if "Unfinished" in en else "", "Arpit", "Y" if "PU" in en else "N", "Finish photo", s)
    for en, hi, s in [("Lock set", "Lock", 10), ("Handle", "Handle", 20), ("SS hinges", "Hinges", 30)]:
        O(opts, "CUST-TEAK-DOOR", 6, "Hardware add-on", en, hi, "Optional.", "Flat", "", "Arpit", "N", "", s)

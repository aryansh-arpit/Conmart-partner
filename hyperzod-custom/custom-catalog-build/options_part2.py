from options_part1 import O, door_sizes

def add_rest(opts):
    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-IRON-DOOR", 1, "Opening size", en, hi, desc, "Price 0; nested type/design has full price", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, desc, note, s in [
        ("Single leaf — plain", "Single, plain", "Simple MS/GI door leaf or set (Arpit to say which).", "FULL price for size", 10),
        ("Single leaf — jali / vented", "Single, jali", "With grill/jali work.", "FULL price", 20),
        ("Single leaf — designer / CNC", "Single, designer", "Cut-work / designer panel.", "FULL price", 30),
        ("Double leaf", "Double door", "For 5x7 and similar openings; still selectable on smaller sizes if needed.", "FULL price", 40),
        ("Security door set (door + steel frame)", "Security set (frame + door)", "Only if Arpit sells a combined set. Otherwise delete.", "FULL price for the set. Studio Matrx India-wide steel sets ~Rs 8,000-25,000 (June 2026).", 50),
    ]:
        O(opts, "CUST-IRON-DOOR", 2, "Type & design", en, hi, desc, "FULL price for selected size", "", note, "Y", "Door design photo", s)
    for en, s in [("18 gauge", 10), ("16 gauge (default)", 20), ("14 gauge", 30)]:
        O(opts, "CUST-IRON-DOOR", 3, "Sheet gauge", en, en, "Thicker sheet costs more and is more secure.", "Delta vs 16g default", 0 if "default" in en else "", "Arpit", "N", "", s)
    for en, hi, s in [("Primer only", "Primer", 10), ("Enamel paint", "Enamel", 20), ("Powder coat", "Powder coat", 30), ("Hammer tone", "Hammer tone", 40)]:
        O(opts, "CUST-IRON-DOOR", 4, "Colour / finish", en, hi, "Finish.", "Delta vs primer or included", "", "Arpit", "Y", "Colour photo", s)
    for en, hi, s in [("Lock + handle", "Lock + handle", 10), ("Peephole", "Peephole", 20), ("Installation", "Fitting", 30)]:
        O(opts, "CUST-IRON-DOOR", 5, "Hardware / extras", en, hi, "Optional.", "Flat", "", "Arpit", "N", "", s)

    for en, hi, desc, s in door_sizes():
        O(opts, "CUST-GLASS-DOOR", 1, "Opening size", en, hi, desc, "Price 0; nested type has full system price (area x rate)", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, desc, note, s in [
        ("Aluminium framed swing door", "Aluminium frame, swing", "Framed toughened glass swing door.", "FULL price. System rates often sit inside Rs 450-1,200/sq ft India-wide (Studio Matrx June 2026).", 10),
        ("uPVC framed door", "uPVC frame", "uPVC frame with glass.", "FULL price. uPVC openings often ~Rs 400-700/sq ft (Studio Matrx).", 20),
        ("Frameless patch / floor-spring door", "Frameless patch", "Patch fittings, floor spring. Needs precise site measure.", "FULL price, usually at the higher end of the glass-system range.", 30),
        ("Sliding glass door", "Sliding", "Sliding track system (single/double).", "FULL price.", 40),
    ]:
        O(opts, "CUST-GLASS-DOOR", 2, "Door type", en, hi, desc, "FULL price for selected size", "", note, "Y", "System photo", s)
    for en, hi, s in [("8 mm toughened, clear", "8 mm clear", 10), ("10 mm toughened, clear (default)", "10 mm clear", 20),
                      ("12 mm toughened, clear", "12 mm clear", 30), ("Frosted / film", "Frosted", 40), ("Tinted", "Tinted", 50)]:
        O(opts, "CUST-GLASS-DOOR", 3, "Glass", en, hi, "Always toughened or laminated for door-height panes (IS practice).", "Delta vs 10 mm clear default", 0 if "default" in en else "", "Arpit", "Y" if "Frosted" in en or "Tinted" in en else "N", "Glass sample", s)
    for en, hi, s in [("Floor spring upgrade", "Floor spring", 10), ("Lock + handle / patch lock", "Lock + handle", 20), ("Installation", "Fitting", 30)]:
        O(opts, "CUST-GLASS-DOOR", 4, "Hardware extras", en, hi, "Optional / if not already in the system price.", "Flat or included — Arpit to say", "", "Arpit", "N", "", s)

    GRILL = [
        ("3 ft x 3 ft window", "3x3 window", "9 sq ft", 10), ("4 ft x 3 ft window", "4x3 window", "12 sq ft", 20),
        ("4 ft x 4 ft window", "4x4 window", "16 sq ft", 30), ("5 ft x 4 ft window", "5x4 window", "20 sq ft", 40),
        ("6 ft x 4 ft window", "6x4 window", "24 sq ft", 50), ("6 ft x 3 ft balcony", "6x3 balcony", "18 sq ft", 60),
        ("8 ft x 3 ft balcony", "8x3 balcony", "24 sq ft", 70), ("10 ft x 3 ft balcony", "10x3 balcony", "30 sq ft", 80),
        ("Custom size (write W x H in instructions)", "Custom size", "Minimum price; confirm after measure", 90),
    ]
    for en, hi, desc, s in GRILL:
        O(opts, "CUST-MS-GRILL", 1, "Opening size", en, hi, desc, "Price 0; nested design has full price (area x rate)", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, s, note in [
        ("Window grill — simple / straight bar", "Window, simple", 10, "Lucknow listing example: Rs 380/sq ft iron window grill (Indian Steel, Bijnaur) — single vendor, MOQ 100 sq ft listed, NOT our price"),
        ("Window grill — designer", "Window, designer", 20, "Usually higher than simple; Arpit rate"),
        ("Balcony grill / railing-grill", "Balcony grill", 30, "Arpit rate"),
        ("Staircase guard", "Staircase", 40, "Arpit rate"),
    ]:
        O(opts, "CUST-MS-GRILL", 2, "Use & design", en, hi, "Design photo recommended.", "FULL price for selected size", "", note, "Y", "Design photo", s)
    for en, s in [("8 mm", 10), ("10 mm (default)", 20), ("12 mm", 30), ("16 mm", 40)]:
        O(opts, "CUST-MS-GRILL", 3, "Bar / section", en, en, "Bar thickness.", "Delta vs 10 mm", 0 if "default" in en else "", "Arpit", "N", "", s)
    for en, hi, s in [("Red oxide primer only", "Primer", 10), ("Enamel paint", "Enamel", 20), ("Powder coat", "Powder coat", 30)]:
        O(opts, "CUST-MS-GRILL", 4, "Finish", en, hi, "Finish.", "Delta vs primer or included", "", "Arpit", "N", "", s)
    O(opts, "CUST-MS-GRILL", 5, "Extras", "Installation", "Fitting", "If offered.", "Flat", "", "Arpit", "N", "", 10)

    GATE = [
        ("3.5 ft x 6 ft (wicket / side)", "3.5x6", "21 sq ft", 10), ("4 ft x 6 ft single", "4x6 single", "24 sq ft", 20),
        ("5 ft x 6 ft", "5x6", "30 sq ft", 30), ("8 ft x 6 ft double", "8x6 double", "48 sq ft", 40),
        ("10 ft x 6 ft double", "10x6", "60 sq ft", 50), ("12 ft x 6 ft", "12x6", "72 sq ft", 60),
        ("14 ft x 7 ft", "14x7", "98 sq ft", 70), ("Custom size (write W x H in instructions)", "Custom", "Minimum + confirm", 90),
    ]
    for en, hi, desc, s in GATE:
        O(opts, "CUST-MS-GATE", 1, "Gate size (W x H)", en, hi, desc, "Price 0; nested design has full price", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, s, note in [
        ("Single / double — basic", "Basic", 10, "Lucknow marketing guide: basic iron gates Rs 250-350/sq ft (Anaika Enterprises) — ROUGH, not a formal quote"),
        ("Designer / CNC laser", "Designer / CNC", 20, "Lucknow listings often Rs 600-950/sq ft (e.g. Vaishno Mata Enterprises); Anaika guide designer Rs 400-600/sq ft — ranges disagree, Arpit rate required"),
        ("Sliding gate", "Sliding", 30, "Usually higher; automation is a separate extra"),
    ]:
        O(opts, "CUST-MS-GATE", 2, "Type & design", en, hi, "Design drives price strongly.", "FULL price for selected size", "", note, "Y", "Gate design photo", s)
    for en, hi, s in [("Primer", "Primer", 10), ("Enamel", "Enamel", 20), ("Powder coat", "Powder coat", 30)]:
        O(opts, "CUST-MS-GATE", 3, "Finish", en, hi, "Finish.", "Delta or included", "", "Arpit", "Y", "Finish photo", s)
    O(opts, "CUST-MS-GATE", 4, "Extras", "Wicket / pedestrian door in the leaf", "Wicket gate", "Small door inside a large gate.", "Flat or per-sqft extra", "", "Arpit", "N", "", 10)
    O(opts, "CUST-MS-GATE", 4, "Extras", "Automation / motor (sliding or swing)", "Motor / automatic", "Motor + accessories. Anaika Lucknow guide: automatic starting at Rs 700/sq ft — unverified as a complete installed price.", "Flat or rate uplift", "", "Arpit — do not use Rs 700/sq ft without his confirmation", "N", "", 20)
    O(opts, "CUST-MS-GATE", 4, "Extras", "Installation", "Fitting", "If offered.", "Flat", "", "Arpit", "N", "", 30)

    WIN = [
        ("2.5 ft x 4 ft", "2.5x4", "10 sq ft", 10), ("3 ft x 3 ft", "3x3", "9 sq ft", 20),
        ("3 ft x 4 ft", "3x4", "12 sq ft", 30), ("4 ft x 3 ft", "4x3", "12 sq ft", 40),
        ("4 ft x 4 ft", "4x4", "16 sq ft", 50), ("5 ft x 4 ft", "5x4", "20 sq ft", 60),
        ("6 ft x 4 ft", "6x4", "24 sq ft", 70), ("Custom size (write W x H in instructions)", "Custom", "Minimum + confirm", 90),
    ]
    for en, hi, desc, s in WIN:
        O(opts, "CUST-WINDOW", 1, "Window size", en, hi, desc, "Price 0; nested material/type has full price", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, s, note in [
        ("Aluminium sliding", "Aluminium sliding", 10, "civilinfo.net Lucknow editorial 3 Aug 2026: Rs 304-713/sq ft powder-coated 5 mm glass — NOT supplier-confirmed. Studio Matrx aluminium often inside Rs 450-1,200/sq ft system band."),
        ("Aluminium casement / openable", "Aluminium casement", 20, "Arpit rate"),
        ("uPVC sliding", "uPVC sliding", 30, "Studio Matrx ~Rs 400-700/sq ft opening; civilinfo.net Lucknow editorial Rs 399-903/sq ft — unverified locally"),
        ("uPVC casement", "uPVC casement", 40, "Arpit rate"),
        ("MS / iron window", "MS window", 50, "Arpit rate (fabrication)"),
    ]:
        O(opts, "CUST-WINDOW", 2, "Material & type", en, hi, "Material + opening type.", "FULL price for selected size", "", note, "Y", "Window photo", s)
    for en, hi, s in [("5 mm clear", "5 mm clear", 10), ("6 mm clear", "6 mm clear", 20), ("Frosted", "Frosted", 30), ("Toughened upgrade", "Toughened", 40)]:
        O(opts, "CUST-WINDOW", 3, "Glazing", en, hi, "Glass type.", "Delta vs 5 mm clear if not already in system rate", 0 if en == "5 mm clear" else "", "Arpit", "N", "", s)
    for en, hi, s in [("White", "Safed", 10), ("Brown", "Brown", 20), ("Grey / anthracite", "Grey", 30), ("Woodgrain", "Woodgrain", 40)]:
        O(opts, "CUST-WINDOW", 4, "Colour", en, hi, "Profile colour.", "Usually +0", 0, "EXAMPLE 0 unless premium woodgrain costs more", "Y", "Colour swatch", s)
    O(opts, "CUST-WINDOW", 5, "Extras", "Mosquito mesh / screen", "Mesh / macchar jaali", "Sliding or hinged mesh.", "Flat or per-sqft add-on", "", "Arpit", "N", "", 10)
    O(opts, "CUST-WINDOW", 5, "Extras", "Installation", "Fitting", "If offered.", "Flat", "", "Arpit", "N", "", 20)

    for en, s in [("4 running ft", 10), ("6 running ft", 20), ("8 running ft", 30), ("10 running ft", 40),
                  ("12 running ft", 50), ("16 running ft", 60), ("20 running ft", 70),
                  ("Custom length (write exact rft in instructions)", 90)]:
        O(opts, "CUST-RAILING", 1, "Length (running feet)", en, en, "Standard balcony/stair run. Height assumed 3 ft unless changed in next groups.", "Price 0; nested material has full price (length x rate)", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, s, note in [
        ("Balcony — mild steel", "Balcony, MS", 10, "Lucknow/IndiaMart listings mixed: ~Rs 180-450/sq ft or ~Rs 300-350/ft — units inconsistent, Arpit rate required"),
        ("Staircase — mild steel", "Seedhi, MS", 20, "Same — Arpit rate"),
        ("Stainless steel", "SS railing", 30, "Usually higher than MS; no Lucknow SS rate confirmed in this research"),
        ("Glass + SS", "Glass + SS", 40, "Premium; Arpit rate"),
    ]:
        O(opts, "CUST-RAILING", 2, "Location & material", en, hi, "Material and location.", "FULL price for selected length", "", note, "Y", "Railing photo", s)
    for en, hi, s in [("Standard height ~3 ft, simple design", "3 ft, simple", 10),
                      ("Standard height, designer pattern", "3 ft, designer", 20),
                      ("Taller / custom height (write in instructions)", "Custom height", 30)]:
        O(opts, "CUST-RAILING", 3, "Height & design", en, hi, "Height + pattern.", "Delta vs simple 3 ft", 0 if "simple" in en else "", "Arpit", "Y" if "designer" in en else "N", "Pattern photo", s)
    for en, hi, s in [("Enamel paint", "Enamel", 10), ("Powder coat", "Powder coat", 20), ("SS polish (if SS)", "SS polish", 30)]:
        O(opts, "CUST-RAILING", 4, "Finish", en, hi, "Finish.", "Delta or included", "", "Arpit", "N", "", s)
    O(opts, "CUST-RAILING", 5, "Extras", "Installation", "Fitting", "If offered.", "Flat", "", "Arpit", "N", "", 10)

    SHUT = [
        ("8 ft x 8 ft", "8x8", "64 sq ft", 10), ("8 ft x 10 ft", "8x10", "80 sq ft", 20),
        ("10 ft x 8 ft", "10x8", "80 sq ft", 30), ("10 ft x 10 ft", "10x10", "100 sq ft", 40),
        ("12 ft x 8 ft", "12x8", "96 sq ft", 50), ("12 ft x 10 ft", "12x10", "120 sq ft", 60),
        ("14 ft x 10 ft", "14x10", "140 sq ft", 70), ("Custom size (write W x H in instructions)", "Custom", "Minimum + confirm", 90),
    ]
    for en, hi, desc, s in SHUT:
        O(opts, "CUST-SHUTTER", 1, "Shutter size (W x H)", en, hi, desc, "Price 0; nested operation has full price", 0, "EXAMPLE 0", "N", "", s)
    for en, hi, s, note in [
        ("Manual (push / hand)", "Manual", 10, "Lucknow listing: Indian Steel iron rolling shutter Rs 180/sq ft, manual, painted, MOQ 50 sq ft — single vendor, NOT our price"),
        ("Gear and rod", "Gear", 20, "Usually above manual; Arpit rate"),
        ("Motorised / remote", "Motorised", 30, "Higher; motor may be a large flat extra. No Lucknow motorised rate confirmed here."),
    ]:
        O(opts, "CUST-SHUTTER", 2, "Operation", en, hi, "How the shutter is operated.", "FULL price for selected size", "", note, "Y", "Shutter photo", s)
    for en, s in [("MS 20 gauge", 10), ("MS 18 gauge (default)", 20), ("GI / coated", 30)]:
        O(opts, "CUST-SHUTTER", 3, "Slat gauge / material", en, en, "Slat material and thickness.", "Delta vs 18g MS default", 0 if "default" in en else "", "Arpit", "N", "", s)
    for en, hi, s in [("Blue", "Neela", 10), ("Grey", "Grey", 20), ("Brown", "Brown", 30), ("Other (write in instructions)", "Other rang", 40)]:
        O(opts, "CUST-SHUTTER", 4, "Colour", en, hi, "Paint or powder coat.", "Usually included", 0, "EXAMPLE 0", "Y", "Colour photo", s)
    O(opts, "CUST-SHUTTER", 5, "Extras", "Side locks", "Side lock", "Optional.", "Flat", "", "Arpit", "N", "", 10)
    O(opts, "CUST-SHUTTER", 5, "Extras", "Installation", "Fitting", "If offered.", "Flat", "", "Arpit", "N", "", 20)

    for en, hi, s in [
        ("Custom MS / iron work (describe in instructions)", "Custom lohe ka kaam", 10),
        ("Custom woodwork (describe in instructions)", "Custom lakdi ka kaam", 20),
        ("Window shade / shed / other site fabrication", "Shade / other site work", 30),
        ("Something else (describe in instructions)", "Kuch aur", 40),
    ]:
        O(opts, "CUST-FABRICATION", 1, "Work type", en, hi, "Must describe the job, sizes and photos via instructions / checkout upload. This is a booking / minimum, not a final calculated price.",
          "Minimum booking amount — ARPIT must set (same or different per type)", "", "Do not go live with 0", "N", "", s)
    for en, hi, s in [("Mild steel", "MS", 10), ("Stainless steel", "SS", 20), ("Wood", "Lakdi", 30), ("Mixed", "Mixed", 40)]:
        O(opts, "CUST-FABRICATION", 2, "Material", en, hi, "Material hint for the workshop.", "Usually +0 at booking stage", 0, "EXAMPLE 0", "N", "", s)
    O(opts, "CUST-FABRICATION", 3, "Site visit needed?", "No, sizes are final", "Nahi, size final hai", "Customer believes sizes are exact.", "0", 0, "EXAMPLE 0", "N", "", 10)
    O(opts, "CUST-FABRICATION", 3, "Site visit needed?", "Yes, please visit / call to measure", "Haan, measure karna hai", "If Arpit charges a visit fee, put it as the addon price; else 0.", "Flat visit fee or 0", "", "Arpit", "N", "", 20)

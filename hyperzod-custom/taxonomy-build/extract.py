from __future__ import annotations
import re
from maps import SUB_MAP, SKU_OVERRIDE

def price_band(p):
    if p is None:
        return ""
    try:
        x = float(p)
    except (TypeError, ValueError):
        return ""
    if x < 500:
        return "Under ₹500"
    if x < 1000:
        return "₹500–₹1,000"
    if x < 2500:
        return "₹1,000–₹2,500"
    if x < 5000:
        return "₹2,500–₹5,000"
    if x < 10000:
        return "₹5,000–₹10,000"
    return "Above ₹10,000"


def norm_space(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def extract_facets(row, new_cat, new_sub):
    name = norm_space(row.get("Product Name"))
    model = norm_space(row.get("Model/Grade/Type"))
    size = norm_space(row.get("Size/Pack size/Dimensions"))
    specs = norm_space(row.get("Specifications"))
    brand = norm_space(row.get("Brand"))
    blob = " | ".join([name, model, size, specs])
    low = blob.lower()

    typ = size_f = grade = pack = colour = finish = ""
    extra = []

    m = re.search(r"(\d+(?:\.\d+)?)\s*kg(?:\s*bag)?", low)
    if m:
        pack = m.group(1) + " kg"
        if "bag" in low:
            pack += " bag"
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|liters)\b", low)
    if m and not pack:
        pack = f"{m.group(1)} L"
    m = re.search(r"(\d+(?:\.\d+)?)\s*ml\b", low)
    if m and not pack:
        pack = f"{m.group(1)} ml"

    colour_map = {
        "matte black": "Matte Black", "matt black": "Matte Black", "chrome": "Chrome",
        "white": "White", "black": "Black", "grey": "Grey", "gray": "Grey",
        "blue": "Blue", "green": "Green", "red": "Red", "anthracite": "Anthracite",
        "sss": "SSS (stainless)",
    }
    for c, lab in colour_map.items():
        if re.search(rf"\b{re.escape(c)}\b", low):
            colour = lab
            break

    if new_cat == "Cement & Binders":
        if "opc 53" in low or "ordinary portland" in low:
            typ = grade = "OPC 53"
        elif "white cement" in low or new_sub == "White Cement":
            typ = grade = "White Cement"
        elif "ppc" in low or "pozzolana" in low:
            typ = grade = "PPC"
        if not pack and "50 kg" in low:
            pack = "50 kg bag"

    elif new_cat == "Electrical & Lighting":
        if new_sub == "Wires & Cables":
            if "fr-lsh" in low or "frlsh" in low or "low smoke" in low:
                typ = "FR-LSH"
            elif "cat6" in low or "cat 6" in low:
                typ = "CAT6 LAN"
            elif "speaker" in low:
                typ = "Speaker cable"
            elif re.search(r"\bfr\b", low) or "flame retardant" in low:
                typ = "FR"
            m = re.search(r"(\d+(?:\.\d+)?)\s*(?:sq\.?\s*mm|sqmm|mm²)", low)
            if m:
                size_f = f"{m.group(1)} sq mm"
            m = re.search(r"(\d+)\s*(?:m|metre|meter|mtr)\b", low)
            if m:
                extra.append(f"Length: {m.group(1)} m")
        elif new_sub == "Switches & Sockets":
            if "socket" in low:
                typ = "Socket"
            elif any(x in low for x in ("blank plate", "plate with frame", "mounting plate", "chakka")):
                typ = "Plate / box"
            elif "regulator" in low or "dimmer" in low:
                typ = "Regulator / dimmer"
            elif "bell" in low:
                typ = "Bell push"
            elif "holder" in low:
                typ = "Holder"
            elif "switch" in low:
                typ = "Switch"
            m = re.search(r"(\d+)\s*module", low)
            if m:
                size_f = f"{m.group(1)} module"
            m = re.search(r"(\d+)\s*a\b", low)
            if m:
                extra.append(f"Rating: {m.group(1)}A")
        elif new_sub == "LED Lights & Panels":
            for t, lab in [("cob","COB spotlight"),("downlight","Downlight"),("strip","LED strip"),
                           ("batten","Batten / tube"),("tube","Batten / tube"),("panel","LED panel"),
                           ("driver","LED driver"),("rope","Rope / string light"),("bulb","LED bulb"),
                           ("diffuser","Profile / diffuser")]:
                if t in low:
                    typ = lab
                    break
            m = re.search(r"(\d+)\s*mm", low)
            if m:
                size_f = f"{m.group(1)} mm"
        elif new_sub == "Fans & Ventilation":
            typ = "BLDC ceiling fan" if "bldc" in low else ("Exhaust fan" if "exhaust" in low else ("Fan accessory" if "accessory" in low or "canopy" in low else "Ceiling fan"))
        elif new_sub == "MCB, RCCB & Distribution Boards":
            if "rccb" in low or "rcbo" in low:
                typ = "RCCB / RCBO"
            elif "spn" in low:
                typ = "SPN DB"
            elif "tpn" in low:
                typ = "TPN DB"
            elif "mcb" in low:
                typ = "MCB"
            else:
                typ = "Distribution board"
        elif new_sub == "Inverters, Batteries & Stabilizers":
            if "battery" in low:
                typ = "Inverter battery"
                m = re.search(r"(\d+)\s*ah", low)
                if m:
                    size_f = f"{m.group(1)} Ah"
            elif "stabilizer" in low:
                typ = "Stabilizer"
            else:
                typ = "Inverter"
        elif new_sub == "Conduits, Boxes & Glands":
            if any(x in low for x in ("junction", "concealed", "back box", "fan box")):
                typ = "Box"
            elif "bend" in low or "collar" in low:
                typ = "Bend / collar"
            elif "gland" in low or "lug" in low:
                typ = "Gland / lug"
            elif "conduit" in low or "casing" in low:
                typ = "Conduit / casing"
            m = re.search(r"(\d+)\s*mm", low)
            if m:
                size_f = f"{m.group(1)} mm"

    elif new_cat == "Plumbing & Sanitary":
        if "cpvc" in low:
            typ = "CPVC"
        elif "swr" in low:
            typ = "PVC SWR"
        elif "brass" in low:
            typ = "Brass"
        elif "quartz" in low:
            typ = "Quartz"
        elif "stainless" in low or re.search(r"\bss\b", low):
            typ = "Stainless steel"
        if new_sub in ("Pipes (CPVC, PVC, SWR)", "Pipe Fittings, Valves & Clips"):
            m = re.search(r"(\d+)\s*mm", low)
            if m:
                size_f = f"{m.group(1)} mm"
        if new_sub == "Kitchen Sinks":
            bits = []
            if typ:
                bits.append(typ)
            if "double bowl" in low:
                bits.append("Double bowl")
            elif "undermount" in low:
                bits.append("Undermount")
            elif "drainboard" in low or "drain board" in low:
                bits.append("With drainboard")
            typ = " · ".join(bits) if bits else "Single bowl SS"
            m = re.search(r"(\d{2}\s*x\s*\d{2})", low)
            if m:
                size_f = m.group(1).replace(" ", "")
        if "wall mount" in low or "wall-mounted" in low:
            extra.append("Mount: Wall")
        elif "table mount" in low or "deck" in low or "table top" in low:
            extra.append("Mount: Deck / table")

    elif new_cat == "Tiling & Adhesives":
        if "epoxy" in low:
            typ = "Epoxy"
        elif any(x in low for x in ("vfa", "vitrified", "large format", "extrofix")):
            typ = "Vitrified / large format"
        elif "flex" in low or "stone" in low:
            typ = "Stone / high flex"
        elif "grout" in low:
            typ = "Grout"
        elif "spacer" in low or "levell" in low:
            typ = "Spacer / levelling"
        elif "cleaner" in low:
            typ = "Tile cleaner"
        else:
            typ = "Standard set adhesive"

    elif new_cat == "Adhesives & Tapes":
        if "tape" in low or "cable tie" in low or "zip tie" in low:
            typ = ("Masking tape" if "masking" in low else
                   "Insulation tape" if "insulation" in low or "insulating" in low else
                   "Thread-seal tape" if any(x in low for x in ("thread", "ptfe", "teflon")) else
                   "Barricade tape" if "barricade" in low else
                   "Cable ties" if "tie" in low else "Adhesive tape")
        elif "anchor" in low:
            typ = "Chemical anchor"
        elif any(x in low for x in ("fevicol", "wood", "marine", "heatx", "masterlok")):
            typ = "Wood adhesive"
        elif any(x in low for x in ("cyano", "super glue", "instant")):
            typ = "Instant / CA"
        elif "araldite" in low or "epoxy" in low:
            typ = "Epoxy"
        elif "pu " in low or "polyurethane" in low:
            typ = "PU / marble"

    elif new_cat == "Paints & Finishes":
        if "putty" in low or "knifing" in low:
            typ = "Wall putty / filler"
        elif "primer" in low:
            typ = "Primer"
        elif "enamel" in low:
            typ = "Synthetic enamel"
        elif "distemper" in low:
            typ = "Distemper"
        elif "thinner" in low:
            typ = "Thinner"
        elif any(x in low for x in ("roller", "brush", "sandpaper")):
            typ = "Painting tool"
        elif any(x in low for x in ("melamyne", "woodtech")) or " pu " in low or "polyurethane" in low:
            typ = "Wood finish / PU"
        elif any(x in low for x in ("exterior", "apex", "ace ")):
            typ = "Exterior emulsion"
        elif any(x in low for x in ("interior", "royale", "tractor", "apcolite")):
            typ = "Interior emulsion"
        for fword, flab in [("glossy","Glossy"),("gloss","Glossy"),("matt","Matt"),("matte","Matt"),("sheen","Sheen"),("satin","Satin")]:
            if re.search(rf"\b{fword}\b", low):
                finish = flab
                break

    elif new_cat == "Plywood & Boards":
        if "bwp" in low or "marine" in low or "boiling water" in low:
            grade = "BWP / Marine"
        elif "hdhmr" in low:
            grade = "HDHMR"
        elif "boilo" in low:
            grade = "Boilo"
        elif "mdf" in low:
            grade = "MDF"
        elif "laminate" in low or "liner" in low:
            grade = "Laminate"
        elif "mr" in low or "calibrated" in low or "moisture resistant" in low:
            grade = "MR"
        typ = grade
        m = re.search(r"(\d+(?:\.\d+)?)\s*mm", low)
        if m:
            size_f = f"{m.group(1)} mm"

    elif new_cat == "Power Tools":
        typ = (
            "Angle grinder / cutter" if "grinder" in low or ("cutter" in low and "plier" not in low) else
            "Demolition hammer" if "demolition" in low else
            "Rotary / hammer drill" if "rotary hammer" in low or "hammer drill" in low else
            "Saw" if "circular saw" in low or " saw" in low else
            "Router / trimmer" if "router" in low or "trimmer" in low else
            "Nailer" if "nailer" in low else
            "Heat gun" if "heat gun" in low else
            "Blower" if "blower" in low else
            "Drill / driver" if "drill" in low or "driver" in low else
            "Accessory" if any(x in low for x in ("battery", "blade", "disc")) else ""
        )
        m = re.search(r"(\d+)\s*mm", low)
        if m:
            size_f = f"{m.group(1)} mm"
        m = re.search(r"(\d+)\s*w\b", low)
        if m:
            extra.append(f"Power: {m.group(1)}W")

    elif new_cat == "CCTV & Networking":
        if "dome" in low:
            typ = "IP dome"
        elif "bullet" in low:
            typ = "IP bullet"
        elif "nvr" in low:
            typ = "NVR"
        elif "dvr" in low:
            typ = "DVR"
        elif "poe" in low or "switch" in low:
            typ = "PoE / network switch"
            m = re.search(r"(\d+)\s*-?\s*port", low)
            if m:
                size_f = f"{m.group(1)}-port"
        elif "router" in low or "access point" in low or "tl-wr" in low:
            typ = "Router / AP"
        elif "monitor" in low:
            typ = "Monitor"
        elif any(x in low for x in ("hard drive", "hdd", "skyhawk", "purple")):
            typ = "Surveillance HDD"
            m = re.search(r"(\d+)\s*tb", low)
            if m:
                size_f = f"{m.group(1)} TB"
        elif "cat6" in low or "rj45" in low:
            typ = "Network cable / connector"
        elif any(x in low for x in ("rg-6", "coaxial", "cctv cable")):
            typ = "CCTV coaxial"

    elif new_cat == "Waterproofing & Sealants":
        typ = ("Integral compound" if "integral" in low else
               "Crack fill" if "crack" in low else
               "Sealant" if any(x in low for x in ("silicone", "sealant", "putty")) else
               "Waterproofing primer" if "primer" in low or "damp sheath" in low else
               "Waterproof coating")

    elif new_cat == "Door & Glass Hardware":
        typ = ("Glass patch" if "patch" in low or "glass" in low else
               "Cylindrical lock" if "cylindrical" in low else
               "Door lock" if any(x in low for x in ("deadbolt", "latchbolt", "lock")) else
               "Closer / floor spring" if "closer" in low or "floor spring" in low else
               "Tower bolt" if "tower bolt" in low else
               "Door stopper" if "stopper" in low else
               "Sliding door kit" if "sliding" in low else "")

    elif new_cat == "Hand Tools & Hardware":
        typ = ("Pliers" if "plier" in low else
               "Spanner" if "spanner" in low else
               "Screwdriver" if "screwdriver" in low else
               "Hammer" if "hammer" in low or "mallet" in low else
               "Trowel / float" if "trowel" in low or "float" in low else
               "Khurpi / scraper" if "khurpi" in low or "scraper" in low else
               "Laser level" if "laser" in low else
               "Spirit level" if "spirit level" in low else
               "Measuring tape" if "measuring tape" in low or "tape" in low else "")
        m = re.search(r"(\d+)\s*mm", low)
        if m:
            size_f = f"{m.group(1)} mm"

    elif new_cat == "Safety & PPE":
        typ = ("Harness" if "harness" in low else
               "Safety jacket" if "jacket" in low else
               "Gumboots" if "gumboot" in low else
               "Safety shoes" if "shoe" in low else
               "Gloves" if "glove" in low else "")

    elif new_cat == "Furniture & Cabinet Hardware":
        if "soft close" in low or "soft-close" in low:
            typ = "Soft close"
        elif "regular close" in low:
            typ = "Regular close"

    if not size_f and size and len(size) <= 40 and not re.search(r"weight$|select$", size, re.I):
        if not (pack and pack.split()[0] in size.lower()):
            if not (pack and re.search(r"\b(kg|l|ltr)\b", size.lower())):
                size_f = size

    if not typ and model and len(model) <= 40 and not model.lower().startswith("high-"):
        typ = model

    return {
        "brand": brand, "type": typ, "size": size_f, "grade": grade,
        "pack": pack, "colour": colour, "finish": finish,
        "extra": "; ".join(extra), "price_band": price_band(row.get("Selling Price (₹)")),
    }


def map_row(row):
    sku = row.get("SKU")
    old_cat = row.get("Category")
    old_sub = row.get("Sub-category")
    name = row.get("Product Name")
    confidence = "High"
    notes = []
    reason = None

    if sku in SKU_OVERRIDE:
        new_cat, new_sub, reason, confidence = SKU_OVERRIDE[sku]
    elif old_sub in SUB_MAP and SUB_MAP[old_sub] is not None:
        new_cat, new_sub, reason = SUB_MAP[old_sub]
    else:
        new_cat, new_sub, reason, confidence = old_cat, "Needs review", "No automatic mapping for this sub-category", "Low"
        notes.append("Unmapped sub-category — needs manual assignment")

    recategorized = "Yes" if new_cat != old_cat else "No"
    if reason and recategorized == "No" and sku not in SKU_OVERRIDE:
        notes.append(reason)
        reason = ""
    elif reason and recategorized == "Yes":
        notes.append(reason)

    if new_sub == "Needs review":
        confidence = "Low"
    elif sku == "PRD-0331" or old_sub == "Calibrated Plywood":
        confidence = "Medium"
        if "confirm" not in " ".join(notes).lower():
            notes.append("Confirm whether calibrated sheet is MR or a separate grade")
    elif old_sub == "Power Adapters":
        confidence = "Medium"
        notes.append("Confirm whether this adapter is electrical or CCTV-related")

    facets = extract_facets(row, new_cat, new_sub)
    structured_missing = not row.get("Model/Grade/Type") and not row.get("Size/Pack size/Dimensions")
    if structured_missing and not facets["type"] and not facets["size"] and not facets["pack"] and not facets["grade"]:
        if confidence == "High":
            confidence = "Medium"
        notes.append("Brand/size/type mostly inferred from the product name; store size/model fields were blank")

    return {
        "product_id": row.get("Product ID"), "sku": sku, "name": name,
        "old_cat": old_cat, "old_sub": old_sub, "new_cat": new_cat, "new_sub": new_sub,
        "recategorized": recategorized, "reason": reason or "",
        "confidence": confidence, "notes": "; ".join(dict.fromkeys(n for n in notes if n)),
        "unmapped": confidence == "Low" or new_sub == "Needs review",
        "price": row.get("Selling Price (₹)"), **facets,
    }

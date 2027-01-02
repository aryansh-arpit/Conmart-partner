
# Spec parser for www.conmart.in "Full product details" blocks.
import re, html, glob, collections

START_LABELS = """Adhesive Type|Application|Base|Battery|Best Before|Bond Strength|Brand|Bundle|Capacity|CCT|Certification|Closing|Colour|Compatibility|Composition|Compressive Strength|Conduit Size|Configuration|Connection|Country of Origin|Coverage|CRI|Density|Diameter|Dilution|Dimension|Dimensions|Durability|Finish|Finish Type|Flow Rate|Formulation Type|Free Gift|Gauge|Grade|Heat of Hydration|Height|Input Power|IP Rating|IS|ISI|Length|Load Capacity|Manufacturer|Material|Mixing Ratio|Model|No-Load Speed|Note|Opening|Operating range|Pack|Pack Size|Packaging Size|Particle Size|Physical State|Please note|Pot Life|Power|Pressure Rating|Primary Use|Product|Product Name|Product Type|Quick Answer|Recoat Time|Resolution|Roll Length|Sensor|Setting Performance|Setting Time|Shelf Life|Size|Speed|Standard|Strength Development|Suitable For|Temperature Rating|Thickness|Thread|Thread size|Tolerance|Torque|Type|Usage|Voltage|Warranty|Wattage|Weight|Width|Length Range""".split("|")

INNER_LABELS = """Model Series|Pack Quantity|Applicable Gas Pump|Mixing Ratio (Base|Also serves as|Heat resistant|Will not rust|Also Known As|Article Code|Item Code|Model Code|Model Number|Model Options|Model Name|Product Code|Product Series|Product Line|Product Group|Product Highlights|Product Range|Series|Collection|Range|Technology|Key Technology|Key Feature|Key Features|Key Properties|Feature|Features|Special Feature|Special Features|Variants|Variants Available|Size Variants|Available Sizes|Sizes Available|Available Colors|Available Colours|Colours Available|Colour Options|Color Options|Available Pack Sizes|Pack Sizes|Available Lengths|Lengths Available|Widths Available|Available Widths|Heights Available|Available Types|Types Available|Available Models|Models Available|Available Configurations|Finish Options|Finishes|Available Finishes|Finishes Available|Colour Temperature|Colour Temperature Options|Colour Temperature Variants|Colour Profile|Function|Use|Use For|Used For|Best For|Best for|Ideal For|Purpose|Includes|Included|What's Included|Package Contents|Kit Contents|Set Contents|Included Components|Included Contents|Components|Package|Installation|Installation Type|Mounting|Mounting Type|Mount Type|Mounting Options|Operation|Design|Construction|Handle|Handles|Handle Design|Blade|Blade Type|Blade Diameter|Head|Jaws|Chuck|Tip|Coating|Insulation|Conductor|Outer Jacket|Dielectric|Shielding|Standard Compliance|Standards|Standards Compliance|Indian Standard|Emission Standard|Safety Feature|Safety Features|Protection|Protection Features|Module Size|Switching Type|Current Rating|Voltage Rating|Electrical Rating|Operating Voltage|Input Voltage|Voltage Range|Power Consumption|Power Cord|Power Supply|Power Source|Rated Power|Rated Power Input|Input Power|Motor Power|Suction Power|Net Weight|Pack Weight|Shoe Weight|Package Weight|Coverage Rate|Drying Time|Drying Characteristic|Open Time|Shelf Life|Best Before|Storage|Packaging|Mobility|Assembly|Maintenance|Best Suited For|Suitability|Nominal Voltage|Battery Capacity|Battery Configuration|Chemistry|Light Output|Efficacy|Rated Life|Rated Lifespan|Beam Angle|Viewing Angle|Night Vision|Image Sensor|Camera Type|Camera Compatibility|Lens|Resolution|Native Resolution|Screen Size|Panel|Ports|PoE Budget|PoE Power Budget|PoE Standard|Extend Mode|Priority Mode|Management|Bandwidth|Data Rate|Category|Speed Settings|Torque Settings|Max Torque|Max. Torque|Maximum Torque|Impact Energy|Wheel Compatibility|Spindle Thread|Drilling Capacity|Cutting Capacity|Collet Capacity|Air Delivery|Sweep Size|Tank Type|Inner Tank|Outer Body|Heating Element|Water Heater|Capacity Options|Door Thickness|Door Height Range|Opening Angle|Closing Mechanism|Load Capacities Available|Extension|Runner|Mechanism|Depth|Cabinet Widths Available|Door Type|Locking Mechanism|Cable Entry|Texture Type|Pattern|Fabric|Closure|Closure Type|Upper Material|Sole Material|Toe Cap|Gauge Options|Strength Options|Overall size|Overall Size|Number of shelves|Bowl Size|Trap Size|Flush Type|Flush System|Spout|Shape|Styling|Body|Cover|Cylinder|Adjustment|Position|Glass Compatibility|Important|Important Notes|Please note|Note|Benefits|Benefit|Properties|Durability|Quantity|Net Quantity|Contents|Supplied As|Works With|Also Suits|Action|Cut Quality|Indication|For|Form|Formula|Consistency|Properties|Adhesive|Water Resistance|Mixing Options|Substrates|Compatible Substrates|VOC Content|Not For|Preparation|Thinning Solvent|Base System|Base Type|Chemical Base|Thinner Type|Series Name|Grade Plywood Series|Wire Series|Electrical Wire Series|Distribution Board Series|Network Type|Trip Curve|Sensitivity|Workload Rating|Interface|Connectivity|Band|Antennas|Setup|Class|Controls|Modes|Filter|Switch|Platform|Motor|Protection Class|Weather Protection|Weatherproof Rating|Weatherproof|Storage Support|Video Compression|Video Output|IR Range|Pan & Tilt|Smart Detection|Surveillance Capacity|Surveillance Features|Driver|Cutout Size|Output Voltage|Enclosure Type|Diode Type|LED Density|LED Technology|Wattage & Cutout|Wattage Variants|Wattage Range|EyeComfort|Why bundled|Promotional Inclusion|Free Gift|Bundle|Regional Names|Also Known As|Description|Material & Finish|Material & Colour|Colour & Finish|Size & Type|Laser Class & Diode|Pan & Tilt|Bowl Material & Finish|Name & Size|Wattage & Cutout|Safety|Lightweight|Environmental|Angle|Sizes|Widths|Colours|Colors|Hold Angle|Coil Length|Cable Length|Roll Length|Track Length|Extension Length|Handle Length|File Length|Body Diameter|Disc Diameter|Pipe Diameter|Connection Diameter|Cylindrical Diameter|Blade Width|Hammer Head Width|Jaw opening|Number of Cores|Number of Segments|Shelf Life|Lifespan|Key Combinations|Bolts|Deadbolts|Door Types|Finish Type|Head Style|Grip|Non-slip grip|Flocklined interior|Absorbency|Surface|Shell|Appearance|Design Feature|Design Options|Colour Modes|Form Factor|Form & Components|Gap Range|Expansion System|Basin Depth|Spout Design|Spout Rotation|Spout Style|Cleaning System|Sealing|Key Advantage|System|Roller Type|Pivot Point|Stroke|Body Segments|Height Adjustment Range|Side Gap Required|Kitchen Layout|Cross Section|Runner System|Available Cabinet Widths|Connector|Connectors|Pin Key Sizes|Knob Options|Reflective Tape|Strip Closure Type|Anchorage|Webbing|Wire Variants|Frequency Rating|Number of Cores|Operation|Mounting Plate|Aesthetic|Package|Tiers|Drawer Heights|Basket Type|Runner Width|Origin|Adjustment|Package Contents|Compatible Sizes|Configurations|Mesh Pattern|Mounting Hole|Thread Component|Surge Protection|Set Contents|Soft Face Heads|Grade|Grades|Manufacturing|Bonding Quality|Compatible Profile|Material Options|Operation|Load Capacity|Baskets|Glass Baskets|Set Code|What's Included|Closing Types Available|Stroke|Model Codes|Width Options|Finishes|Quantity|Sizes|Tested To|Flow Type|Flow Regulator Options|Parts Kit|Ranges Available|Diverter Mechanism|Product Codes|Operating Pressure|Design Collection|Designs Available|Configurations|Flushing Technology|Product Dimension|Two Shapes|Packaging Size|Build Material|Cover Type|Suitable For|Box Size|Ideal For|Grip|Package Weight|Connections|Feature|Technology|Available Colors|Safety|Shelf Life|Durability|Usage|Sensitivity|Workload Rating|Frame|Contents|Sizes|Model Options|Insulation|Jaw opening|Adjustment|Tip hardness|Cutting Edges|Integrated Feature|Blade Action|Teeth|Best For|Stripping|Also|Operating range|Speed|Setup|Mounting|Warranty|Compatibility|Use In|Water Flow|Items Finish|Drain Type|Flap Material|Included|Build|Assembly|Duty Class|Mitre Range|Depth Stops|Air Volume Settings|Temperature Settings|Operating Pressure|SIM Compatibility|Resistance|Mixing Options|Compatible Substrates|Notch Trowel Material|Flexibility|System Required|Reusability|Locking Mechanism|Key lock|Door Type|Floor Spring Compatibility|Track Length|Flushing Mechanism|Seat Cover|Basin Profiles|Rated Lifespan|Operating Temperature|Voltage Range|EyeComfort|Fixed Color Reliability|False Ceiling Optimized|Budget COB Excellence|Professional COB Technology|Adjustable Tilt System|Primary Applications|Design Type|Shoe Weight|Certified Key Feature|Lead-Free|Safety Features|Environmental|Motor Power|No-Load Speed|Chuck Type|Handle Design|Key Properties|Climate Optimized|Uses|Form|Safe For|Removes|Designed For|Strength|Sizes Available|Quantity|Purpose|Function|Earth leakage|Surveillance Capacity|Chemical Base|Thinner Type|Protection Against|Body|Blade Action|Handles|Speed|Also|Power|Mounting|Fit|Pieces|Indicative|Recommended|Shelf|Storage Temperature|Application Area|Recommended For|Suitable|Compliance|Certification|Certifications|Packing|Pack Type|Unit|Sold As|Colour Temperature|CRI|Power Factor|Voltage Cut-off|Protection|Interface|Panel|Inputs|Output|Outputs|Airflow Settings|Control|Switch|Blades|RPM|Star Rating|BEE Star Rating|BEE Rating|Volume|Rated Water Pressure|Water Head|Temperature Range|Key Protection|Special Technology|Crack Bridging|Improves Levelling|Special Resistance|Tool Count|Grip Design|Outer Diameter|Laser Technology|Measuring Range|Measurement Accuracy|Power System|Gearbox|Clutch Settings|Working Range|Levelling Accuracy|Self-Levelling Range|In the Box|Available Thickness|Heating Element|Tank Thickness|Air Volume|Motor Type|Sweep|Blade Material|Number of Blades|Remote|Oscillation|Noise Level|Filter|Cooling|MU-MIMO|PoE|PoE Auto Recovery|WAN|Antennas|Best for|Sensitivity|Detection|Field of View|Storage|Compression|Audio|Alarm|Power over Ethernet|Housing|Mount|Bracket|Cable|Connector Type|Plug|Socket|Switch Type|Plate|Modules|Module|Gang|Indicator|Shutter|Terminal|Terminals|Wire Size|Conductor Size|Core|Cores|Sheath|Outer sheath|Armour|Flame Retardant|Fire Rating|Smoke|Halogen|Temperature|Pressure|Flow|Head|Lift|Suction|Discharge|Inlet|Outlet|Thread Type|Thread Size|Male|Female|Coupling|Joint|Seal|Gasket|Gaskets Supplied|Washer|Cartridge|Valve|Lever|Knob|Lock|Keys|Cylinder Type|Bolt|Strike|Hinge|Hinges|Overlay|Soft Close|Soft-close|Damper|Slide|Slides|Channel|Channels|Bracket|Brackets|Screw|Screws|Anchor|Anchors|Plug Type|Nail|Nails|Rivet|Clip|Clips|Hook|Hooks|Magnet|Spring|Wheel|Wheels|Caster|Rollers|Track|Rail|Rails|Profile|Profiles|Section|Gauge Thickness|Ply|Core Material|Face|Veneer|Laminate|Texture|Shade|Shades|Sheen|Gloss|Matt|Matte|Satin|Primer|Topcoat|Undercoat|Thinner|Dilution Ratio|Mixing Ratio|Pot Life|Recoat|Cure Time|Curing|Coverage Area|Yield|Consumption|Spread|Layers|Coats|Recommended Coats|Surface Preparation|Clean Up|Clean-up|Tools|Application Tools|Brush|Roller|Spray|Trowel|Notch|Tile Size|Joint Width|Grout|Spacer|Adhesive Type|Tile Type|Substrate|Interior|Exterior|Indoor|Outdoor|Wet Areas|Dry Areas|Water|Moisture|UV|Weather|Heat|Fire|Chemical|Acid|Alkali|Abrasion|Impact|Load|Weight Capacity|Max Load|Maximum Load|Minimum|Maximum|Nominal|Actual|Tolerance|Accuracy|Precision|Calibration|Range|Scale|Display|Units|Battery Life|Charging|Charger|Runtime|Laser|Beam|Line|Lines|Cross|Points|Plumb|Level|Square|Angle Range|Mitre|Bevel|Depth of Cut|Cut|Cutting|Drilling|Grinding|Sanding|Polishing|Speed Range|No Load Speed|Variable Speed|Torque Range|Impact Rate|Blows|BPM|Chuck Size|Chuck Capacity|Collet|Shank|Arbor|Bore|Disc|Wheel Size|Pad|Belt|Grit|Blade Length|Teeth Count|TPI|Stroke Length|Air Pressure|Air Consumption|Hose|Tank Capacity|Receiver|Compressor|Pump|Motor Rating|HP|kW|Phase|Frequency|Amps|Current|Voltage|Power Rating|Input Power|Output Power|Rated Output|Efficiency|Energy|Star|Rating|Ratings|Warranty Period|Guarantee|Service|Support|Manual|Datasheet|User Manual|Country|Made In|Origin|Manufacturer|Importer|Brand|Marketed By|Packed By""".split("|")

def norm(s):
    return re.sub(r"\s+", " ", s).strip()

VOCAB = {}
for l in START_LABELS + INNER_LABELS:
    l = norm(l)
    if l:
        VOCAB[l.lower()] = l
MAXW = max(len(k.split()) for k in VOCAB)

def title_label(s):
    s = norm(s)
    return s[:1].upper() + s[1:] if s else s

def canonical(label):
    return VOCAB.get(label.lower(), title_label(label))

LABEL_TOKEN = r"[A-Za-z][A-Za-z0-9.'’/&+-]*|&|\+"

PAREN_LABEL = re.compile(r"(?:(?<=\s)|^)([A-Z][A-Za-z]*(?:\s[A-Z][A-Za-z]*){0,2}\s\([^()]{1,20}\))\s*:(?=\s|$|…)")


def find_labels(seg, stats=None):
    """Return list of (start, end, label) of key occurrences in a segment."""
    found = []
    # start label
    m = re.match(r"\s*([^:]{1,80}?)\s*:(?=\s|$|…)", seg)
    start_end = 0
    if m:
        lab = m.group(1).strip()
        # manufacturer lines may contain junk prefixes; keep as-is if in vocab else trim to vocab suffix
        words = lab.split()
        chosen = None
        for k in range(min(MAXW, len(words)), 0, -1):
            cand = " ".join(words[-k:])
            if cand.lower() in VOCAB:
                chosen = cand
                break
        if chosen is None:
            chosen = lab if len(words) <= 4 else " ".join(words[-2:])
        idx = seg.find(chosen, 0, m.end())
        found.append((max(idx, 0), m.end(), canonical(chosen)))
        start_end = m.end()
    for mm in re.finditer(r"(?<=\s)([^\s:]+(?:\s+[^\s:]+){0,5}?)\s*:(?=\s|$|…)", seg):
        if mm.start() < start_end:
            continue
        phrase = mm.group(1)
        words = phrase.split()
        chosen = None
        for k in range(min(MAXW, len(words)), 0, -1):
            cand = " ".join(words[-k:])
            if cand.lower() in VOCAB and re.match(r"[A-Za-z&+]", cand):
                chosen = cand
                break
        if chosen is None:
            # heuristic: trailing run of Capitalised words (max 3)
            run = []
            for w in reversed(words):
                if re.match(r"[A-Z][A-Za-z.'’/&+-]*$", w) and len(run) < 3:
                    run.insert(0, w)
                else:
                    break
            if run:
                chosen = " ".join(run)
                if stats is not None:
                    stats[chosen] += 1
        if chosen is None:
            continue
        pos = mm.end(1) - len(chosen)
        # ensure chosen begins at a token boundary
        if pos > 0 and not seg[pos-1].isspace():
            continue
        found.append((pos, mm.end(), canonical(chosen)))
    for pm in PAREN_LABEL.finditer(seg):
        found = [f for f in found if not (f[0] < pm.end() and pm.start() < f[1])]
        found.append((pm.start(1), pm.end(), norm(pm.group(1))))
    found.sort()
    out = []
    for f in found:
        if out and f[0] < out[-1][1]:
            continue
        out.append(f)
    return out

PREFIX_OK = re.compile(r"^[A-Z][A-Za-z-]*$")

def parse_specs(text, stats=None):
    segs = [s.strip() for s in text.split("|")]
    segs = [s for s in segs if s]
    specs = []  # dicts label,value
    notes = []
    for seg in segs:
        labels = find_labels(seg, stats)
        # split-key repair: previous value ends with capitalised word that forms a vocab compound with this segment's start label
        if labels and labels[0][0] == 0 and specs:
            prev = specs[-1]
            pw = prev["value"].split()
            if pw and (PREFIX_OK.match(pw[-1]) or (pw[-1] == "&" and len(pw) >= 2 and PREFIX_OK.match(pw[-2]))):
                take = 2 if pw[-1] == "&" else 1
                combo = (" ".join(pw[-take:]) + " " + labels[0][2]).lower()
                if combo in VOCAB or pw[-1] == "&":
                    pw = pw[:-take] + ["\u0002" + combo]
                    marker = pw[-1]
                    prev["value"] = " ".join(pw[:-1]).strip()
                    labels[0] = (labels[0][0], labels[0][1], VOCAB.get(combo, title_label(marker[1:])))
        if not labels:
            if specs:
                specs[-1]["value"] = (specs[-1]["value"] + " | " + seg).strip()
            else:
                notes.append(seg)
            continue
        lead = seg[:labels[0][0]].strip()
        if lead:
            if specs:
                specs[-1]["value"] = (specs[-1]["value"] + " " + lead).strip()
            else:
                notes.append(lead)
        for i, (s, e, lab) in enumerate(labels):
            end = labels[i+1][0] if i + 1 < len(labels) else len(seg)
            val = seg[e:end].strip(" ;")
            specs.append({"label": lab, "value": val})
    return specs, notes

def mask_parens(text):
    return re.sub(r"\([^()]*\)", lambda m: m.group(0).replace(":", "\u0001"), text)


def unmask(text):
    return text.replace("\u0001", ":")


def paragraphs(inner):
    return [mask_parens(norm(html.unescape(re.sub(r"<[^>]+>", " ", p)))) for p in re.findall(r"<p[^>]*>(.*?)</p>", inner, re.S)]

def details_paragraphs(h):
    d = re.search(r"<summary[^>]*>Full product details</summary>(.*?)</details>", h, re.S)
    return paragraphs(d.group(1)) if d else []


def _key(label):
    return re.sub(r"[^a-z0-9]", "", label.lower())


def _drop_empty(specs):
    return [s for s in specs if s["value"].strip(" .;·—-")]


def extract_details(h):
    """Return dict(detailsText, description, manufacturer, specs)."""
    ps = details_paragraphs(h)
    above = re.search(r"</h1>(.*?)<details", h, re.S)
    above_txt = mask_parens(norm(html.unescape(re.sub("<[^>]+>", " ", above.group(1))))) if above else ""
    manufacturer = ""
    if "Manufacturer:" in above_txt:
        tail = above_txt[above_txt.index("Manufacturer:") + len("Manufacturer:"):].strip()
        ms, _mn = parse_specs(tail)
        manufacturer = ms[0]["value"] if ms and ms[0]["label"].lower() == "manufacturer" else (tail if ":" not in tail else "")
        manufacturer = manufacturer.replace("…", "").strip()
    description = ""
    specs = []
    if len(ps) >= 2:
        p0, p1 = ps[0], ps[1]
        s1, n1 = parse_specs(p1)
        s1 = _drop_empty(s1)
        spec0 = bool(re.match(r"[A-Z][^:]{0,40}:", p0))
        if spec0:
            s0, n0 = parse_specs(p0)
            s0 = _drop_empty(s0)
            merged = [dict(s) for s in s0]
            # repair labels in p1 that lost a prefix because of a line-break pipe, using p0's labels
            p0keys = {_key(s["label"]): s["label"] for s in s0}
            for s in s1:
                k = _key(s["label"])
                fixed = None
                for pk, pl in p0keys.items():
                    if pk != k and pk.endswith(k) and len(pk) - len(k) <= 20:
                        fixed = pl
                        break
                label = fixed or s["label"]
                lk = _key(label)
                existing = next((m for m in merged if _key(m["label"]) == lk), None)
                if existing is None:
                    # value match fallback (same value already present under another label)
                    merged.append({"label": label, "value": s["value"]})
                else:
                    if existing["value"].endswith("…") and len(s["value"]) > len(existing["value"]):
                        existing["value"] = s["value"]
            specs = merged
        else:
            description = p0
            specs = [dict(s) for s in s1]
    elif len(ps) == 1:
        p0 = ps[0]
        s0, n0 = parse_specs(p0)
        s0 = _drop_empty(s0)
        if len(s0) >= 2:
            specs = s0
        else:
            description = p0
    # manufacturer
    if not manufacturer:
        for s in specs:
            if s["label"].lower() == "manufacturer":
                manufacturer = s["value"].replace("…", "").strip()
                break
    clean = []
    seen = set()
    description = unmask(description)
    manufacturer = unmask(manufacturer)
    for s in specs:
        s = {"label": unmask(s["label"]), "value": unmask(s["value"])}
        s["value"] = re.sub(r"\s*Product Description\b.*$", "", s["value"]).strip()
        lab = s["label"].strip()
        val = norm(s["value"]).strip(" ;")
        if not val:
            continue
        k = (_key(lab), val.lower())
        if val.strip(" .;") in ("…", "") or val.strip() == "…":
            continue
        if _key(lab) in seen:
            continue
        seen.add(_key(lab))
        clean.append({"label": lab, "value": val})
    if manufacturer and not any(s["label"].lower() == "manufacturer" for s in clean):
        clean.insert(0, {"label": "Manufacturer", "value": manufacturer})
    return {
        "detailsText": unmask("\n".join(ps)),
        "description": description,
        "manufacturer": manufacturer,
        "specs": clean,
    }

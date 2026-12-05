#!/usr/bin/env python3
from __future__ import annotations
import sys
from collections import Counter, defaultdict
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from maps import PARENT_ORDER, SUB_ORDER, HOMERUN_ANALOGUE, SUB_BLURB, SUB_MAP
from extract import map_row
from styles import (
    NAVY, GOLD, WHITE, LIGHT, ROW_ALT, GREEN, AMBER, RED, GREY,
    style_header, style_data_cell, set_widths, write_title_block,
    conf_fill, setup_sheet, left, center, section_font,
)

SRC = "/workspace/Conmart_Product_Catalog.xlsx"
OUT = "/workspace/Conmart_Taxonomy_Filters.xlsx"


def load_rows():
    wb = openpyxl.load_workbook(SRC, data_only=True)
    ws = wb["Products"]
    headers = [c.value for c in ws[1]]
    rows = []
    demos = []
    for raw in ws.iter_rows(min_row=2, values_only=True):
        rec = dict(zip(headers, raw))
        if rec.get("Record type") == "Conmart catalog" and rec.get("Product Name"):
            rows.append(rec)
        elif rec.get("Record type") == "Demo leftover (not construction)" and rec.get("Product Name"):
            demos.append(rec)
    return rows, demos


def write_taxonomy(wb, mapped, counts, rec_in, merge_from):
    ws = wb.active
    ws.title = "Taxonomy"
    cols = [
        "Parent category", "Sub-category", "Sort order", "Product count",
        "Of which recategorized in", "Merged from (old sub-categories)",
        "Description", "HomeRun analogue", "Notes",
    ]
    write_title_block(
        ws,
        "Conmart taxonomy — sub-categories for all 17 store categories",
        "Source: /workspace/Conmart_Product_Catalog.xlsx (667 Conmart SKUs, snapshot 22 Nov 2026, 04:11 PM IST, Asia/Calcutta). "
        "242 old sub-categories merged into these leaf categories. Hyperzod has no parent_id — each row is a flat category to create in Catalog > Category, then group under the parent with a Collection Grid. "
        "Read-only plan; the live store was not changed.",
        len(cols),
    )
    hr = 4
    for i, h in enumerate(cols, 1):
        ws.cell(hr, i, h)
    style_header(ws, hr, 1, len(cols))

    r = 5
    parent_fills = [PatternFill("solid", fgColor=WHITE), PatternFill("solid", fgColor=LIGHT)]
    for pi, parent in enumerate(PARENT_ORDER, 1):
        pf = parent_fills[pi % 2]
        extras = sorted({s for (p, s) in counts if p == parent and s not in SUB_ORDER[parent]})
        for i, sub in enumerate(SUB_ORDER[parent] + extras, 1):
            key = (parent, sub)
            merged_txt = "; ".join(f"{s} ({n})" for s, n in merge_from[key].most_common())
            notes = []
            if counts[key] < 3:
                notes.append("Small group — still useful as a browse tab")
            if rec_in[key]:
                notes.append(f"{rec_in[key]} SKU(s) moved here from another parent")
            vals = [parent, sub, i, counts[key], rec_in[key] or 0, merged_txt,
                    SUB_BLURB.get(sub, ""), HOMERUN_ANALOGUE.get(parent, ""), "; ".join(notes)]
            for c, v in enumerate(vals, 1):
                fill = PatternFill("solid", fgColor=RED) if counts[key] == 0 else pf
                style_data_cell(ws.cell(r, c), fill=fill, align=center if c in (3, 4, 5) else left)
                ws.cell(r, c).value = v
            ws.row_dimensions[r].height = 36
            r += 1

    last = r - 1
    ws.cell(r + 1, 1, "Totals")
    ws.cell(r + 1, 2, f"{sum(1 for k in counts)} sub-categories across {len(PARENT_ORDER)} parents")
    ws.cell(r + 1, 4, sum(counts.values()))
    ws.cell(r + 1, 5, sum(1 for m in mapped if m["recategorized"] == "Yes"))
    for c in range(1, 10):
        ws.cell(r + 1, c).font = Font(name="Calibri", bold=True, color=NAVY, size=11)

    ws.cell(r + 3, 1, "Implementation notes (Hyperzod)")
    ws.cell(r + 3, 1).font = section_font
    ws.merge_cells(start_row=r + 4, start_column=1, end_row=r + 8, end_column=9)
    ws.cell(r + 4, 1, (
        "Hyperzod categories are flat: merchant/menu, catalog/merchant-filters and search/product-category/list return id, name, sort_order, view_type and image — no parent_id. "
        "Create each Sub-category as its own Catalog > Category (512x512 image, Grid view, unique name). "
        "Then Theme, page builder, add a Collection Grid per parent (or one grid with 17 collections), set Top Tab or Sidebar view, and link the sub-categories. "
        "CSV import only has Product.Category (a single category name), plus Product.Labels and Product.Tags — there is no Product.SubCategory column. "
        "If a product can only be in one category, assign it to the sub-category and use Collection Grid for the parent. "
        "If admin allows multiple categories (API field product_category is a list), also keep the parent so the existing 17-category menu still lists everything. "
        "New leaf categories will also appear in the flat store menu unless unpublished — test whether Collection Grid still works if the leaf is unpublished. "
        "Do not change the hostname-scoped Coming Soon custom code on www.conmart.in. Test only on https://conmart.hyperzod.me. "
        "Customize Your Stuff (18th live category, 0 products at research time) is out of scope for this 667-SKU map. "
        "The catalog has no TMT/sariya and no actual floor/wall tiles (only adhesives, grouts, spacers)."
    ))
    ws.cell(r + 4, 1).alignment = Alignment(wrap_text=True, vertical="top")
    ws.row_dimensions[r + 4].height = 96
    set_widths(ws, [32, 42, 12, 16, 22, 55, 55, 50, 40])
    ws.auto_filter.ref = f"A{hr}:{get_column_letter(len(cols))}{last}"
    ws.freeze_panes = "A5"
    ws.print_title_rows = "1:4"
    ws.sheet_properties.tabColor = NAVY
    setup_sheet(ws)
    return last


def facet_defs():
    rows = []
    def add(parent, applies, name, values, source, notes=""):
        rows.append((parent, applies, name, values, source, notes))
    for parent in PARENT_ORDER:
        add(parent, "All sub-categories", "Price",
            "Under ₹500 | ₹500–₹1,000 | ₹1,000–₹2,500 | ₹2,500–₹5,000 | ₹5,000–₹10,000 | Above ₹10,000",
            "Selling Price",
            "Not a native Hyperzod facet. Custom script or new platform only.")
        add(parent, "All sub-categories", "Brand",
            "(values from products — see Product_Mapping)",
            "Brand column / Product.Labels",
            "Native Filter Products can filter by Label. Clean junk labels (Fan, Putty, Electrical, Unloading, White, Metal, Plastic) first.")
    add("Cement & Binders", "All", "Type / Grade", "PPC | OPC 53 | White Cement", "Name, Model/Grade/Type, sub-category", "No OPC 43 or TMT in the current catalog")
    add("Cement & Binders", "All", "Pack size", "50 kg bag | other kg packs", "Size / name", "")
    add("Electrical & Lighting", "Wires & Cables", "Wire type", "FR | FR-LSH | CAT6 LAN | Speaker cable | Multicore", "Name / model", "HomeRun-style type filter")
    add("Electrical & Lighting", "Wires & Cables", "Conductor size", "1.0 / 1.5 / 2.5 / 4.0 / 6.0 sq mm (extracted where present)", "Name / specs", "Many SKUs do not have sq mm in structured fields")
    add("Electrical & Lighting", "Wires & Cables", "Coil length", "90 m | 100 m | 180 m | 305 m", "Size / name", "")
    add("Electrical & Lighting", "Switches & Sockets", "Type", "Switch | Socket | Plate / box | Regulator / dimmer | Bell push | Holder", "Name", "")
    add("Electrical & Lighting", "Switches & Sockets", "Module size / rating", "1 module | 2 module | current rating (A)", "Name / size", "")
    add("Electrical & Lighting", "LED Lights & Panels", "Type", "LED panel | COB spotlight | Batten / tube | LED strip | Downlight | Rope light | LED driver | LED bulb", "Name / sub-category", "")
    add("Electrical & Lighting", "Fans & Ventilation", "Type", "BLDC ceiling fan | Ceiling fan | Exhaust fan | Fan accessory", "Name / model", "")
    add("Electrical & Lighting", "MCB, RCCB & Distribution Boards", "Type", "MCB | RCCB / RCBO | SPN DB | TPN DB", "Name / model", "Very few SKUs today (DBs were filed under Plywood)")
    add("Electrical & Lighting", "Inverters, Batteries & Stabilizers", "Type", "Inverter | Inverter battery | Stabilizer", "Name", "")
    add("Electrical & Lighting", "Conduits, Boxes & Glands", "Type", "Box | Conduit / casing | Bend / collar | Gland / lug", "Name", "")
    add("Plumbing & Sanitary", "Pipes / Fittings", "Material / type", "CPVC | PVC SWR | Brass", "Name / model", "")
    add("Plumbing & Sanitary", "Pipes / Fittings", "Pipe size", "20 mm | 25 mm | 32 mm | 40 mm | 50 mm | 110 mm (where present)", "Size / name", "Structured size is blank on most fittings")
    add("Plumbing & Sanitary", "Taps / Showers / Basins", "Mount", "Wall | Deck / table", "Name", "")
    add("Plumbing & Sanitary", "Kitchen Sinks", "Type", "Single bowl SS | Double bowl | Undermount | With drainboard | Quartz", "Name / sub-category", "")
    add("Plumbing & Sanitary", "Kitchen Sinks", "Bowl size", "18x16 | 24x18 | other", "Name / size", "")
    add("Tiling & Adhesives", "Tile Adhesives", "Type", "Standard set | Vitrified / large format | Stone / high flex | Epoxy", "Old sub-category / name", "Catalog has no actual floor or wall tiles")
    add("Tiling & Adhesives", "All", "Pack size", "10 kg | 20 kg bag | 25 kg | 30 kg bag", "Size", "")
    add("Adhesives & Tapes", "All", "Type", "Wood adhesive | Epoxy | PU / marble | Instant / CA | Chemical anchor | Insulation / masking / adhesive / thread-seal / barricade tape | Cable ties", "Name / sub-category", "")
    add("Paints & Finishes", "All", "Type", "Interior emulsion | Exterior emulsion | Primer | Wall putty / filler | Synthetic enamel | Wood finish / PU | Distemper | Thinner | Painting tool", "Name / sub-category", "")
    add("Paints & Finishes", "Paints and wood finishes", "Finish", "Matt | Glossy | Sheen | Satin", "Name / model", "")
    add("Paints & Finishes", "Paints, primers, putty", "Pack size", "1 L | 4 L | 10 L | 20 L | 20 kg | 30 kg bag | 40 kg bag", "Size / name", "Litre size is missing on many paint SKUs")
    add("Furniture & Cabinet Hardware", "Hinges and channels", "Type", "Soft close | Regular close", "Name / model", "")
    add("General Construction Materials", "Plaster, Gypsum & Mortar", "Type", "Gypsum plaster | Ready-mix plaster | Block mortar | SBR latex", "Name", "No TMT diameter/grade in this catalog — facet not created")
    add("General Construction Materials", "Kitchen Chimneys & Appliances", "Type", "Chimney | Duct | Waste disposer", "Name", "")
    add("Hand Tools & Hardware", "All", "Type", "Pliers | Spanner | Screwdriver | Hammer | Trowel / float | Khurpi / scraper | Measuring tape | Spirit level | Laser level | Kit", "Name", "")
    add("Hand Tools & Hardware", "All", "Size", "mm or inches", "Size / name", "")
    add("Waterproofing & Sealants", "All", "Type", "Waterproof coating | Waterproofing primer | Integral compound | Crack fill | Sealant", "Name / sub-category", "")
    add("Plywood & Boards", "All", "Grade", "BWP / Marine | MR | MDF | HDHMR | Boilo | Laminate", "Name / model / sub-category", "")
    add("Plywood & Boards", "Plywood and boards", "Thickness", "7 mm | 16 mm | 18 mm | 19 mm (where present)", "Size / name", "Most plywood SKUs have no thickness in the size column")
    add("Door & Glass Hardware", "All", "Type", "Door lock | Cylindrical lock | Glass patch | Closer / floor spring | Tower bolt | Door stopper | Sliding door kit", "Name / sub-category", "")
    add("Safety & PPE", "All", "Type", "Safety jacket | Harness | Safety shoes | Gumboots | Gloves", "Name / sub-category", "")
    add("Cleaning & Chemicals", "All", "Type", "Surface cleaner | Bathroom cleaner | Glass cleaner | Air freshener / polish", "Name", "")
    add("Cleaning & Chemicals", "All", "Pack size", "5 L | other", "Size / name", "")
    add("Power Tools", "All", "Type", "Angle grinder / cutter | Drill / driver | Saw | Router / trimmer | Nailer | Rotary / hammer drill | Demolition hammer | Heat gun | Blower | Accessory", "Name / sub-category", "")
    add("Power Tools", "All", "Size", "Disc / chuck / blade mm", "Size / name", "")
    add("Power Tools", "All", "Power", "Watt rating where present", "Name / model", "")
    add("CCTV & Networking", "All", "Type", "IP dome | IP bullet | NVR | DVR | PoE / network switch | Router / AP | Monitor | Surveillance HDD | CCTV coaxial | Network cable / connector", "Name / sub-category", "")
    add("CCTV & Networking", "Switches / storage", "Ports / capacity", "4/5/8/10/16/18/20-port | 1 TB | 2 TB", "Name", "")
    add("Services & Charges", "All", "Type", "Site / unloading charge", "Name", "Single SKU — filters not useful yet")
    return rows


def sku_value_count(mapped, parent, facet_name):
    n = 0
    type_names = {"Type", "Type / Grade", "Wire type", "Material / type"}
    size_names = {"Size", "Conductor size", "Module size / rating", "Pipe size", "Bowl size", "Thickness", "Battery capacity", "Width", "Ports / capacity"}
    extra_names = {"Coil length", "Power", "Mount"}
    for m in mapped:
        if m["new_cat"] != parent:
            continue
        if facet_name == "Brand" and m["brand"]:
            n += 1
        elif facet_name == "Price" and m["price_band"]:
            n += 1
        elif facet_name in type_names and m["type"]:
            n += 1
        elif facet_name == "Grade" and m["grade"]:
            n += 1
        elif facet_name == "Pack size" and m["pack"]:
            n += 1
        elif facet_name == "Finish" and m["finish"]:
            n += 1
        elif facet_name in size_names and (m["size"] or m["extra"]):
            n += 1
        elif facet_name in extra_names and m["extra"]:
            n += 1
        elif facet_name == "Colour" and m["colour"]:
            n += 1
    return n


def write_facets(wb, mapped):
    ws = wb.create_sheet("Facets")
    cols = ["Parent category", "Applies to", "Facet name", "Allowed values", "Source fields",
            "SKUs with a value (in this workbook)", "Hyperzod support", "Notes"]
    write_title_block(
        ws, "Category-specific filter facets",
        "HomeRun-style filters (brand, type, size, grade, pack, price) wanted on each category. "
        "Hyperzod natively only exposes Category + Label in the store Filter Products sheet (merchant-filters API). "
        "Size / type / grade / price are not native facets. Values already extracted onto Product_Mapping where the catalog allowed — many size fields are blank.",
        len(cols),
    )
    hr = 4
    for i, h in enumerate(cols, 1):
        ws.cell(hr, i, h)
    style_header(ws, hr, 1, len(cols))
    native = {
        "Brand": "Native via Labels (after cleanup)",
        "Price": "Not native — custom script or new platform",
    }
    default_support = "Not native. Optional: encode as Labels (clutters Brand filter) or Tags (search only), or a custom script (fragile). Best on the new Conmart platform."
    r = 5
    for parent, applies, name, values, source, notes in facet_defs():
        support = native.get(name, default_support)
        vals = [parent, applies, name, values, source, sku_value_count(mapped, parent, name), support, notes]
        fill = PatternFill("solid", fgColor=GREEN) if name == "Brand" else (
            PatternFill("solid", fgColor=AMBER) if name == "Price" else PatternFill("solid", fgColor=WHITE)
        )
        for c, v in enumerate(vals, 1):
            style_data_cell(ws.cell(r, c), fill=fill, align=center if c == 6 else left)
            ws.cell(r, c).value = v
        ws.row_dimensions[r].height = 32
        r += 1
    set_widths(ws, [32, 42, 26, 70, 36, 18, 50, 50])
    ws.auto_filter.ref = f"A{hr}:{get_column_letter(len(cols))}{r-1}"
    ws.freeze_panes = "A5"
    ws.print_title_rows = "1:4"
    ws.sheet_properties.tabColor = GOLD
    setup_sheet(ws)


def write_mapping(wb, mapped):
    ws = wb.create_sheet("Product_Mapping")
    cols = [
        "Product ID", "SKU", "Product name", "Current category", "Current sub-category",
        "New category", "New sub-category", "Recategorized?", "Recategorize reason",
        "Brand", "Facet: Type", "Facet: Size", "Facet: Grade", "Facet: Pack size",
        "Facet: Colour", "Facet: Finish", "Facet: Other", "Selling price (₹)",
        "Facet: Price band", "Mapping confidence", "Notes",
    ]
    write_title_block(
        ws, "Product to sub-category + facet mapping (667 SKUs)",
        "Every Conmart catalog product is mapped. Recategorized = Yes means the parent category should change (misfiled SKUs). "
        "Use New sub-category as Product.Category when updating Hyperzod. Facet columns are best-effort from name/model/size/specs; blanks were not guessed as facts. "
        "Low-confidence rows are also listed on Unmapped.",
        len(cols),
    )
    hr = 4
    for i, h in enumerate(cols, 1):
        ws.cell(hr, i, h)
    style_header(ws, hr, 1, len(cols))
    sub_rank = {(p, s): i for p, subs in SUB_ORDER.items() for i, s in enumerate(subs)}
    parent_rank = {p: i for i, p in enumerate(PARENT_ORDER)}
    rows = sorted(mapped, key=lambda m: (parent_rank.get(m["new_cat"], 99), sub_rank.get((m["new_cat"], m["new_sub"]), 99), m["sku"] or ""))
    r = 5
    for m in rows:
        vals = [m["product_id"], m["sku"], m["name"], m["old_cat"], m["old_sub"], m["new_cat"], m["new_sub"],
                m["recategorized"], m["reason"], m["brand"], m["type"], m["size"], m["grade"], m["pack"],
                m["colour"], m["finish"], m["extra"], m["price"], m["price_band"], m["confidence"], m["notes"]]
        base = PatternFill("solid", fgColor=ROW_ALT if r % 2 == 0 else WHITE)
        for c, v in enumerate(vals, 1):
            fill = base
            if c == 8 and m["recategorized"] == "Yes":
                fill = PatternFill("solid", fgColor=AMBER)
            if c == 20:
                fill = conf_fill(m["confidence"])
            if c in (6, 7) and m["recategorized"] == "Yes":
                fill = PatternFill("solid", fgColor="E3F2FD")
            style_data_cell(ws.cell(r, c), fill=fill, align=center if c in (8, 18, 19, 20) else left)
            ws.cell(r, c).value = v
            if c == 18 and isinstance(v, (int, float)):
                ws.cell(r, c).number_format = u'₹#,##0'
        ws.row_dimensions[r].height = 30
        r += 1
    set_widths(ws, [28, 12, 55, 32, 36, 32, 38, 16, 42, 16, 28, 16, 16, 14, 14, 12, 28, 16, 18, 18, 50])
    ws.auto_filter.ref = f"A{hr}:{get_column_letter(len(cols))}{r-1}"
    ws.freeze_panes = "A5"
    ws.print_title_rows = "1:4"
    ws.sheet_properties.tabColor = "2E7D32"
    setup_sheet(ws)
    return rows


def write_unmapped(wb, mapped_sorted, demos):
    ws = wb.create_sheet("Unmapped")
    cols = ["Reason group", "Product ID", "SKU", "Product name", "Current category", "Current sub-category",
            "Suggested new category", "Suggested new sub-category", "Mapping confidence",
            "Why it's here", "What we need from Arpit / catalog"]
    write_title_block(
        ws, "Unmapped or needs review",
        "Rows that are low-confidence, still messy, or where a facet/parent should be checked before going live. "
        "A best-effort New category / sub-category is still filled on Product_Mapping. Demo leftover items are listed at the bottom if present in the workbook, but they are not in the 667 Conmart catalog SKUs.",
        len(cols),
    )
    hr = 4
    for i, h in enumerate(cols, 1):
        ws.cell(hr, i, h)
    style_header(ws, hr, 1, len(cols))

    unmapped_rows = []
    for m in mapped_sorted:
        reasons = []
        if m["confidence"] == "Low":
            reasons.append("Low mapping confidence")
        if m["new_sub"] == "Needs review":
            reasons.append("No automatic sub-category")
        if m["old_sub"] in ("Uncategorized", "Uncategorised - Needs Review"):
            reasons.append("Was Uncategorized in the source catalog")
        if "confirm" in (m["notes"] or "").lower():
            reasons.append("Needs confirmation")
        if m["old_sub"] == "Calibrated Plywood":
            reasons.append("Grade of calibrated plywood should be confirmed")
        if not reasons:
            continue
        group = ("Low confidence" if m["confidence"] == "Low" else
                 "Was uncategorized" if m["old_sub"] in ("Uncategorized", "Uncategorised - Needs Review") else
                 "Needs confirmation")
        need = "Confirm category/sub-category is correct"
        if not m["brand"]:
            need += "; add brand"
        if not m["size"] and not m["pack"]:
            need += "; add size or pack"
        unmapped_rows.append((
            group, m["product_id"], m["sku"], m["name"], m["old_cat"], m["old_sub"],
            m["new_cat"], m["new_sub"], m["confidence"],
            "; ".join(dict.fromkeys(reasons + ([m["notes"]] if m["notes"] else []))),
            need,
        ))

    r = 5
    for vals in unmapped_rows:
        for c, v in enumerate(vals, 1):
            if vals[0] == "Low confidence":
                fill = conf_fill(vals[8]) if c == 9 else PatternFill("solid", fgColor="FFF3F0")
            else:
                fill = conf_fill(vals[8]) if c == 9 else PatternFill("solid", fgColor=AMBER)
            style_data_cell(ws.cell(r, c), fill=fill, align=center if c in (3, 9) else left)
            ws.cell(r, c).value = v
        ws.row_dimensions[r].height = 32
        r += 1

    if demos:
        r += 1
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(cols))
        ws.cell(r, 1, f"Demo leftover products in the catalog workbook ({len(demos)}) — not part of the 667 construction SKUs. Live catalog/products total was 667 at research time (these may already be gone from the store). Delete if still present.")
        ws.cell(r, 1).font = section_font
        ws.cell(r, 1).alignment = Alignment(wrap_text=True, vertical="center")
        ws.row_dimensions[r].height = 36
        r += 1
        for rec in demos:
            vals = ["Demo leftover — do not sell", rec.get("Product ID"), rec.get("SKU"), rec.get("Product Name"),
                    rec.get("Category"), rec.get("Sub-category") or "", "— delete —", "— delete —", "n/a",
                    "Not a construction product (Hot Foods / Snacks / Clothes / Drinks / Electronics / Beauty)",
                    "Delete from the Hyperzod catalog if still present"]
            for c, v in enumerate(vals, 1):
                style_data_cell(ws.cell(r, c), fill=PatternFill("solid", fgColor=GREY))
                ws.cell(r, c).value = v
            ws.row_dimensions[r].height = 22
            r += 1

    last = max(r - 1, 5)
    set_widths(ws, [28, 28, 12, 55, 32, 32, 32, 36, 16, 50, 40])
    ws.auto_filter.ref = f"A{hr}:{get_column_letter(len(cols))}{last}"
    ws.freeze_panes = "A5"
    ws.print_title_rows = "1:4"
    ws.sheet_properties.tabColor = "C62828"
    setup_sheet(ws)
    return unmapped_rows


def main():
    src_rows, demos = load_rows()
    missing = sorted({r.get("Sub-category") for r in src_rows if r.get("Sub-category") not in SUB_MAP})
    if missing:
        raise SystemExit(f"Unmapped source sub-categories ({len(missing)}): {missing}")
    mapped = [map_row(r) for r in src_rows]
    if len(mapped) != 667:
        print(f"WARNING: expected 667 catalog rows, got {len(mapped)}")
    needs = [m for m in mapped if m["new_sub"] == "Needs review"]
    if needs:
        print("NEEDS REVIEW still:", [(m["sku"], m["old_sub"], m["name"]) for m in needs])

    merge_from = defaultdict(Counter)
    counts = Counter()
    rec_in = Counter()
    for m in mapped:
        key = (m["new_cat"], m["new_sub"])
        counts[key] += 1
        if m["old_sub"]:
            merge_from[key][m["old_sub"]] += 1
        if m["recategorized"] == "Yes":
            rec_in[key] += 1

    wb = openpyxl.Workbook()
    write_taxonomy(wb, mapped, counts, rec_in, merge_from)
    write_facets(wb, mapped)
    mapped_sorted = write_mapping(wb, mapped)
    unmapped_rows = write_unmapped(wb, mapped_sorted, demos)
    wb.save(OUT)

    print("=== STATS ===")
    print("mapped", len(mapped))
    print("subcategories", len(counts), "empty", sum(1 for k, v in counts.items() if v == 0))
    print("recategorized", sum(1 for m in mapped if m["recategorized"] == "Yes"))
    print("confidence", Counter(m["confidence"] for m in mapped))
    print("unmapped sheet construction rows", len(unmapped_rows), "demos", len(demos))
    print("brand filled", sum(1 for m in mapped if m["brand"]))
    print("type filled", sum(1 for m in mapped if m["type"]))
    print("size filled", sum(1 for m in mapped if m["size"]))
    print("grade filled", sum(1 for m in mapped if m["grade"]))
    print("pack filled", sum(1 for m in mapped if m["pack"]))
    print("=== Counts by new parent ===")
    for p in PARENT_ORDER:
        n = sum(1 for m in mapped if m["new_cat"] == p)
        extras = sorted({m["new_sub"] for m in mapped if m["new_cat"] == p and m["new_sub"] not in SUB_ORDER[p]})
        print(f"  {p}: {n} SKUs, {len(SUB_ORDER[p])+len(extras)} subs")
        for s in SUB_ORDER[p] + extras:
            print(f"      {counts[(p,s)]:3d}  {s}")
    print("OUT", OUT)


if __name__ == "__main__":
    main()

import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("09_CSV_Template", 9)  # try insert near end; order may already be 08,10,11
# If index fails or order is wrong we'll reorder at the end.

headers = [
    "Product.ID", "Product.Name", "Product.Description", "Product.SKU", "Product.Price.Compare",
    "Product.Min.Max.Quantity", "Product.Price.Selling", "Product.Price.Cost", "Product.Tax_Percent",
    "Product.Status", "Product.Inventory", "Product.Labels", "Product.Category", "Product.Tags",
    "Product.Images", "Option1.Name", "Option1.Type", "Option1.Enable_Range", "Option1.Range",
    "Option1.Required", "Option1.View", "Option1.Variants",
    "Option2.Name", "Option2.Type", "Option2.Enable_Range", "Option2.Range", "Option2.Required",
    "Option2.View", "Option2.Variants",
    "Option3.Name", "Option3.Type", "Option3.Enable_Range", "Option3.Range", "Option3.Required",
    "Option3.View", "Option3.Variants",
    "_Notes (not a CSV column)",
]
banner(ws, "Hyperzod CSV column layout (from help.hyperzod.com/csv-product-import). Product.ID blank. Status inactive. Addon prices currently 0 placeholders — NOT ready to import.", len(headers))
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, len(headers))
ws.row_dimensions[2].height = 40

def var_join(items):
    parts = []
    for name, price, minq, maxq, desc in items:
        parts.append(f"{name},{price},{minq},{maxq},{desc},")
    return ";".join(items and parts)

door_size_str = var_join([
    ("2.5 ft x 7 ft (bathroom)", 0, 0, 1, "Bathroom opening. 3-sided frame 16.5 rft. Leaf 17.5 sq ft"),
    ("3 ft x 7 ft (bedroom)", 0, 0, 1, "Standard internal. 3-sided frame 17 rft. Leaf 21 sq ft"),
    ("3.5 ft x 7 ft (main)", 0, 0, 1, "Main door width. 3-sided frame 17.5 rft. Leaf 24.5 sq ft"),
    ("4 ft x 7 ft", 0, 0, 1, "Wide single. 3-sided frame 18 rft. Leaf 28 sq ft"),
    ("5 ft x 7 ft (double leaf)", 0, 0, 1, "Double opening. 3-sided frame 19 rft. Leaf 35 sq ft"),
    ("Custom size (write exact H x W in instructions)", 0, 0, 1, "PLACEHOLDER price 0 — Arpit must set a minimum before go-live"),
])

def csv_row(name, desc, sku, qty, tags, opt1_name, opt1_vars, opt2=None, opt3=None, note=""):
    row = ["", name, desc, sku, "", qty, 0, 0, "", "inactive", "", "Made to order",
           "Customize Your Stuff", tags, "", opt1_name, "Single", "NO", "0,0", "Yes", "LIST", opt1_vars]
    if opt2:
        row += [opt2[0], opt2[1], "NO", "0,0", opt2[2], opt2[3], opt2[4]]
    else:
        row += ["", "", "", "", "", "", ""]
    if opt3:
        row += [opt3[0], opt3[1], "NO", "0,0", opt3[2], opt3[3], opt3[4]]
    else:
        row += ["", "", "", "", "", "", ""]
    row.append(note)
    return row

rows = [
    csv_row("Wooden Chaukhat (Door Frame)",
            "Custom wooden door frame (chaukhat). Choose size, wood, section and finish. For custom openings, choose Custom size and write exact height, width and wall depth in the instructions. Frame prices will be attached to wood-type options after rates are confirmed. Fitting and GST as per store policy.",
            "CUST-WOOD-CHAUKHAT", "1,10", "chaukhat, wooden frame, custom, made to order",
            "Opening size", door_size_str,
            ("Frame type", "Single", "Yes", "LIST", var_join([("3-sided (no sill)", 0, 0, 1, "Two jambs + head"), ("4-sided (with dehleez)", 0, 0, 1, "Adds a bottom member — price delta TBC")])),
            ("Finish", "Single", "Yes", "LIST", var_join([("Unfinished", 0, 0, 1, "Raw"), ("Primer / sealant", 0, 0, 1, "Price TBC"), ("Enamel paint", 0, 0, 1, "Price TBC"), ("PU / melamine polish", 0, 0, 1, "Price TBC")])),
            "NOT IMPORT-READY. Wood-type nested FULL prices missing. Selling/Cost 0 are placeholders. Enable Product Instructions after import. Add Wood type + Section + Extras in admin or in the next CSV once 07_Price_Worksheet is filled."),
    csv_row("Iron / Japani Chaukhat (Steel Door Frame)",
            "Custom steel / Japani door frame. Choose size, gauge and colour. Custom size: write exact dimensions and wall depth in instructions.",
            "CUST-IRON-CHAUKHAT", "1,10", "chaukhat, iron frame, Japani, custom",
            "Opening size", door_size_str,
            ("Frame type (sides)", "Single", "Yes", "LIST", var_join([("3-sided (no sill)", 0, 0, 1, ""), ("4-sided (with sill)", 0, 0, 1, "Delta TBC")])),
            ("Colour / finish", "Single", "Yes", "CARD", var_join([("Primer only", 0, 0, 1, ""), ("White", 0, 0, 1, ""), ("Black", 0, 0, 1, ""), ("Brown", 0, 0, 1, ""), ("Powder coat — other colour", 0, 0, 1, "Write colour in instructions")])),
            "NOT IMPORT-READY. Nested gauge/type prices missing."),
    csv_row("WPC Chaukhat (Door Frame)", "Termite- and water-resistant WPC door frame. Choose size and section. Good for bathrooms.",
            "CUST-WPC-CHAUKHAT", "1,10", "chaukhat, WPC, bathroom, custom", "Opening size", door_size_str, None, None, "NOT IMPORT-READY. Nested section prices missing."),
    csv_row("Flush Door (Engineered Wooden Shutter)", "IS 2202-style flush shutter only. Frame is a separate product. Choose size, grade and finish. Custom size: write exact H x W in instructions.",
            "CUST-FLUSH-DOOR", "1,10", "flush door, shutter, custom, IS 2202", "Opening / shutter size", door_size_str, None, None, "NOT IMPORT-READY. Nested grade/finish prices missing."),
    csv_row("Solid Teak / Hardwood Door", "Solid wood door leaf only. Frame sold separately. Choose timber, size and finish. Custom size in instructions.",
            "CUST-TEAK-DOOR", "1,10", "teak door, sagwan, hardwood, custom", "Opening / leaf size", door_size_str, None, None, "NOT IMPORT-READY."),
    csv_row("Iron / Steel Door", "MS / GI steel door. Choose size and design. Confirm whether price is door only or a door+frame set. Custom size in instructions.",
            "CUST-IRON-DOOR", "1,10", "iron door, steel door, custom", "Opening size", door_size_str, None, None, "NOT IMPORT-READY. Needs Arpit INR/sq ft or per-size prices."),
    csv_row("Toughened Glass Door", "Toughened glass door system. Choose type and size. Write custom dimensions in instructions. Not recommended as the only external security door.",
            "CUST-GLASS-DOOR", "1,10", "glass door, toughened, custom", "Opening size", door_size_str, None, None, "NOT IMPORT-READY."),
    csv_row("Iron Grill (Window / Balcony)", "MS window or balcony grill. Choose size and design. Custom size: write W x H in instructions.",
            "CUST-MS-GRILL", "1,10", "grill, jaali, custom, fabrication", "Opening size",
            var_join([("3 ft x 3 ft window", 0, 0, 1, "9 sq ft"), ("4 ft x 3 ft window", 0, 0, 1, "12 sq ft"), ("4 ft x 4 ft window", 0, 0, 1, "16 sq ft"), ("5 ft x 4 ft window", 0, 0, 1, "20 sq ft"), ("6 ft x 4 ft window", 0, 0, 1, "24 sq ft"), ("6 ft x 3 ft balcony", 0, 0, 1, "18 sq ft"), ("8 ft x 3 ft balcony", 0, 0, 1, "24 sq ft"), ("10 ft x 3 ft balcony", 0, 0, 1, "30 sq ft"), ("Custom size (write W x H in instructions)", 0, 0, 1, "Minimum TBC")]),
            None, None, "NOT IMPORT-READY."),
    csv_row("Iron Gate", "MS gate. Choose size and design (basic / designer / sliding). Custom size in instructions.",
            "CUST-MS-GATE", "1,10", "gate, iron gate, custom, fabrication", "Gate size (W x H)",
            var_join([("3.5 ft x 6 ft (wicket / side)", 0, 0, 1, "21 sq ft"), ("4 ft x 6 ft single", 0, 0, 1, "24 sq ft"), ("5 ft x 6 ft", 0, 0, 1, "30 sq ft"), ("8 ft x 6 ft double", 0, 0, 1, "48 sq ft"), ("10 ft x 6 ft double", 0, 0, 1, "60 sq ft"), ("12 ft x 6 ft", 0, 0, 1, "72 sq ft"), ("14 ft x 7 ft", 0, 0, 1, "98 sq ft"), ("Custom size (write W x H in instructions)", 0, 0, 1, "Minimum TBC")]),
            None, None, "NOT IMPORT-READY."),
    csv_row("Window (Aluminium / uPVC / MS)", "Made-to-size window. Choose size and material/type. Custom size in instructions.",
            "CUST-WINDOW", "1,10", "window, aluminium, uPVC, custom", "Window size",
            var_join([("2.5 ft x 4 ft", 0, 0, 1, "10 sq ft"), ("3 ft x 3 ft", 0, 0, 1, "9 sq ft"), ("3 ft x 4 ft", 0, 0, 1, "12 sq ft"), ("4 ft x 3 ft", 0, 0, 1, "12 sq ft"), ("4 ft x 4 ft", 0, 0, 1, "16 sq ft"), ("5 ft x 4 ft", 0, 0, 1, "20 sq ft"), ("6 ft x 4 ft", 0, 0, 1, "24 sq ft"), ("Custom size (write W x H in instructions)", 0, 0, 1, "Minimum TBC")]),
            None, None, "NOT IMPORT-READY."),
    csv_row("Railing (Balcony / Staircase)", "MS / SS / glass railing. Choose length and type. Custom length in instructions. Default height 3 ft unless stated.",
            "CUST-RAILING", "1,10", "railing, balcony, staircase, custom", "Length (running feet)",
            var_join([("4 running ft", 0, 0, 1, "Default height 3 ft"), ("6 running ft", 0, 0, 1, ""), ("8 running ft", 0, 0, 1, ""), ("10 running ft", 0, 0, 1, ""), ("12 running ft", 0, 0, 1, ""), ("16 running ft", 0, 0, 1, ""), ("20 running ft", 0, 0, 1, ""), ("Custom length (write exact rft in instructions)", 0, 0, 1, "Minimum TBC")]),
            None, None, "NOT IMPORT-READY. Needs Arpit INR/rft."),
    csv_row("Rolling Shutter", "MS/GI rolling shutter. Choose size and operation (manual / gear / motorised). Custom size in instructions.",
            "CUST-SHUTTER", "1,10", "rolling shutter, custom, fabrication", "Shutter size (W x H)",
            var_join([("8 ft x 8 ft", 0, 0, 1, "64 sq ft"), ("8 ft x 10 ft", 0, 0, 1, "80 sq ft"), ("10 ft x 8 ft", 0, 0, 1, "80 sq ft"), ("10 ft x 10 ft", 0, 0, 1, "100 sq ft"), ("12 ft x 8 ft", 0, 0, 1, "96 sq ft"), ("12 ft x 10 ft", 0, 0, 1, "120 sq ft"), ("14 ft x 10 ft", 0, 0, 1, "140 sq ft"), ("Custom size (write W x H in instructions)", 0, 0, 1, "Minimum TBC")]),
            None, None, "NOT IMPORT-READY."),
    csv_row("Other Custom Fabrication / Woodwork",
            "For work not listed as its own product. Choose a work type and describe the job, sizes and photos in instructions. The amount is a booking / minimum until confirmed — do not go live until Arpit sets that minimum.",
            "CUST-FABRICATION", "1,5", "custom, fabrication, booking", "Work type",
            var_join([("Custom MS / iron work (describe in instructions)", 0, 0, 1, "Booking minimum TBC"), ("Custom woodwork (describe in instructions)", 0, 0, 1, "Booking minimum TBC"), ("Window shade / shed / other site fabrication", 0, 0, 1, "Booking minimum TBC"), ("Something else (describe in instructions)", 0, 0, 1, "Booking minimum TBC")]),
            ("Material", "Single", "Yes", "LIST", var_join([("Mild steel", 0, 0, 1, ""), ("Stainless steel", 0, 0, 1, ""), ("Wood", 0, 0, 1, ""), ("Mixed", 0, 0, 1, "")])),
            ("Site visit needed?", "Single", "Yes", "LIST", var_join([("No, sizes are final", 0, 0, 1, ""), ("Yes, please visit / call to measure", 0, 0, 1, "Visit fee TBC")])),
            "NOT IMPORT-READY until booking minima are set. Enable instructions + category checkout field."),
]

for i, row in enumerate(rows, 3):
    for c, v in enumerate(row, 1):
        ws.cell(i, c, v)
        if c in (22, 29, 36, 37):
            ws.cell(i, c).font = font_small
    paint_row(ws, i, len(headers), yellow={7, 8})
    ws.cell(i, 1).fill = fill_grey
    ws.cell(i, 10).fill = fill_orange
    ws.cell(i, 13).fill = fill_blue
    ws.row_dimensions[i].height = 64

nr = 3 + len(rows) + 1
ws.merge_cells(start_row=nr, start_column=1, end_row=nr + 3, end_column=22)
ws.cell(nr, 1, (
    "NESTED CSV EXAMPLE (do not paste until prices are real). After a size variant, add { Wood type,single,yes,\"[0,0]\",yes,list("
    "Teak,XXXX,0,1,Teak frame for this size,;Sal,YYYY,0,1,Sal frame for this size,"
    ") }  where XXXX/YYYY come from 07_Price_Worksheet column L (ARPIT line total). "
    "Rules: keep empty fields as commas; variants separated by semicolons; every { closed with }; child range like \"[0,0]\". "
    "Product.ID must stay blank on first import. If Selling/Cost 0 is rejected, use 1 and keep addons as the real price. "
    "This sheet is a structural template — export to CSV only after Arpit fills rates and we regenerate variants."
))
ws.cell(nr, 1).alignment = wrap
for r_ in range(nr, nr + 4):
    for c in range(1, 23):
        ws.cell(r_, c).fill = fill_orange
        ws.cell(r_, c).border = thin
ws.row_dimensions[nr].height = 28

for i, h in enumerate(headers, 1):
    ws.column_dimensions[get_column_letter(i)].width = 40 if i in (3, 22, 29, 36, 37) else 18
ws.column_dimensions["A"].width = 12
ws.column_dimensions["B"].width = 36
finish_sheet(ws)
ws.sheet_properties.tabColor = "B54708"

# Reorder sheets
desired = [
    "00_ReadMe", "01_Hyperzod_Rules", "02_Products", "03_Addon_Groups", "04_Options",
    "05_Standard_Sizes", "06_Price_Guide", "07_Price_Worksheet", "08_Images_Needed",
    "09_CSV_Template", "10_Arpit_Inputs", "11_Upload_Checklist",
]
for i, name in enumerate(desired):
    wb.move_sheet(name, offset=i - wb.sheetnames.index(name))

wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("csv ok, sheets", wb.sheetnames)

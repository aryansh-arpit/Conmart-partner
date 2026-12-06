import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("07_Price_Worksheet")
banner(ws, "Fill ONLY the green Arpit rate columns. Yellow rates/totals are EXAMPLES from 06_Price_Guide — not for upload. Formulas compute 3-sided frames (2H+W) or area (WxH).", 16)

ws.merge_cells("A2:H2")
ws["A2"] = "A. Arpit rate card (per unit). Example mid-rates are from cited ranges — overwrite is required before any live price is created."
ws["A2"].font = font_h3
for c in range(1, 9):
    ws.cell(2, c).fill = fill_blue
    ws.cell(2, c).border = thin

rate_headers = ["Rate code", "Applies to product", "Material / grade (for this rate)", "Unit",
                "Example mid rate (INR)", "Example source (short)", "ARPIT rate (INR)", "ARPIT notes"]
for c, h in enumerate(rate_headers, 1):
    ws.cell(3, c, h)
    ws.cell(3, c).fill = fill_navy
    ws.cell(3, c).font = font_white
    ws.cell(3, c).alignment = center
    ws.cell(3, c).border = thin
ws.row_dimensions[3].height = 28

rates = [
    ("R-TEAK-CHAUKHAT", "CUST-WOOD-CHAUKHAT", "Teak / sagwan, default section 4x2.5 inch", "INR/rft", 750, "Mid of Studio Matrx 600-900 India-wide June 2026"),
    ("R-SAL-CHAUKHAT", "CUST-WOOD-CHAUKHAT", "Sal, default section 4x2.5 inch", "INR/rft", 500, "Mid of Studio Matrx 350-650"),
    ("R-HW-CHAUKHAT", "CUST-WOOD-CHAUKHAT", "Sheesham / hardwood, default section 4x2.5 inch", "INR/rft", 450, "Mid of Studio Matrx 300-600"),
    ("R-RUBBER-CHAUKHAT", "CUST-WOOD-CHAUKHAT", "Rubberwood, default section 4x2.5 inch", "INR/rft", 350, "Mid of Studio Matrx 250-450"),
    ("R-JAP16", "CUST-IRON-CHAUKHAT", "Japani 16 gauge", "INR/rft", 120, "Mid of Lucknow IndiaMart 16g range 108-132 (7 Dec 2025 index)"),
    ("R-JAP18", "CUST-IRON-CHAUKHAT", "Japani 18 gauge", "INR/rft", 110, "Mid of Lucknow IndiaMart 18g range 99-121"),
    ("R-WPC", "CUST-WPC-CHAUKHAT", "WPC common section (e.g. 100x63)", "INR/rft", 150, "Mid of common Lucknow listings ~120-175"),
    ("R-FLUSH-MR", "CUST-FLUSH-DOOR", "MR plain flush", "INR/sq ft", round(1700 / 21, 0), "Derived from Studio Matrx mid Rs 1,700 / 21 sq ft (3x7). Prefer Arpit's true Rs/sq ft or per-size piece rate."),
    ("R-FLUSH-LAM", "CUST-FLUSH-DOOR", "Both-side laminate flush", "INR/sq ft", round(4250 / 21, 0), "Derived from Studio Matrx mid Rs 4,250 / 21 sq ft (3x7)."),
    ("R-TEAK-LEAF", "CUST-TEAK-DOOR", "Plantation/CP teak leaf, plain", "INR/sq ft", 1150, "Mid of Studio Matrx 800-1500 India-wide"),
    ("R-SAL-LEAF", "CUST-TEAK-DOOR", "Sal / hardwood solid leaf, plain", "INR/sq ft", 800, "Studio Matrx ~Rs 800/sq ft table figure"),
    ("R-GLASS", "CUST-GLASS-DOOR", "Toughened glass door system (mid type)", "INR/sq ft", 800, "Mid of Studio Matrx 450-1200"),
    ("R-UPVC-WIN", "CUST-WINDOW", "uPVC sliding (example)", "INR/sq ft", 550, "Mid of Studio Matrx 400-700 (not the unverified Lucknow editorial)"),
    ("R-ALU-WIN", "CUST-WINDOW", "Aluminium sliding (example)", "INR/sq ft", 550, "Use with caution; Lucknow editorial unverified"),
    ("R-GRILL", "CUST-MS-GRILL", "Simple window grill (example)", "INR/sq ft", 380, "Single Lucknow vendor listing (Indian Steel) — weak as a default"),
    ("R-GATE-BASIC", "CUST-MS-GATE", "Basic iron gate", "INR/sq ft", 300, "Mid of Anaika Lucknow marketing 250-350"),
    ("R-GATE-DES", "CUST-MS-GATE", "Designer / CNC gate", "INR/sq ft", 500, "Mid of Anaika 400-600; CONFLICTS with other listings 600-950"),
    ("R-SHUT-MAN", "CUST-SHUTTER", "Manual rolling shutter", "INR/sq ft", 180, "Single Lucknow vendor listing (Indian Steel)"),
    ("R-RAIL-MS", "CUST-RAILING", "MS railing", "INR/rft", "", "NO example mid — units too inconsistent. Arpit must fill."),
    ("R-IRON-DOOR", "CUST-IRON-DOOR", "Iron/steel door (plain single)", "INR/sq ft", "", "NO reliable Rs/sq ft found. Studio Matrx only gives Rs 8,000-25,000/set. Arpit must fill."),
]
rate_row_start = 4
rate_rows = {}
for i, (code, prod, mat, unit, ex, src) in enumerate(rates):
    r = rate_row_start + i
    rate_rows[code] = r
    ws.cell(r, 1, code).font = font_bold
    ws.cell(r, 2, prod); ws.cell(r, 3, mat); ws.cell(r, 4, unit)
    cell_ex = ws.cell(r, 5, ex if ex != "" else None)
    if isinstance(ex, (int, float)):
        cell_ex.number_format = "#,##0"
    ws.cell(r, 6, src).font = font_small
    ws.cell(r, 7).number_format = "#,##0.00"
    paint_row(ws, r, 8, green={7, 8}, yellow={5})
    ws.row_dimensions[r].height = 28

rate_row_end = rate_row_start + len(rates) - 1
mat_start = rate_row_end + 2
ws.merge_cells(start_row=mat_start, start_column=1, end_row=mat_start, end_column=16)
ws.cell(mat_start, 1, "B. Computed line prices for standard sizes (3-sided frames; door/grill/gate/window/shutter by area; railing by length). Custom size is excluded — use a minimum + instructions.")
ws.cell(mat_start, 1).font = font_h3
for c in range(1, 17):
    ws.cell(mat_start, c).fill = fill_blue
    ws.cell(mat_start, c).border = thin
ws.row_dimensions[mat_start].height = 28

mh = mat_start + 1
matrix_headers = [
    "Product SKU", "Rate code", "Material / grade", "Size code", "Width ft", "Height ft / length",
    "Qty unit", "Qty (formula)", "Example rate used (INR)", "EXAMPLE line total (INR)",
    "Arpit rate used (INR)", "ARPIT line total (INR) — this can become the nested addon price",
    "Price logic", "Notes",
]
for c, h in enumerate(matrix_headers, 1):
    ws.cell(mh, c, h)
    ws.cell(mh, c).fill = fill_header2
    ws.cell(mh, c).font = font_white
    ws.cell(mh, c).alignment = center
    ws.cell(mh, c).border = thin
ws.row_dimensions[mh].height = 36
ws.freeze_panes = f"A{mh+1}"

door_sz = [("D-2.5x7", 2.5, 7), ("D-3x7", 3, 7), ("D-3.5x7", 3.5, 7), ("D-4x7", 4, 7), ("D-5x7", 5, 7)]
win_sz = [("W-2.5x4", 2.5, 4), ("W-3x3", 3, 3), ("W-3x4", 3, 4), ("W-4x3", 4, 3), ("W-4x4", 4, 4), ("W-5x4", 5, 4), ("W-6x4", 6, 4)]
bal_sz = [("B-6x3", 6, 3), ("B-8x3", 8, 3), ("B-10x3", 10, 3)]
gate_sz = [("G-3.5x6", 3.5, 6), ("G-4x6", 4, 6), ("G-5x6", 5, 6), ("G-8x6", 8, 6), ("G-10x6", 10, 6), ("G-12x6", 12, 6), ("G-14x7", 14, 7)]
shut_sz = [("S-8x8", 8, 8), ("S-8x10", 8, 10), ("S-10x8", 10, 8), ("S-10x10", 10, 10), ("S-12x8", 12, 8), ("S-12x10", 12, 10), ("S-14x10", 14, 10)]
rail_sz = [("R-4rft", 4, 3), ("R-6rft", 6, 3), ("R-8rft", 8, 3), ("R-10rft", 10, 3), ("R-12rft", 12, 3), ("R-16rft", 16, 3), ("R-20rft", 20, 3)]

matrix_spec = [
    ("CUST-WOOD-CHAUKHAT", "R-TEAK-CHAUKHAT", "Teak chaukhat 4x2.5, 3-sided", door_sz, "rft3"),
    ("CUST-WOOD-CHAUKHAT", "R-SAL-CHAUKHAT", "Sal chaukhat 4x2.5, 3-sided", door_sz, "rft3"),
    ("CUST-WOOD-CHAUKHAT", "R-HW-CHAUKHAT", "Hardwood chaukhat 4x2.5, 3-sided", door_sz, "rft3"),
    ("CUST-WOOD-CHAUKHAT", "R-RUBBER-CHAUKHAT", "Rubberwood chaukhat 4x2.5, 3-sided", door_sz, "rft3"),
    ("CUST-IRON-CHAUKHAT", "R-JAP16", "Japani 16g, 3-sided", door_sz, "rft3"),
    ("CUST-IRON-CHAUKHAT", "R-JAP18", "Japani 18g, 3-sided", door_sz, "rft3"),
    ("CUST-WPC-CHAUKHAT", "R-WPC", "WPC common section, 3-sided", door_sz, "rft3"),
    ("CUST-FLUSH-DOOR", "R-FLUSH-MR", "MR plain flush shutter", door_sz, "area"),
    ("CUST-FLUSH-DOOR", "R-FLUSH-LAM", "Both-side laminate flush shutter", door_sz, "area"),
    ("CUST-TEAK-DOOR", "R-TEAK-LEAF", "Teak solid leaf, plain", door_sz, "area"),
    ("CUST-TEAK-DOOR", "R-SAL-LEAF", "Sal/hardwood solid leaf, plain", door_sz, "area"),
    ("CUST-GLASS-DOOR", "R-GLASS", "Glass door system (example mid type)", door_sz, "area"),
    ("CUST-WINDOW", "R-UPVC-WIN", "uPVC sliding window", win_sz, "area"),
    ("CUST-WINDOW", "R-ALU-WIN", "Aluminium sliding window", win_sz, "area"),
    ("CUST-MS-GRILL", "R-GRILL", "Simple grill (window sizes)", win_sz, "area"),
    ("CUST-MS-GRILL", "R-GRILL", "Simple grill (balcony sizes)", bal_sz, "area"),
    ("CUST-MS-GATE", "R-GATE-BASIC", "Basic iron gate", gate_sz, "area"),
    ("CUST-MS-GATE", "R-GATE-DES", "Designer iron gate", gate_sz, "area"),
    ("CUST-SHUTTER", "R-SHUT-MAN", "Manual rolling shutter", shut_sz, "area"),
    ("CUST-RAILING", "R-RAIL-MS", "MS railing", rail_sz, "rft"),
    ("CUST-IRON-DOOR", "R-IRON-DOOR", "Iron/steel door plain (needs Arpit rate)", door_sz, "area"),
]

r = mh + 1
for sku, code, label, szs, kind in matrix_spec:
    rr = rate_rows[code]
    for code_s, w, h in szs:
        ws.cell(r, 1, sku); ws.cell(r, 2, code); ws.cell(r, 3, label)
        ws.cell(r, 4, code_s); ws.cell(r, 5, w); ws.cell(r, 6, h)
        if kind == "rft3":
            ws.cell(r, 7, "running ft (3-sided)"); ws.cell(r, 8, f"=2*F{r}+E{r}"); logic = "Qty = 2xH + W; Total = Qty x rate"
        elif kind == "rft":
            ws.cell(r, 7, "running ft"); ws.cell(r, 8, f"=E{r}"); logic = "Qty = length ft; Total = Qty x rate"
        else:
            ws.cell(r, 7, "sq ft"); ws.cell(r, 8, f"=E{r}*F{r}"); logic = "Qty = W x H; Total = Qty x rate"
        ws.cell(r, 8).number_format = "0.00"
        ws.cell(r, 9, f"=E{rr}"); ws.cell(r, 9).number_format = "#,##0.00"
        ws.cell(r, 10, f'=IF(OR(I{r}="",I{r}=0),"",ROUND(H{r}*I{r},0))'); ws.cell(r, 10).number_format = "#,##0"
        ws.cell(r, 11, f"=G{rr}"); ws.cell(r, 11).number_format = "#,##0.00"
        ws.cell(r, 12, f'=IF(OR(K{r}="",K{r}=0),"",ROUND(H{r}*K{r},0))'); ws.cell(r, 12).number_format = "#,##0"
        ws.cell(r, 13, logic)
        ws.cell(r, 14, "Default section / type only. Add section, 4-sided, finish, hardware deltas separately. Leave custom size off this grid.")
        paint_row(ws, r, 14, green={11, 12}, yellow={9, 10}, fill_alt=False)
        ws.row_dimensions[r].height = 22
        r += 1

ws.auto_filter.ref = f"A{mh}:N{r-1}"
note_r = r + 1
ws.merge_cells(start_row=note_r, start_column=1, end_row=note_r, end_column=14)
ws.cell(note_r, 1,
        "If Arpit rate is blank, ARPIT line total stays blank (good). EXAMPLE totals still appear where an example mid-rate exists — do not copy those into Hyperzod. Iron door and MS railing have no example mid-rate on purpose. 4-sided frames: add one extra width of timber (see 05_Standard_Sizes column H vs G) x the same rate.")
ws.cell(note_r, 1).alignment = wrap
ws.row_dimensions[note_r].height = 40
for c in range(1, 15):
    ws.cell(note_r, c).fill = fill_orange
    ws.cell(note_r, c).border = thin

widths(ws, {
    "A": 22, "B": 20, "C": 42, "D": 16, "E": 12, "F": 16, "G": 22, "H": 12,
    "I": 16, "J": 18, "K": 16, "L": 22, "M": 28, "N": 40, "O": 12, "P": 12,
})
finish_sheet(ws, f"1:{mh}")
ws.sheet_properties.tabColor = "0F6C5C"
wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("worksheet ok, last matrix row", r-1)

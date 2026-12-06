import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from styles import *

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("05_Standard_Sizes")
banner(ws, "Standard sizes and quantity maths. Frame length: 3-sided = 2xH + W; 4-sided = 2xH + 2xW. Door/grill/gate/shutter/window area = W x H (sq ft).", 10)
headers = ["Use", "Code", "Width (ft)", "Height (ft)", "Common for", "Area (sq ft)", "Frame rft (3-sided)", "Frame rft (4-sided)", "Used by products", "Arpit notes (keep / drop / add)"]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 10)

sizes = [
    ("Door / frame opening", "D-2.5x7", 2.5, 7, "Bathroom / WC", "CUST-WOOD-CHAUKHAT, CUST-IRON-CHAUKHAT, CUST-WPC-CHAUKHAT, CUST-FLUSH-DOOR, CUST-TEAK-DOOR, CUST-IRON-DOOR, CUST-GLASS-DOOR"),
    ("Door / frame opening", "D-3x7", 3, 7, "Bedroom / internal (most common)", "same door + frame products"),
    ("Door / frame opening", "D-3.5x7", 3.5, 7, "Main door (single)", "same"),
    ("Door / frame opening", "D-4x7", 4, 7, "Wide single / utility", "same"),
    ("Door / frame opening", "D-5x7", 5, 7, "Double leaf main", "same"),
    ("Window / grill", "W-2.5x4", 2.5, 4, "Narrow window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Window / grill", "W-3x3", 3, 3, "Small window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Window / grill", "W-3x4", 3, 4, "Common window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Window / grill", "W-4x3", 4, 3, "Wide short window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Window / grill", "W-4x4", 4, 4, "Square window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Window / grill", "W-5x4", 5, 4, "Living room window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Window / grill", "W-6x4", 6, 4, "Wide window", "CUST-WINDOW, CUST-MS-GRILL"),
    ("Balcony grill", "B-6x3", 6, 3, "Small balcony front", "CUST-MS-GRILL"),
    ("Balcony grill", "B-8x3", 8, 3, "Balcony front", "CUST-MS-GRILL"),
    ("Balcony grill", "B-10x3", 10, 3, "Wide balcony", "CUST-MS-GRILL"),
    ("Gate", "G-3.5x6", 3.5, 6, "Wicket / side gate", "CUST-MS-GATE"),
    ("Gate", "G-4x6", 4, 6, "Single gate", "CUST-MS-GATE"),
    ("Gate", "G-5x6", 5, 6, "Single wide", "CUST-MS-GATE"),
    ("Gate", "G-8x6", 8, 6, "Double gate", "CUST-MS-GATE"),
    ("Gate", "G-10x6", 10, 6, "Double / driveway", "CUST-MS-GATE"),
    ("Gate", "G-12x6", 12, 6, "Wide driveway", "CUST-MS-GATE"),
    ("Gate", "G-14x7", 14, 7, "Large entrance", "CUST-MS-GATE"),
    ("Rolling shutter", "S-8x8", 8, 8, "Small shop / garage", "CUST-SHUTTER"),
    ("Rolling shutter", "S-8x10", 8, 10, "Shop", "CUST-SHUTTER"),
    ("Rolling shutter", "S-10x8", 10, 8, "Shop", "CUST-SHUTTER"),
    ("Rolling shutter", "S-10x10", 10, 10, "Shop / godown", "CUST-SHUTTER"),
    ("Rolling shutter", "S-12x8", 12, 8, "Wide shop", "CUST-SHUTTER"),
    ("Rolling shutter", "S-12x10", 12, 10, "Wide shop / godown", "CUST-SHUTTER"),
    ("Rolling shutter", "S-14x10", 14, 10, "Large opening", "CUST-SHUTTER"),
]
for i, (use, code, w, h, common, used) in enumerate(sizes, 3):
    ws.cell(i, 1, use); ws.cell(i, 2, code); ws.cell(i, 3, w); ws.cell(i, 4, h)
    ws.cell(i, 5, common)
    ws.cell(i, 6, f"=C{i}*D{i}"); ws.cell(i, 6).number_format = "0.00"
    ws.cell(i, 7, f"=2*D{i}+C{i}"); ws.cell(i, 7).number_format = "0.00"
    ws.cell(i, 8, f"=2*D{i}+2*C{i}"); ws.cell(i, 8).number_format = "0.00"
    ws.cell(i, 9, used); ws.cell(i, 10, "")
    paint_row(ws, i, 10, green={10})
    for c in (6, 7, 8):
        ws.cell(i, c).fill = fill_blue
    ws.row_dimensions[i].height = 22

r0 = 3 + len(sizes)
for j, L in enumerate([4, 6, 8, 10, 12, 16, 20]):
    i = r0 + j
    ws.cell(i, 1, "Railing length"); ws.cell(i, 2, f"R-{L}rft")
    ws.cell(i, 3, L); ws.cell(i, 4, 3)
    ws.cell(i, 5, f"{L} running ft, default height 3 ft")
    ws.cell(i, 6, f"=C{i}*D{i}"); ws.cell(i, 6).number_format = "0.00"
    ws.cell(i, 7, f"=C{i}"); ws.cell(i, 7).number_format = "0.00"
    ws.cell(i, 8, "—")
    ws.cell(i, 9, "CUST-RAILING"); ws.cell(i, 10, "")
    paint_row(ws, i, 10, green={10})
    for c in (6, 7):
        ws.cell(i, c).fill = fill_blue
    ws.row_dimensions[i].height = 22

end_sizes = r0 + 6
note_r = end_sizes + 2
ws.merge_cells(start_row=note_r, start_column=1, end_row=note_r, end_column=10)
ws.cell(note_r, 1, "Blue columns are formulas. Green = Arpit notes (e.g. drop 14x7 gate, add 2.75x7, etc.). Custom size is not a row here — it is an option on each product plus free-text instructions. Measure the OPENING, not the finished shutter, for frames.")
ws.cell(note_r, 1).alignment = wrap
ws.row_dimensions[note_r].height = 36
for c in range(1, 11):
    ws.cell(note_r, c).fill = fill_orange
    ws.cell(note_r, c).border = thin

widths(ws, {"A": 24, "B": 14, "C": 14, "D": 14, "E": 32, "F": 14, "G": 18, "H": 18, "I": 42, "J": 28})
finish_sheet(ws)
ws.sheet_properties.tabColor = "1F4E79"
wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("sizes ok")

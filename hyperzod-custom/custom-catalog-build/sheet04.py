import sys
sys.path.insert(0, "/workspace/custom-catalog-build")
from openpyxl import load_workbook
from styles import *
from options_part1 import add_frame_and_wood_doors
from options_part2 import add_rest

opts = []
add_frame_and_wood_doors(opts)
add_rest(opts)

wb = load_workbook("/workspace/custom-catalog-build/partial.xlsx")
ws = wb.create_sheet("04_Options")
banner(ws, "Selectable options (variants). Yellow EXAMPLE prices are NOT for upload. Green = Arpit's selling add-on price (INR, added on top of base). Leave blank if not priced yet.", 16)
headers = [
    "Product SKU", "Group #", "Option group", "Variant name (EN — storefront)", "Variant name (HI)",
    "Description (storefront)", "Price logic", "Example addon price (INR)", "Example note",
    "Arpit addon price (INR)", "Arpit cost price (INR)", "MinQty", "MaxQty",
    "Image needed?", "Image brief", "Sort",
]
for c, h in enumerate(headers, 1):
    ws.cell(2, c, h)
style_header(ws, 2, 16)
ws.row_dimensions[2].height = 36

for i, row in enumerate(opts, 3):
    for c, v in enumerate(row, 1):
        ws.cell(i, c, v)
    paint_row(ws, i, 16, green={10, 11}, yellow={8, 9})
    # example note should stay small font
    ws.cell(i, 9).font = font_small
    ws.row_dimensions[i].height = 36

last = 2 + len(opts)
ws.merge_cells(start_row=last + 1, start_column=1, end_row=last + 1, end_column=16)
ws.cell(last + 1, 1,
        f"Total option rows: {len(opts)}. Nested Wood type / gauge / grade FULL prices are not duplicated as 6 sizes x N materials here — fill those in 07_Price_Worksheet (one rate, formula does the totals). After Arpit fills rates we will generate the nested CSV.")
ws.cell(last + 1, 1).alignment = wrap
ws.cell(last + 1, 1).font = font_bold
ws.row_dimensions[last + 1].height = 36
for c in range(1, 17):
    ws.cell(last + 1, c).fill = fill_blue
    ws.cell(last + 1, c).border = thin

widths(ws, {
    "A": 22, "B": 10, "C": 28, "D": 52, "E": 28, "F": 44, "G": 36, "H": 16,
    "I": 44, "J": 18, "K": 16, "L": 10, "M": 10, "N": 12, "O": 24, "P": 8,
})
finish_sheet(ws)
ws.sheet_properties.tabColor = "0F6C5C"
wb.save("/workspace/custom-catalog-build/partial.xlsx")
print("options ok", len(opts))

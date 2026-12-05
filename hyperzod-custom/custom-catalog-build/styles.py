from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

thin = Border(
    left=Side(style="thin", color="D0D5DD"),
    right=Side(style="thin", color="D0D5DD"),
    top=Side(style="thin", color="D0D5DD"),
    bottom=Side(style="thin", color="D0D5DD"),
)
fill_navy = PatternFill("solid", fgColor="1B365D")
fill_teal = PatternFill("solid", fgColor="0F6C5C")
fill_header2 = PatternFill("solid", fgColor="1F4E79")
fill_yellow = PatternFill("solid", fgColor="FFF3B0")
fill_green = PatternFill("solid", fgColor="C6EFC8")
fill_orange = PatternFill("solid", fgColor="F8D7A0")
fill_grey = PatternFill("solid", fgColor="F2F4F7")
fill_blue = PatternFill("solid", fgColor="D6E6F5")
fill_white = PatternFill("solid", fgColor="FFFFFF")
fill_pink = PatternFill("solid", fgColor="FCE4D6")
font_white = Font(name="Calibri", bold=True, color="FFFFFF", size=11)
font_white_lg = Font(name="Calibri", bold=True, color="FFFFFF", size=16)
font_title = Font(name="Calibri", bold=True, color="1B365D", size=16)
font_h2 = Font(name="Calibri", bold=True, color="1B365D", size=13)
font_h3 = Font(name="Calibri", bold=True, color="0F6C5C", size=11)
font_body = Font(name="Calibri", size=11, color="1D2939")
font_bold = Font(name="Calibri", bold=True, size=11, color="1D2939")
font_small = Font(name="Calibri", size=9, italic=True, color="475467")
font_ex = Font(name="Calibri", size=11, italic=True, color="7A5C00")
wrap = Alignment(wrap_text=True, vertical="top")
wrap_c = Alignment(wrap_text=True, vertical="center")
center = Alignment(wrap_text=True, vertical="center", horizontal="center")

def banner(ws, text, cols, fill=fill_navy, font=font_white_lg, height=28):
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=cols)
    c = ws.cell(1, 1, text)
    c.fill = fill
    c.font = font
    c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = height
    for i in range(1, cols + 1):
        ws.cell(1, i).fill = fill
        ws.cell(1, i).border = thin

def style_header(ws, row, cols, fill=fill_navy):
    for c in range(1, cols + 1):
        cell = ws.cell(row, c)
        cell.fill = fill
        cell.font = font_white
        cell.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
        cell.border = thin
    ws.row_dimensions[row].height = 32
    ws.auto_filter.ref = f"A{row}:{get_column_letter(cols)}{row}"
    ws.freeze_panes = f"A{row+1}"

def widths(ws, mapping):
    for col, w in mapping.items():
        ws.column_dimensions[col].width = w

def finish_sheet(ws, title_rows="1:2"):
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.horizontalCentered = True
    ws.print_title_rows = title_rows
    ws.sheet_view.showGridLines = False
    ws.oddFooter.left.text = "Conmart — Customize Your Stuff options database — not for upload until Arpit rates are filled"
    ws.oddFooter.right.text = "Page &P of &N"
    ws.oddHeader.right.text = "Confidential — Conmart"

def paint_row(ws, r, cols, *, green=(), yellow=(), fill_alt=True):
    for c in range(1, cols + 1):
        cell = ws.cell(r, c)
        cell.border = thin
        cell.alignment = wrap
        if c in green:
            cell.fill = fill_green
            cell.font = font_body
        elif c in yellow:
            cell.fill = fill_yellow
            cell.font = font_ex
        else:
            if not cell.font or cell.font.size is None:
                cell.font = font_body
            cell.fill = fill_white if (not fill_alt or r % 2) else fill_grey
print("styles ok")

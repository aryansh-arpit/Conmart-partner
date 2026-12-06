
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

NAVY, GOLD, WHITE = "1B3A4B", "C4A35A", "FFFFFF"
LIGHT, ROW_ALT = "F4F1EA", "F7F5F0"
GREEN, AMBER, RED, GREY = "E8F5E9", "FFF8E1", "FDECEA", "ECEFF1"

thin = Border(
    left=Side(style="thin", color="D0D5DD"),
    right=Side(style="thin", color="D0D5DD"),
    top=Side(style="thin", color="D0D5DD"),
    bottom=Side(style="thin", color="D0D5DD"),
)
header_font = Font(name="Calibri", bold=True, color=WHITE, size=11)
header_fill = PatternFill("solid", fgColor=NAVY)
title_font = Font(name="Calibri", bold=True, color=NAVY, size=18)
subtitle_font = Font(name="Calibri", color="3D4F5F", size=11)
section_font = Font(name="Calibri", bold=True, color=NAVY, size=13)
left = Alignment(vertical="center", wrap_text=True)
center = Alignment(horizontal="center", vertical="center", wrap_text=True)
wrap = Alignment(wrap_text=True, vertical="center")


def style_header(ws, row, start_col, end_col):
    for col in range(start_col, end_col + 1):
        cell = ws.cell(row, col)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin
    ws.row_dimensions[row].height = 32


def style_data_cell(cell, fill=None, align=None):
    cell.font = Font(name="Calibri", size=10, color="1D2939")
    cell.alignment = align or left
    cell.border = thin
    if fill:
        cell.fill = fill


def set_widths(ws, widths):
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w


def write_title_block(ws, title, subtitle, ncols):
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=ncols)
    ws["A1"] = title
    ws["A1"].font = title_font
    ws["A1"].alignment = Alignment(vertical="center")
    ws["A2"] = subtitle
    ws["A2"].font = subtitle_font
    ws["A2"].alignment = Alignment(wrap_text=True, vertical="center")
    ws.row_dimensions[1].height = 28
    ws.row_dimensions[2].height = 40
    ws.row_dimensions[3].height = 8
    for col in range(1, ncols + 1):
        ws.cell(3, col).fill = PatternFill("solid", fgColor=GOLD)


def conf_fill(c):
    if c == "High":
        return PatternFill("solid", fgColor=GREEN)
    if c == "Medium":
        return PatternFill("solid", fgColor=AMBER)
    return PatternFill("solid", fgColor=RED)


def setup_sheet(ws):
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_setup.horizontalCentered = True
    ws.page_setup.leftMargin = 0.4
    ws.page_setup.rightMargin = 0.4
    ws.page_setup.topMargin = 0.6
    ws.page_setup.bottomMargin = 0.6
    ws.sheet_view.showGridLines = False
    ws.oddFooter.right.text = "Page &P of &N"
    ws.oddFooter.center.text = "Do not upload to the store until approved"
    ws.oddFooter.left.text = "Confidential — Conmart  |  Asia/Calcutta"

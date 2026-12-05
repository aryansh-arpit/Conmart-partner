from datetime import date
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule
from openpyxl.utils import get_column_letter as L

CORAL, DARK, TEAL, BG = "E45B3C", "B8422B", "0F6B68", "F5F6F4"
EXF = PatternFill("solid", fgColor="FFF4D6")
hdr_font = Font(bold=True, color="FFFFFF")
thin = Side(style="thin", color="D5D9D4")
border = Border(left=thin, right=thin, top=thin, bottom=thin)
INR = '"₹"#,##0.00'
DT = "DD-MMM-YYYY"
N = 500  # pre-formatted rows

wb = Workbook()

def setup(ws, title, headers, widths, auto_cols=()):
    ws["A1"] = title
    ws["A1"].font = Font(bold=True, size=14, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor=DARK)
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(headers))
    ws.row_dimensions[1].height = 26
    ws["A1"].alignment = Alignment(vertical="center", indent=1)
    for i, (h, w) in enumerate(zip(headers, widths), 1):
        c = ws.cell(row=2, column=i, value=h)
        c.font = hdr_font
        c.fill = PatternFill("solid", fgColor=TEAL if i in auto_cols else CORAL)
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = border
        ws.column_dimensions[L(i)].width = w
    ws.row_dimensions[2].height = 34
    ws.freeze_panes = "A3"
    ws.auto_filter.ref = f"A2:{L(len(headers))}{N+2}"
    ws.sheet_properties.tabColor = CORAL

def example(ws, r, ncol):
    for c in range(1, ncol + 1):
        ws.cell(row=r, column=c).fill = EXF

# ---------------- How to use ----------------
hw = wb.active
hw.title = "How to use"
hw.sheet_properties.tabColor = TEAL
hw.column_dimensions["A"].width = 110
lines = [
    ("Conmart Kaarigar Partner Tracker", Font(bold=True, size=16, color=CORAL)),
    ("Conmart Kaarigar Partner referral program: customer gets 1.5% off with a partner code; partner earns 1% of net order value (after discount, excluding delivery fee) on DELIVERED orders only.", None),
    ("", None),
    ("1. Partners – one row per approved partner. Code = FIRST NAME + 2 digits, uppercase, unique (e.g. RAJU25). Duplicate codes turn red.", None),
    ("2. Orders – enter Order ID, Date, Code, Customer name, Order value (excl. delivery fee) and Status. Teal columns are formulas: discount, net value, commission, payout week.", None),
    ("   Commission is 1% of Net value only when Status = Delivered; Cancelled/Returned = 0. Set Paid = Y after the UPI payout.", None),
    ("   Order value = cart value before the 1.5% discount, excluding the delivery fee. For partial returns, enter the kept (delivered) value as a separate Delivered row, or reduce the order value.", None),
    ("3. Weekly Payouts – every Monday add one row per partner for the previous week: Week start (Monday) + Code. All totals are calculated with SUMIFS/COUNTIFS from Orders.", None),
    ("   After paying via UPI, fill Payout date and UTR, mark the orders Paid = Y, and send the WhatsApp statement.", None),
    ("", None),
    ("Payout week = the Monday of the week in which the order was placed (weeks run Monday–Sunday). Payout happens on the following Monday.", None),
    ("Yellow rows marked 'EXAMPLE – delete' are samples only. Delete them before real use.", Font(bold=True, color=DARK)),
    ("Header colours: coral = you type; teal = formula (don't overwrite).", None),
    ("Tiers (Silver/Gold etc.) are a LATER idea: targets and rates TBD. Flat 1% applies until announced.", None),
]
for i, (t, f) in enumerate(lines, 1):
    c = hw.cell(row=i, column=1, value=t)
    c.alignment = Alignment(wrap_text=True, vertical="top")
    if f: c.font = f

# ---------------- Partners ----------------
ps = wb.create_sheet("Partners")
ph = ["Partner ID", "Name", "Phone", "Trade", "Area/Pincode", "City", "UPI ID", "Code", "Join Date", "Status", "Notes"]
setup(ps, "Kaarigar Partners – register", ph, [12, 24, 16, 16, 22, 12, 24, 12, 14, 11, 22])
ex_p = [
    ["CP-0001", "Raju Kumar (EXAMPLE)", "[phone]", "Electrician", "Aliganj / [pincode]", "Lucknow", "[UPI ID]", "RAJU25", date(2026, 9, 14), "Active", "EXAMPLE – delete"],
    ["CP-0002", "Sunil Verma (EXAMPLE)", "[phone]", "Plumber", "Gomti Nagar / [pincode]", "Lucknow", "[UPI ID]", "SUNIL47", date(2026, 9, 15), "Active", "EXAMPLE – delete"],
]
for r, row in enumerate(ex_p, 3):
    for c, v in enumerate(row, 1):
        ps.cell(row=r, column=c, value=v)
    example(ps, r, len(ph))
for r in range(3, N + 3):
    ps.cell(row=r, column=9).number_format = DT
    ps.cell(row=r, column=3).number_format = "@"
dv = DataValidation(type="list", formula1='"Electrician,Plumber,Painter,Carpenter,Mason,Tile/Marble fitter,Welder/Fabricator,Contractor,Other"', allow_blank=True)
ps.add_data_validation(dv); dv.add(f"D3:D{N+2}")
dv = DataValidation(type="list", formula1='"Lucknow,Kanpur,Gurgaon,Ayodhya,Gorakhpur"', allow_blank=True)
ps.add_data_validation(dv); dv.add(f"F3:F{N+2}")
dv = DataValidation(type="list", formula1='"Pending,Active,Paused,Blocked"', allow_blank=True)
ps.add_data_validation(dv); dv.add(f"J3:J{N+2}")
dv = DataValidation(type="custom", formula1='AND(EXACT(H3,UPPER(H3)),COUNTIF($H$3:$H$502,H3)=1)', allow_blank=True,
                    showErrorMessage=True, errorTitle="Code", error="Code must be UPPERCASE and unique (e.g. RAJU25).")
ps.add_data_validation(dv); dv.add(f"H3:H{N+2}")
ps.conditional_formatting.add(f"H3:H{N+2}", FormulaRule(formula=[f'AND(H3<>"",COUNTIF($H$3:$H${N+2},H3)>1)'],
                              fill=PatternFill("solid", fgColor="F8C9BE"), font=Font(bold=True, color=DARK)))

# ---------------- Orders ----------------
os_ = wb.create_sheet("Orders")
oh = ["Order ID", "Date", "Code", "Customer name", "Order value (₹, excl. delivery)", "Discount 1.5%", "Net value",
      "Status", "Commission 1%", "Payout week (Mon)", "Paid (Y/N)", "Notes"]
setup(os_, "Kaarigar Partner – orders placed with a partner code", oh, [14, 14, 11, 22, 16, 13, 13, 12, 14, 15, 10, 22], auto_cols=(6, 7, 9, 10))
ex_o = [
    ["EX-1001", date(2026, 9, 21), "RAJU25", "Customer A", 10000, "Delivered", "N"],
    ["EX-1002", date(2026, 9, 23), "RAJU25", "Customer B", 4000, "Cancelled", "N"],
    ["EX-1003", date(2026, 9, 24), "SUNIL47", "Customer C", 6000, "Returned", "N"],
    ["EX-1004", date(2026, 9, 26), "SUNIL47", "Customer D", 2500, "Delivered", "N"],
]
for r in range(3, N + 3):
    os_.cell(row=r, column=6, value=f'=IF(E{r}="","",ROUND(E{r}*1.5%,2))')
    os_.cell(row=r, column=7, value=f'=IF(E{r}="","",E{r}-F{r})')
    os_.cell(row=r, column=9, value=f'=IF(E{r}="","",IF(H{r}="Delivered",ROUND(G{r}*1%,2),0))')
    os_.cell(row=r, column=10, value=f'=IF(B{r}="","",B{r}-WEEKDAY(B{r},3))')
    os_.cell(row=r, column=2).number_format = DT
    os_.cell(row=r, column=10).number_format = DT
    for c in (5, 6, 7, 9):
        os_.cell(row=r, column=c).number_format = INR
    for c in (6, 7, 9, 10):
        os_.cell(row=r, column=c).fill = PatternFill("solid", fgColor=BG)
for r, (oid, d, code, cust, val, st, paid) in enumerate(ex_o, 3):
    for c, v in zip((1, 2, 3, 4, 5, 8, 11, 12), (oid, d, code, cust, val, st, paid, "EXAMPLE – delete")):
        os_.cell(row=r, column=c, value=v)
    example(os_, r, len(oh))
dv = DataValidation(type="list", formula1='"Delivered,Cancelled,Returned"', allow_blank=True)
os_.add_data_validation(dv); dv.add(f"H3:H{N+2}")
dv = DataValidation(type="list", formula1='"Y,N"', allow_blank=True)
os_.add_data_validation(dv); dv.add(f"K3:K{N+2}")
dv = DataValidation(type="custom", formula1=f'COUNTIF(Partners!$H$3:$H${N+2},C3)>0', allow_blank=True,
                    showErrorMessage=True, errorStyle="warning", errorTitle="Code", error="This code is not in the Partners sheet.")
os_.add_data_validation(dv); dv.add(f"C3:C{N+2}")
os_.conditional_formatting.add(f"H3:H{N+2}", FormulaRule(formula=['H3="Delivered"'], font=Font(bold=True, color=TEAL)))
os_.conditional_formatting.add(f"H3:H{N+2}", FormulaRule(formula=['OR(H3="Cancelled",H3="Returned")'], font=Font(bold=True, color=DARK)))

# ---------------- Weekly Payouts ----------------
ws = wb.create_sheet("Weekly Payouts")
wh = ["Week start (Mon)", "Week end (Sun)", "Code", "Partner name", "UPI ID", "Delivered orders", "Cancelled / Returned",
      "Delivered net value", "Commission due", "Already paid (Paid=Y)", "Balance to pay", "Payout date", "UTR / Ref", "Statement sent (Y/N)", "Notes"]
setup(ws, "Kaarigar Partner – weekly payout summary (one row per partner per week)", wh,
      [15, 15, 11, 22, 20, 11, 12, 15, 14, 14, 14, 14, 16, 12, 22], auto_cols=(2, 4, 5, 6, 7, 8, 9, 10, 11))
O = "Orders!"
rng = lambda col: f"{O}${col}$3:${col}${N+2}"
for r in range(3, N + 3):
    k = f'AND(A{r}<>"",C{r}<>"")'
    ws.cell(row=r, column=2, value=f'=IF(A{r}="","",A{r}+6)')
    ws.cell(row=r, column=4, value=f'=IF(C{r}="","",IFERROR(INDEX(Partners!$B$3:$B${N+2},MATCH(C{r},Partners!$H$3:$H${N+2},0)),"Code not found"))')
    ws.cell(row=r, column=5, value=f'=IF(C{r}="","",IFERROR(INDEX(Partners!$G$3:$G${N+2},MATCH(C{r},Partners!$H$3:$H${N+2},0)),""))')
    ws.cell(row=r, column=6, value=f'=IF({k},COUNTIFS({rng("C")},C{r},{rng("J")},A{r},{rng("H")},"Delivered"),"")')
    ws.cell(row=r, column=7, value=f'=IF({k},COUNTIFS({rng("C")},C{r},{rng("J")},A{r},{rng("H")},"Cancelled")+COUNTIFS({rng("C")},C{r},{rng("J")},A{r},{rng("H")},"Returned"),"")')
    ws.cell(row=r, column=8, value=f'=IF({k},SUMIFS({rng("G")},{rng("C")},C{r},{rng("J")},A{r},{rng("H")},"Delivered"),"")')
    ws.cell(row=r, column=9, value=f'=IF({k},SUMIFS({rng("I")},{rng("C")},C{r},{rng("J")},A{r}),"")')
    ws.cell(row=r, column=10, value=f'=IF({k},SUMIFS({rng("I")},{rng("C")},C{r},{rng("J")},A{r},{rng("K")},"Y"),"")')
    ws.cell(row=r, column=11, value=f'=IF({k},I{r}-J{r},"")')
    for c in (1, 2, 12):
        ws.cell(row=r, column=c).number_format = DT
    for c in (8, 9, 10, 11):
        ws.cell(row=r, column=c).number_format = INR
    for c in (2, 4, 5, 6, 7, 8, 9, 10, 11):
        ws.cell(row=r, column=c).fill = PatternFill("solid", fgColor=BG)
for r, code in ((3, "RAJU25"), (4, "SUNIL47")):
    ws.cell(row=r, column=1, value=date(2026, 9, 21))
    ws.cell(row=r, column=3, value=code)
    ws.cell(row=r, column=14, value="N")
    ws.cell(row=r, column=15, value="EXAMPLE – delete")
    example(ws, r, len(wh))
dv = DataValidation(type="custom", formula1="WEEKDAY(A3,2)=1", allow_blank=True, showErrorMessage=True,
                    errorTitle="Week start", error="Week start must be a Monday.")
ws.add_data_validation(dv); dv.add(f"A3:A{N+2}")
dv = DataValidation(type="list", formula1='"Y,N"', allow_blank=True)
ws.add_data_validation(dv); dv.add(f"N3:N{N+2}")

for sh in wb.worksheets[1:]:
    sh.page_setup.orientation = "landscape"
    sh.page_setup.fitToWidth = 1
    sh.sheet_properties.pageSetUpPr.fitToPage = True
    sh.page_setup.fitToHeight = 0

wb.save("/workspace/conmart-partner/partner-tracker.xlsx")
print("saved")

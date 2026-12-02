"""GST purchase math. Money is integer paise. Qty is milli-units (1.000 = 1000).

Tax is computed on the taxable total of each GST rate, then split. That matches
a supplier tax invoice, which taxes the column total rather than rounding every line.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

from app.money import D

GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
STOCK_MAX = 99999

STATE_NAMES = {
    "01": "Jammu & Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "27": "Maharashtra",
    "29": "Karnataka",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "36": "Telangana",
    "37": "Andhra Pradesh",
}

CITY_STATE = {
    "lucknow": "09",
    "kanpur": "09",
    "ayodhya": "09",
    "gorakhpur": "09",
    "gurgaon": "06",
    "gurugram": "06",
}


def gstin_ok(value: str) -> bool:
    return bool(GSTIN_RE.fullmatch((value or "").strip().upper()))


def gstin_state(gstin: str | None) -> str | None:
    text = (gstin or "").strip().upper()
    if len(text) < 2 or not text[:2].isdigit():
        return None
    return text[:2]


def state_name(code: str | None) -> str:
    code = (code or "").strip()
    return STATE_NAMES.get(code, f"State {code}" if code else "")


def city_state(city: str | None, fallback: str = "09") -> str:
    key = " ".join((city or "").split()).strip().lower()
    return CITY_STATE.get(key, fallback or "09")


def parse_qty_milli(value: str | Decimal | int) -> int:
    qty = D(value)
    if qty <= 0:
        raise ValueError("Quantity must be greater than zero.")
    milli = (qty * Decimal("1000")).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(milli)


def parse_paise(value: str | Decimal | int) -> int:
    amount = D(value)
    if amount < 0:
        raise ValueError("Amount cannot be negative.")
    return int((amount * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def parse_bps(percent: str | Decimal | int) -> int:
    rate = D(percent or 0)
    if rate < 0 or rate > 100:
        raise ValueError("Percent must be between 0 and 100.")
    return int((rate * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def format_qty(milli: int) -> str:
    sign = "-" if milli < 0 else ""
    whole, frac = divmod(abs(int(milli)), 1000)
    if frac == 0:
        return f"{sign}{whole}"
    return f"{sign}{whole}.{frac:03d}".rstrip("0").rstrip(".")


def units_for_stock(qty_milli: int) -> int:
    """Hyperzod stock_count is a whole number. Half up."""
    return (abs(int(qty_milli)) + 500) // 1000


def resolve_tax_split(mode: str, supplier_gstin: str | None, warehouse_state: str) -> str:
    picked = (mode or "auto").strip().lower()
    if picked in {"igst", "inter", "interstate"}:
        return "igst"
    if picked in {"cgst", "intra", "intrastate"}:
        return "cgst"
    supplier = gstin_state(supplier_gstin)
    ours = (warehouse_state or "09").strip()
    if supplier and ours and supplier != ours:
        return "igst"
    return "cgst"


@dataclass(frozen=True)
class StockTarget:
    total: int
    shortfall: int
    capped: int


def stock_target(current: int, delta: int) -> StockTarget:
    raw = int(current) + int(delta)
    if raw < 0:
        return StockTarget(0, -raw, 0)
    if raw > STOCK_MAX:
        return StockTarget(STOCK_MAX, 0, raw - STOCK_MAX)
    return StockTarget(raw, 0, 0)


@dataclass
class LineResult:
    taxable_paise: int
    discount_paise: int
    gst_bps: int
    cgst_paise: int
    sgst_paise: int
    igst_paise: int

    @property
    def tax_paise(self) -> int:
        return self.cgst_paise + self.sgst_paise + self.igst_paise

    @property
    def total_paise(self) -> int:
        return self.taxable_paise + self.tax_paise


@dataclass
class BillTotals:
    lines: list[LineResult]
    taxable_paise: int
    cgst_paise: int
    sgst_paise: int
    igst_paise: int
    round_off_paise: int
    grand_paise: int
    tax_split: str

    @property
    def tax_paise(self) -> int:
        return self.cgst_paise + self.sgst_paise + self.igst_paise


def line_taxable_paise(qty_milli: int, rate_paise: int, discount_bps: int) -> tuple[int, int]:
    gross = (qty_milli * rate_paise + 500) // 1000
    discount = (gross * discount_bps + 5000) // 10000
    if discount > gross:
        raise ValueError("Discount is larger than the line amount.")
    return gross - discount, discount


def _split_tax(tax_paise: int, tax_split: str) -> tuple[int, int, int]:
    if tax_split == "igst":
        return 0, 0, tax_paise
    cgst = tax_paise // 2
    return cgst, tax_paise - cgst, 0


def _allocate(total: int, weights: list[int]) -> list[int]:
    if not weights:
        return []
    base = sum(weights)
    if base <= 0 or total == 0:
        return [0 for _ in weights]
    shares: list[int] = []
    used = 0
    for index, weight in enumerate(weights):
        if index == len(weights) - 1:
            shares.append(total - used)
        else:
            share = (total * weight) // base
            shares.append(share)
            used += share
    return shares


def auto_round_off(net_paise: int) -> int:
    rem = net_paise % 100
    if rem == 0:
        return 0
    if rem < 50:
        return -rem
    return 100 - rem


def calc_bill(
    rows: list[tuple[int, int, int, int]],
    tax_split: str,
    round_mode: str = "auto",
    manual_round_paise: int = 0,
) -> BillTotals:
    """rows are (qty_milli, rate_paise, discount_bps, gst_bps)."""
    prepared: list[tuple[int, int, int]] = []
    for qty_milli, rate_paise, discount_bps, gst_bps in rows:
        taxable, discount = line_taxable_paise(qty_milli, rate_paise, discount_bps)
        prepared.append((taxable, discount, gst_bps))

    groups: dict[int, list[int]] = {}
    for index, (taxable, _discount, gst_bps) in enumerate(prepared):
        groups.setdefault(gst_bps, []).append(index)

    line_tax = [0 for _ in prepared]
    total_cgst = total_sgst = total_igst = 0
    for gst_bps, indexes in groups.items():
        taxable_sum = sum(prepared[index][0] for index in indexes)
        tax = (taxable_sum * gst_bps + 5000) // 10000
        cgst, sgst, igst = _split_tax(tax, tax_split)
        total_cgst += cgst
        total_sgst += sgst
        total_igst += igst
        weights = [prepared[index][0] for index in indexes]
        for index, share in zip(indexes, _allocate(tax, weights)):
            line_tax[index] = share

    lines: list[LineResult] = []
    for (taxable, discount, gst_bps), tax in zip(prepared, line_tax):
        cgst, sgst, igst = _split_tax(tax, tax_split)
        # Keep the group's odd paise on the last line of the split inside _split_tax.
        # Re-splitting each share can drift by one paise, so fix the last line below.
        lines.append(LineResult(taxable, discount, gst_bps, cgst, sgst, igst))

    _fix_tax_drift(lines, total_cgst, total_sgst, total_igst)
    taxable_total = sum(line.taxable_paise for line in lines)
    net = taxable_total + total_cgst + total_sgst + total_igst
    if (round_mode or "auto").lower() == "manual":
        round_off = int(manual_round_paise)
    else:
        round_off = auto_round_off(net)
    return BillTotals(
        lines=lines,
        taxable_paise=taxable_total,
        cgst_paise=total_cgst,
        sgst_paise=total_sgst,
        igst_paise=total_igst,
        round_off_paise=round_off,
        grand_paise=net + round_off,
        tax_split=tax_split,
    )


def _fix_tax_drift(lines: list[LineResult], cgst: int, sgst: int, igst: int) -> None:
    if not lines:
        return
    drift_c = cgst - sum(line.cgst_paise for line in lines)
    drift_s = sgst - sum(line.sgst_paise for line in lines)
    drift_i = igst - sum(line.igst_paise for line in lines)
    lines[-1].cgst_paise += drift_c
    lines[-1].sgst_paise += drift_s
    lines[-1].igst_paise += drift_i


_ONES = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two(n: int) -> str:
    if n < 20:
        return _ONES[n]
    ten, one = divmod(n, 10)
    if one:
        return f"{_TENS[ten]} {_ONES[one]}"
    return _TENS[ten]


def _three(n: int) -> str:
    hundred, rest = divmod(n, 100)
    parts = []
    if hundred:
        parts.append(f"{_ONES[hundred]} Hundred")
    if rest:
        parts.append(_two(rest))
    return " ".join(parts)


def amount_in_words(paise: int) -> str:
    rupees, frac = divmod(abs(int(paise)), 100)
    if rupees == 0 and frac == 0:
        return "Zero"
    crore, rest = divmod(rupees, 10000000)
    lakh, rest = divmod(rest, 100000)
    thousand, rest = divmod(rest, 1000)
    parts = []
    if crore:
        parts.append(f"{_three(crore)} Crore")
    if lakh:
        parts.append(f"{_three(lakh)} Lakh")
    if thousand:
        parts.append(f"{_three(thousand)} Thousand")
    if rest:
        parts.append(_three(rest))
    words = " ".join(parts) or "Zero"
    if frac:
        words = f"{words} and {frac:02d}/100"
    if paise < 0:
        return f"Minus {words}"
    return words


def item_key(description: str) -> str:
    text = re.sub(r"batch\s*no\.?\s*[a-z0-9\-]+", " ", description or "", flags=re.I)
    text = re.sub(r"[^a-z0-9]+", " ", text.lower())
    return " ".join(text.split())[:180]


def next_sku(existing: list[str]) -> str:
    highest = 0
    for sku in existing:
        match = re.fullmatch(r"PRD-(\d+)", (sku or "").strip(), flags=re.I)
        if match:
            highest = max(highest, int(match.group(1)))
    return f"PRD-{highest + 1:04d}"

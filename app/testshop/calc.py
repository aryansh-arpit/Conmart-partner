"""Quantity maths for the practice shop.

Sources (estimating practice, not a substitute for a structural drawing):
- Concrete dry volume 1.54, cement 1,440 kg/m3, 50 kg bag, nominal mixes:
  EasyCivil, https://easycivil.com/articles/material-calculation-for-1-cubic-meter-concrete
  IS 456 permits nominal mix only up to M20. M25 here is a common site mix.
- TMT: kg/m = D^2 / 162 (D in mm), 12 m bars. IS 1786 nominal mass.
  https://www.iscodehub.com/engineering-tables/steel-bar-weight-table
  Tabulated IS 1786 masses can differ in the third decimal (±0.2%).
- Tiles: add wastage after deductions. Straight 10%, diagonal/herringbone 15%,
  large-format or patterned 15%. Somany and Material Depot.
- Paint: wall area minus IS 1200 (Part 13) openings, coverage from maker sheets
  as reported by DesiMachines (interior two-coat mid 140 sq ft per litre).
  https://desimachines.com/construction-cost-guide/paint-quantity/
"""

from __future__ import annotations

import math

FT_TO_M = 0.3048
M2_TO_SQFT = 10.76
M3_TO_CFT = 35.31
DRY_VOLUME = 1.54
CEMENT_KG_PER_M3 = 1440
BAG_KG = 50
BAR_LENGTH_M = 12

# Cement : sand : aggregate. The last flag marks mixes above the nominal-mix limit.
MIXES = {
    "M5": (1.0, 5.0, 10.0, False),
    "M7.5": (1.0, 4.0, 8.0, False),
    "M10": (1.0, 3.0, 6.0, False),
    "M15": (1.0, 2.0, 4.0, False),
    "M20": (1.0, 1.5, 3.0, False),
    "M25": (1.0, 1.0, 2.0, True),
}

TILE_WASTAGE = {"straight": 10, "diagonal": 15, "large": 15, "patterned": 15}
PAINT_COVERAGE = {"interior": 140, "exterior": 58, "enamel": 102}
PUTTY_SQFT_PER_KG = 12.5  # white cement putty midpoint of 10–15 sq ft/kg, two coats

OPENING_SKIP_SQFT = 0.5 * M2_TO_SQFT  # 5.4 sq ft: do not deduct
OPENING_ONCE_SQFT = 3 * M2_TO_SQFT  # 32.3 sq ft: deduct once
DOOR_SQFT = 21  # 3 x 7 ft
WINDOW_SQFT = 16


def _ceil(value: float) -> int:
    if value <= 0:
        return 0
    return int(math.ceil(value - 1e-9))


def to_metres(value: float, unit: str) -> float:
    if unit == "ft":
        return value * FT_TO_M
    return value


def to_feet(value: float, unit: str) -> float:
    if unit == "m":
        return value / FT_TO_M
    return value


def concrete(volume_m3: float, grade: str, wastage_pct: float) -> dict:
    mix = MIXES.get(grade)
    if mix is None or volume_m3 <= 0:
        return {"ok": False}
    cement, sand, agg, flagged = mix
    parts = cement + sand + agg
    ordered = volume_m3 * (1 + wastage_pct / 100)
    dry = ordered * DRY_VOLUME
    cement_m3 = dry * cement / parts
    sand_m3 = dry * sand / parts
    agg_m3 = dry * agg / parts
    cement_kg = cement_m3 * CEMENT_KG_PER_M3
    bags_exact = cement_kg / BAG_KG
    return {
        "ok": True,
        "ordered_m3": ordered,
        "dry_m3": dry,
        "bags_exact": bags_exact,
        "bags": _ceil(bags_exact),
        "sand_m3": sand_m3,
        "agg_m3": agg_m3,
        "sand_cft": sand_m3 * M3_TO_CFT,
        "agg_cft": agg_m3 * M3_TO_CFT,
        "water_l": 0.5 * cement_kg,
        "flagged": flagged,
        "grade": grade,
        "wastage_pct": wastage_pct,
    }


def kg_per_m(diameter_mm: float) -> float:
    return (diameter_mm * diameter_mm) / 162


def tmt_lengths(rows: list[tuple[float, float]], wastage_pct: float) -> dict:
    """rows are (diameter mm, total length metres) before wastage."""
    lines = []
    total = 0.0
    factor = 1 + wastage_pct / 100
    for diameter, length in rows:
        if diameter <= 0 or length <= 0:
            continue
        per_m = kg_per_m(diameter)
        kg = per_m * length * factor
        per_bar = per_m * BAR_LENGTH_M
        lines.append(
            {
                "diameter": diameter,
                "length_m": length,
                "kg_per_m": per_m,
                "kg": kg,
                "kg_per_bar": per_bar,
                "bars": _ceil(kg / per_bar),
            }
        )
        total += kg
    if not lines:
        return {"ok": False}
    return {"ok": True, "lines": lines, "kg": total, "tonnes": total / 1000, "wastage_pct": wastage_pct}


def tmt_kg(diameter_mm: float, total_kg: float, wastage_pct: float) -> dict:
    if diameter_mm <= 0 or total_kg <= 0:
        return {"ok": False}
    kg = total_kg * (1 + wastage_pct / 100)
    per_bar = kg_per_m(diameter_mm) * BAR_LENGTH_M
    return {
        "ok": True,
        "lines": [
            {
                "diameter": diameter_mm,
                "length_m": 0,
                "kg_per_m": kg_per_m(diameter_mm),
                "kg": kg,
                "kg_per_bar": per_bar,
                "bars": _ceil(kg / per_bar),
            }
        ],
        "kg": kg,
        "tonnes": kg / 1000,
        "wastage_pct": wastage_pct,
    }


def tiles(net_sqft: float, wastage_pct: float, coverage_sqft: float, tiles_per_box: int = 0) -> dict:
    if net_sqft <= 0 or coverage_sqft <= 0:
        return {"ok": False}
    ordered = net_sqft * (1 + wastage_pct / 100)
    boxes = _ceil(ordered / coverage_sqft)
    return {
        "ok": True,
        "net_sqft": net_sqft,
        "ordered_sqft": ordered,
        "boxes": boxes,
        "tiles": boxes * tiles_per_box if tiles_per_box else 0,
        "wastage_pct": wastage_pct,
        "coverage_sqft": coverage_sqft,
    }


def paint_area_sqft(length_ft: float, width_ft: float, height_ft: float, openings_sqft: list[float], ceiling: bool) -> float:
    wall = 2 * (length_ft + width_ft) * height_ft
    deduct = 0.0
    for opening in openings_sqft:
        if opening <= OPENING_SKIP_SQFT:
            continue
        deduct += opening
    area = wall - deduct
    if ceiling:
        area += length_ft * width_ft
    return max(area, 0)


def paint(area_sqft: float, coverage: float, coats: int, pack_litres: float) -> dict:
    if area_sqft <= 0 or coverage <= 0 or coats <= 0 or pack_litres <= 0:
        return {"ok": False}
    litres = area_sqft / coverage * (coats / 2)
    return {
        "ok": True,
        "area_sqft": area_sqft,
        "litres": litres,
        "tins": _ceil(litres / pack_litres),
        "putty_kg": area_sqft / PUTTY_SQFT_PER_KG,
        "coverage": coverage,
        "coats": coats,
        "pack_litres": pack_litres,
    }


def calculator_for(category: str) -> str | None:
    text = (category or "").lower()
    if "cement" in text:
        return "cement"
    if "paint" in text:
        return "paint"
    if "tile" in text:
        return "tiles"
    if any(word in text for word in ("tmt", "steel", "saria", "rebar")):
        return "tmt"
    return None


def products_for(slug: str, rows: list[dict]) -> list[dict]:
    return [row for row in rows if calculator_for(row.get("category") or "") == slug]

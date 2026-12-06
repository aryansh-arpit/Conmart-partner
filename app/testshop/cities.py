"""Cities the practice shop knows. Lucknow is the only one that can take a test order."""

from __future__ import annotations

CITIES = (
    {
        "slug": "lucknow",
        "name": "Lucknow",
        "enabled": True,
        "min_paise": 49900,
        "delivery_paise": 4900,
        "radius_km": 20,
        "eta_en": "Tomorrow, 10 AM to 6 PM",
        "eta_hi": "कल, सुबह 10 बजे से शाम 6 बजे",
        "pins": tuple(f"226{n:03d}" for n in range(1, 31)),
    },
    {
        "slug": "kanpur",
        "name": "Kanpur",
        "enabled": False,
        "min_paise": 49900,
        "delivery_paise": 4900,
        "radius_km": 15,
        "eta_en": "In two days, 10 AM to 6 PM",
        "eta_hi": "दो दिन में, सुबह 10 बजे से शाम 6 बजे",
        "pins": tuple(f"208{n:03d}" for n in range(1, 13)),
    },
    {
        "slug": "gurgaon",
        "name": "Gurgaon",
        "enabled": False,
        "min_paise": 49900,
        "delivery_paise": 4900,
        "radius_km": 15,
        "eta_en": "In two days, 10 AM to 6 PM",
        "eta_hi": "दो दिन में, सुबह 10 बजे से शाम 6 बजे",
        "pins": ("122001", "122002", "122003", "122004", "122015", "122018"),
    },
    {
        "slug": "ayodhya",
        "name": "Ayodhya",
        "enabled": False,
        "min_paise": 49900,
        "delivery_paise": 4900,
        "radius_km": 10,
        "eta_en": "In two days, 10 AM to 6 PM",
        "eta_hi": "दो दिन में, सुबह 10 बजे से शाम 6 बजे",
        "pins": ("224001", "224123", "224133"),
    },
    {
        "slug": "gorakhpur",
        "name": "Gorakhpur",
        "enabled": False,
        "min_paise": 49900,
        "delivery_paise": 4900,
        "radius_km": 12,
        "eta_en": "In two days, 10 AM to 6 PM",
        "eta_hi": "दो दिन में, सुबह 10 बजे से शाम 6 बजे",
        "pins": tuple(f"273{n:03d}" for n in range(1, 11)),
    },
)

_BY_PIN = {pin: city for city in CITIES for pin in city["pins"]}


def normalize_pin(raw: str) -> str:
    return "".join(ch for ch in (raw or "") if ch.isdigit())[:6]


def judge_pin(raw: str) -> dict:
    code = normalize_pin(raw)
    if len(code) != 6 or code[0] == "0":
        return {"status": "invalid", "code": code}
    city = _BY_PIN.get(code)
    if city is None:
        return {"status": "unknown", "code": code}
    if not city["enabled"]:
        return {"status": "soon", "code": code, "city": city}
    return {"status": "ok", "code": code, "city": city}

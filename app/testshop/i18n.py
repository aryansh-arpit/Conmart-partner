"""English and Hindi labels for the practice shop. Hindi is a draft."""

from __future__ import annotations

STRINGS = {
    "calculators": {"en": "Calculators", "hi": "कैलकुलेटर"},
    "quote": {"en": "Get a quote", "hi": "भाव पूछें"},
    "cart": {"en": "Cart", "hi": "कार्ट"},
    "check": {"en": "Check", "hi": "जांचें"},
    "lang_en": {"en": "EN", "hi": "EN"},
    "lang_hi": {"en": "हिं", "hi": "हिं"},
    "gst": {"en": "GST invoice", "hi": "जीएसटी बिल"},
    "genuine": {"en": "Genuine brands", "hi": "असली ब्रांड"},
    "returns": {"en": "Easy returns", "hi": "आसान वापसी"},
    "add": {"en": "Add to cart", "hi": "कार्ट में डालें"},
    "request": {"en": "Request quote", "hi": "भाव मांगें"},
    "how": {"en": "How we calculated", "hi": "हिसाब कैसे लगाया"},
    "disclaimer": {
        "en": "Approximate estimate. Your engineer's structural drawing governs.",
        "hi": "यह अंदाज़ा है। असली मात्रा इंजीनियर की ड्राइंग से तय होगी।",
    },
    "need": {"en": "Calculate how much you need", "hi": "कितना माल चाहिए, निकालें"},
    "not_sure": {"en": "Not sure about quantity? Calculate", "hi": "मात्रा पक्की नहीं? कैलकुलेटर खोलें"},
    "bulk": {"en": "Bulk order? Get a quote", "hi": "थोक ऑर्डर? भाव पूछें"},
    "send_list": {"en": "Send my list on WhatsApp", "hi": "लिस्ट व्हाट्सऐप पर भेजें"},
    "free_yes": {"en": "This cart has free delivery.", "hi": "इस कार्ट पर डिलीवरी मुफ्त है।"},
    "pick_brand": {"en": "Pick a brand", "hi": "ब्रांड चुनें"},
    "no_match": {
        "en": "This is not in the catalog yet. Ask for a quote and we will price it.",
        "hi": "यह अभी कैटलॉग में नहीं है। भाव मांगें, हम रेट बताएंगे।",
    },
    "saved": {
        "en": "Saved as a TEST lead. Nothing was sent by SMS, WhatsApp, or email.",
        "hi": "TEST लीड बन गई। न एसएमएस गया, न व्हाट्सऐप, न ईमेल।",
    },
    "banner": {
        "en": "Practice shop. Orders stay on this desk as TEST. They are not sent to www.conmart.in. Payment is Cash on delivery (test).",
        "hi": "प्रैक्टिस दुकान। ऑर्डर इस डेस्क पर TEST रहते हैं। www.conmart.in पर नहीं जाते। भुगतान कैश ऑन डिलीवरी (टेस्ट) है।",
    },
    "m25": {
        "en": "M25 is a common site mix. IS 456 nominal mixes stop at M20. Ask the engineer for a design mix.",
        "hi": "M25 साइट पर चलने वाला मिक्स है। IS 456 का नॉमिनल मिक्स M20 तक है। डिजाइन मिक्स इंजीनियर से लें।",
    },
    "lap": {
        "en": "Add lap lengths and stirrup hooks before you enter the lengths.",
        "hi": "लंबाई लिखने से पहले लैप और स्टिरप का हुक जोड़ लें।",
    },
    "shade": {
        "en": "Order one batch, and keep one or two spare boxes. Shade can change between batches.",
        "hi": "एक ही बैच से मंगवाएं, और एक-दो बॉक्स अतिरिक्त रखें। शेड बदल सकता है।",
    },
    "water": {
        "en": "Water is about half the cement weight in litres. Use less if the sand is damp.",
        "hi": "पानी लगभग सीमेंट के वजन का आधा लीटर है। गीली रेत हो तो कम लें।",
    },
}


def text(lang: str, key: str) -> str:
    row = STRINGS[key]
    if lang == "hi":
        return row["hi"]
    return row["en"]


def delivery_claim(city: dict, lang: str) -> str:
    radius = city["radius_km"]
    name = city["name"]
    if lang == "hi":
        return f"{name} में {radius} किमी के अंदर डिलीवरी"
    return f"Delivery within {radius} km in {name}"


def eta_line(city: dict, lang: str) -> str:
    if lang == "hi":
        return city["eta_hi"]
    return city["eta_en"]

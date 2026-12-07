"""Instructions for the step writer and the line-art model.

Product name and the source text are the only facts sent. No city, price, or stock.
"""

from __future__ import annotations

import json

SYSTEM_PROMPT = """You write a short "how to apply / how to use" for one construction product.
Return a single JSON object and nothing else.

Rules:
- Use only facts in the source. Do not invent quantities, mixing ratios, drying times, temperatures, coverage, or safety claims.
- If the source is thin, write fewer, shorter steps from what it does say. Do not fill gaps from general knowledge.
- If two sources disagree on a number, leave the number out and say "as per bag" in English and "बैग पर लिखी मात्रा" in Hindi.
- Write 4 to 6 steps. Each step is one action.
- English caption: plain words, about 100 characters, never more than 140.
- Hindi caption: simple everyday Hindi in Devanagari, about the same length. Words such as कन्नी, सैंडपेपर, and प्राइमर are fine.
- art_prompt: one visual scene with hands and tools. Do not ask for text, letters, numbers, labels, signs, or logos.
- short_title: a short English product title for a poster.
- footer_source: one short credit line. For a web source, "Source: " plus the manufacturer site name. For an explanation, use exactly "Method: shared by Conmart team - check the bag for details".
- confidence: "high", "medium", or "low".
- needs_review: true when any number was omitted, the source was thin, or confidence is not high.

JSON shape:
{"short_title":"","footer_source":"","confidence":"low","needs_review":true,"steps":[{"n":1,"en":"","hi":"","art_prompt":""}]}
"""

IMAGE_RULE = (
    "Black and white line art, simple technical illustration on a plain white background, "
    "clean ink outlines, no shading, no colour, no watermark. "
    "Do not draw any text, letters, numbers, words, labels, captions, signs, or logos. "
    "One scene only: "
)

EXPLANATION_FOOTER = "Method: shared by Conmart team - check the bag for details"


def search_query(name: str) -> str:
    cleaned = " ".join((name or "").split())
    return f"{cleaned} official how to apply technical data sheet"


def image_prompt(scene: str) -> str:
    return IMAGE_RULE + " ".join((scene or "").split())


def writer_message(brief: dict) -> str:
    payload = {
        "product_name": brief.get("name") or "",
        "sku": brief.get("sku") or "",
        "source_type": brief.get("source_type") or "",
        "sources": brief.get("sources") or [],
        "explanation": brief.get("explanation") or "",
    }
    return "Write the how-to steps from this source only.\n" + json.dumps(payload, ensure_ascii=False)

"""1080x1080 black-and-white how-to poster.

All text is drawn here with Pillow and Raqm so Latin and Devanagari stay correct.
The line-art panels are pictures only. They must not contain text.
"""

from __future__ import annotations

import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

from app.howto.errors import HowToError

W = H = 1080
FONT_DIR = Path(__file__).resolve().parent / "fonts"
BLACK, WHITE = (0, 0, 0), (255, 255, 255)
LATIN = {
    "Regular": "NotoSans-Regular.ttf",
    "Medium": "NotoSans-Medium.ttf",
    "Bold": "NotoSans-Bold.ttf",
    "ExtraBold": "NotoSans-ExtraBold.ttf",
}
DEVA = {
    "Regular": "NotoSansDevanagari-Regular.ttf",
    "Medium": "NotoSansDevanagari-Medium.ttf",
    "Bold": "NotoSansDevanagari-Bold.ttf",
    "ExtraBold": "NotoSansDevanagari-Bold.ttf",
}


def _font_file(table: dict[str, str], weight: str) -> Path:
    for name in (weight, "Bold", "Medium", "Regular"):
        path = FONT_DIR / table.get(name, "")
        if path.is_file():
            return path
    raise HowToError("The how-to fonts are missing from the server.")


def font(table: dict[str, str], size: int, weight: str = "Regular") -> ImageFont.FreeTypeFont:
    path = _font_file(table, weight)
    try:
        return ImageFont.truetype(str(path), size, layout_engine=ImageFont.Layout.RAQM)
    except OSError as exc:
        raise HowToError("Hindi text needs libraqm installed on the server.") from exc


def _deva(char: str) -> bool:
    code = ord(char)
    return 0x0900 <= code <= 0x097F or 0x1CD0 <= code <= 0x1CFF or 0xA8E0 <= code <= 0xA8FF


def text_runs(text: str) -> list[tuple[str, bool]]:
    """Split a caption so Devanagari is shaped on its own and digits stay in Noto Sans.

    The Devanagari files cover that script only. A digit or Latin letter in a Hindi
    line is drawn with Noto Sans, or it shows up as an empty box.
    """
    if not text:
        return []
    runs: list[tuple[str, bool]] = []
    deva = _deva(text[0])
    chunk = text[0]
    for char in text[1:]:
        flag = _deva(char)
        if flag == deva:
            chunk += char
        else:
            runs.append((chunk, deva))
            chunk = char
            deva = flag
    runs.append((chunk, deva))
    return runs


def _span(draw: ImageDraw.ImageDraw, text: str, latin, deva) -> float:
    width = 0.0
    for chunk, is_deva in text_runs(text):
        width += draw.textlength(chunk, font=deva if is_deva else latin)
    return width


def draw_mixed(draw: ImageDraw.ImageDraw, x: float, y: float, text: str, latin, deva, fill) -> None:
    baseline = y + max(latin.getmetrics()[0], deva.getmetrics()[0])
    for chunk, is_deva in text_runs(text):
        face = deva if is_deva else latin
        draw.text((x, baseline), chunk, font=face, fill=fill, anchor="ls")
        x += draw.textlength(chunk, font=face)


def wrap(draw: ImageDraw.ImageDraw, text: str, face, max_w: int) -> list[str]:
    words = (text or "").split()
    if not words:
        return []
    lines: list[str] = []
    current = ""
    for word in words:
        trial = (current + " " + word).strip()
        if draw.textlength(trial, font=face) <= max_w:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def _wrap_mixed(draw: ImageDraw.ImageDraw, text: str, latin, deva, max_w: int) -> list[str]:
    words = (text or "").split()
    if not words:
        return []
    lines: list[str] = []
    current = ""
    for word in words:
        trial = (current + " " + word).strip()
        if _span(draw, trial, latin, deva) <= max_w:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def fit_block(draw, en: str, hi: str, max_w: int, max_h: int, start: int = 24, minsize: int = 14):
    """Largest size at which English (bold) and Hindi (medium) fit. Returns the size too."""
    for size in range(start, minsize - 1, -1):
        english = font(LATIN, size, "Bold")
        hindi = font(DEVA, size, "Medium")
        hindi_latin = font(LATIN, size, "Medium")
        en_lines = wrap(draw, en, english, max_w)
        hi_lines = _wrap_mixed(draw, hi, hindi_latin, hindi, max_w)
        en_h = int(size * 1.25)
        hi_h = int(size * 1.55)
        total = len(en_lines) * en_h + 8 + len(hi_lines) * hi_h
        if total <= max_h and en_lines and hi_lines:
            return english, hindi, hindi_latin, en_lines, hi_lines, en_h, hi_h, size
    raise HowToError("A caption is too long for the picture. Shorten it and confirm the steps again.")


def _prepare_art(image: Image.Image, size: int) -> Image.Image:
    art = image.convert("L")
    art = ImageOps.autocontrast(art, cutoff=1).resize((size, size), Image.Resampling.LANCZOS).convert("RGB")
    return art


def _kicker(draw: ImageDraw.ImageDraw) -> None:
    english = "HOW TO USE  |  "
    hindi = "कैसे इस्तेमाल करें"
    size = 22
    latin = font(LATIN, size, "Bold")
    deva = font(DEVA, size, "Bold")
    while size > 15 and draw.textlength(english, font=latin) + draw.textlength(hindi, font=deva) > W - 72:
        size -= 1
        latin = font(LATIN, size, "Bold")
        deva = font(DEVA, size, "Bold")
    draw.text((36, 20), english, font=latin, fill=WHITE)
    draw.text((36 + draw.textlength(english, font=latin), 18), hindi, font=deva, fill=WHITE)


def compose_bytes(spec: dict, images: list[Image.Image]) -> bytes:
    steps = spec.get("steps") or []
    if not 4 <= len(steps) <= 6:
        raise HowToError("Use 4 to 6 steps.")
    if len(images) != len(steps):
        raise HowToError("Each step needs one picture.")
    title = str((spec.get("product") or {}).get("short_title") or "How to use")
    img = Image.new("RGB", (W, H), WHITE)
    draw = ImageDraw.Draw(img)
    draw.rectangle([6, 6, W - 7, H - 7], outline=BLACK, width=4)
    header = 118
    draw.rectangle([6, 6, W - 7, header], fill=BLACK)
    _kicker(draw)
    title_font = font(LATIN, 28, "ExtraBold")
    for size in range(40, 21, -1):
        title_font = font(LATIN, size, "ExtraBold")
        if draw.textlength(title, font=title_font) <= W - 72:
            break
    draw.text((36, 58), title, font=title_font, fill=WHITE)

    count = len(steps)
    columns, rows = 2, (count + 1) // 2
    top, bottom, side, gap = header + 18, H - 56, 24, 16
    panel_w = (W - 2 * side - gap) // columns
    panel_h = (bottom - top - gap * (rows - 1)) // rows
    pad = 10
    art_size = min(panel_h - 2 * pad, 190)
    text_w = panel_w - pad - art_size - 14 - 12
    uniform = min(fit_block(draw, step["en"], step["hi"], text_w, panel_h - 20)[7] for step in steps)
    for index, step in enumerate(steps):
        row, column = divmod(index, columns)
        x0 = side + column * (panel_w + gap)
        y0 = top + row * (panel_h + gap)
        span = count % 2 == 1 and index == count - 1
        box_w = (2 * panel_w + gap) if span else panel_w
        this_text_w = (text_w + panel_w + gap) if span else text_w
        draw.rounded_rectangle([x0, y0, x0 + box_w, y0 + panel_h], radius=14, outline=BLACK, width=3)
        art = _prepare_art(images[index], art_size)
        art_y = y0 + (panel_h - art_size) // 2
        img.paste(art, (x0 + pad, art_y))
        draw.rectangle([x0 + pad, art_y, x0 + pad + art_size, art_y + art_size], outline=BLACK, width=2)
        badge = 27
        center_x = x0 + pad + badge - 2
        center_y = art_y + badge - 2
        draw.ellipse(
            [center_x - badge, center_y - badge, center_x + badge, center_y + badge],
            fill=BLACK,
            outline=WHITE,
            width=3,
        )
        number = font(LATIN, 36, "ExtraBold")
        draw.text((center_x, center_y + 1), str(step.get("n") or index + 1), font=number, fill=WHITE, anchor="mm")
        text_x = x0 + pad + art_size + 14
        english, hindi, hindi_latin, en_lines, hi_lines, en_h, hi_h, _size = fit_block(
            draw, step["en"], step["hi"], this_text_w, panel_h - 20, start=uniform
        )
        total = len(en_lines) * en_h + 8 + len(hi_lines) * hi_h
        text_y = y0 + (panel_h - total) // 2
        for line in en_lines:
            draw.text((text_x, text_y), line, font=english, fill=BLACK)
            text_y += en_h
        text_y += 8
        for line in hi_lines:
            draw_mixed(draw, text_x, text_y, line, hindi_latin, hindi, (40, 40, 40))
            text_y += hi_h

    footer_y = H - 44
    draw.line([30, footer_y - 6, W - 30, footer_y - 6], fill=BLACK, width=2)
    brand_font = font(LATIN, 22, "ExtraBold")
    brand = "CONMART"
    brand_w = draw.textlength(brand, font=brand_font)
    source_font = font(LATIN, 15, "Medium")
    source = str(spec.get("footer_source") or "")
    max_source = W - 32 - brand_w - 48
    while source and draw.textlength(source, font=source_font) > max_source and len(source) > 4:
        source = source[:-2].rstrip() + "…"
    draw.text((32, footer_y + 6), source, font=source_font, fill=(60, 60, 60))
    draw.rectangle([W - 32 - brand_w - 20, footer_y - 2, W - 32, footer_y + 32], fill=BLACK)
    draw.text((W - 32 - brand_w - 10, footer_y + 2), brand, font=brand_font, fill=WHITE)

    img = img.convert("L").convert("RGB")
    buffer = io.BytesIO()
    img.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()

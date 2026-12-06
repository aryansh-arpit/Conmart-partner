# hyperzod-custom

Custom Conmart code that sits on top of Hyperzod, plus catalog tools and notes. This folder is meant to be added to the `aryansh-arpit/Conmart-partner` repo as `hyperzod-custom/` without changing the existing `storefront/` folder.

## Subfolders

- `custom-catalog-build/` — Python that builds the “Customize Your Stuff” import workbook (options, sheets, styles).
- `taxonomy-build/` — Python that builds the category / filter taxonomy spreadsheet.
- `catalog/` — catalog scripts (`fetch_cc_images.py`, `complete_cc_images.py`), pincode checker HTML, changelogs, small JSON maps, and the Hyperzod product import *template* CSV. Large product CSVs and Excel workbooks are not included.
- `partner-kit/` — partner program docs (`join-form.md`, `program.md`, `whatsapp-messages.md`) and small tracker helpers in `src/`.
- `theme/conmart-assets/` — CSS/JS/HTML used on the live Hyperzod theme (including carousel CSS in `hyperzod-custom-css.css`, block widget, and tests). The downloaded Hyperzod `live/index.js` bundle is not included.
- `theme/blinkit-theme/` — later theme CSS, pincode widgets (`pin-top.html`, `pin-drop.html`), footer and chat widgets, and the www.conmart.in Coming Soon image builder (`appcs/build.py` only; artwork images omitted).
- `theme/pincode/` — the canonical homepage pincode availability checker snippet.
- `snippets/` — a saved live homepage HTML snapshot and custom-product import steps.
- `probes/` — Playwright probes used while placing the pincode / “60 min” header.
- `build_inventory.py` — helper used to inventory product images.
- `qa/` — QA write-ups (text only, no screenshots).
- `conmart-testing/` — testing checklist, partner-panel guide, delivery-pricing notes, audit findings, and text dumps of Hyperzod admin settings (no screenshots). The dumps are UI labels, not API keys.
- `conmart-guide/` — a short HTML guide page.

`launch/` on the working machine contained only a screenshot, so it is not in this folder.

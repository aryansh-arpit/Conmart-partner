"""Phase-2 bill photo OCR.

The reader is intentionally not implemented. `docs/samples/vaibhav-enterprises-invoice.jpg`
is the target document, and the JSON next to it is the field contract a future
`BillOcr.extract` should fill. Register a reader with `set_bill_ocr`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

SAMPLE_IMAGE = Path(__file__).resolve().parents[2] / "docs" / "samples" / "vaibhav-enterprises-invoice.jpg"
SAMPLE_JSON = Path(__file__).resolve().parents[2] / "docs" / "samples" / "vaibhav-enterprises-invoice.json"


class OcrNotConfigured(Exception):
    pass


@dataclass
class OcrLineHint:
    description: str = ""
    batch_no: str = ""
    hsn: str = ""
    qty: str = ""
    unit: str = ""
    rate: str = ""
    discount_pct: str = ""
    gst: str = ""
    amount: str = ""


@dataclass
class OcrBillHint:
    supplier_name: str = ""
    supplier_address: str = ""
    supplier_gstin: str = ""
    supplier_state: str = ""
    supplier_state_code: str = ""
    supplier_phone: str = ""
    invoice_no: str = ""
    invoice_date: str = ""
    eway_bill_no: str = ""
    buyer_order_no: str = ""
    delivery_note: str = ""
    payment_terms: str = ""
    dispatched_through: str = ""
    destination: str = ""
    dispatch_doc_no: str = ""
    delivery_terms: str = ""
    lines: list[OcrLineHint] = field(default_factory=list)
    taxable: str = ""
    cgst: str = ""
    sgst: str = ""
    igst: str = ""
    round_off: str = ""
    grand_total: str = ""
    received_by: str = ""
    received_on: str = ""
    notes: str = ""


class BillOcr:
    name = "unconfigured"

    def extract(self, content: bytes, content_type: str, filename: str) -> OcrBillHint:
        raise OcrNotConfigured(
            "Bill photo OCR is not turned on. Implement BillOcr.extract and register it "
            "with set_bill_ocr(). The target sample is docs/samples/vaibhav-enterprises-invoice.jpg."
        )


_reader: BillOcr = BillOcr()


def get_bill_ocr() -> BillOcr:
    return _reader


def set_bill_ocr(reader: BillOcr) -> None:
    global _reader
    _reader = reader

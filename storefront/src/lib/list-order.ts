/**
 * Snap / upload a handwritten Parcha, OCR it, then match Conmart catalog
 * products with the same Tap-to-Order parser used by /voice-order/parse.
 */

import {
  parseAndMatchVoiceOrder,
  summarizeVoiceItems,
  type VoiceOrderItem,
  type VoiceOrderSummary,
} from "./voice-order";
import {
  parseListOrderForm,
  parseListOrderJsonBody,
  transcribePaperList,
  LIST_ORDER_JSON_MAX_CHARS,
  type ListOrderOcrStatus,
} from "./list-order-ocr";

export type ListOrderScanResult = {
  city: string;
  ocrStatus: ListOrderOcrStatus;
  ocrModel: string | null;
  ocrError: string | null;
  extractedText: string;
  items: VoiceOrderItem[];
  summary: VoiceOrderSummary;
};

export type ListOrderScanInput =
  | { ok: true; city: string; image: { bytes: Buffer; mimeType: string } }
  | { ok: false; error: string; status?: number };

function emptySummary(): VoiceOrderSummary {
  return summarizeVoiceItems([]);
}

export function emptyListOrderResult(
  city: string,
  ocr: { ocrStatus: ListOrderOcrStatus; ocrModel: string | null; ocrError: string | null; extractedText?: string },
): ListOrderScanResult {
  return {
    city,
    ocrStatus: ocr.ocrStatus,
    ocrModel: ocr.ocrModel,
    ocrError: ocr.ocrError,
    extractedText: ocr.extractedText || "",
    items: [],
    summary: emptySummary(),
  };
}

export async function readListOrderScanRequest(request: Request): Promise<ListOrderScanInput> {
  const type = (request.headers.get("content-type") || "").toLowerCase();
  const url = new URL(request.url);
  const queryCity = (url.searchParams.get("city") || "").trim();

  if (type.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return { ok: false, error: "Could not read the uploaded photo." };
    }
    const parsed = await parseListOrderForm(form);
    if (!parsed.ok) return parsed;
    return { ok: true, city: parsed.city || queryCity, image: parsed.image };
  }

  if (type.includes("application/json") || !type) {
    const text = await request.text();
    if (text.length > LIST_ORDER_JSON_MAX_CHARS) return { ok: false, error: "Image must be at most 8 MB." };
    if (!text.trim()) return { ok: false, error: "Add a photo of the paper list." };
    let body: Record<string, unknown>;
    try {
      const value = JSON.parse(text) as unknown;
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return { ok: false, error: "JSON body must be an object." };
      }
      body = value as Record<string, unknown>;
    } catch {
      return { ok: false, error: "Request body must be JSON or multipart form data." };
    }
    const parsed = parseListOrderJsonBody(body);
    if (!parsed.ok) return parsed;
    return { ok: true, city: parsed.city || queryCity, image: parsed.image };
  }

  return { ok: false, error: "Send multipart/form-data with image, or JSON with imageBase64." };
}

export async function scanPaperList(image: { bytes: Buffer; mimeType: string }, citySlug: string): Promise<ListOrderScanResult> {
  const ocr = await transcribePaperList(image);
  if (ocr.ocrStatus !== "ok") {
    return emptyListOrderResult(citySlug, ocr);
  }
  if (!ocr.extractedText.trim()) {
    return {
      city: citySlug,
      ocrStatus: "ok",
      ocrModel: ocr.ocrModel,
      ocrError: null,
      extractedText: "",
      items: [],
      summary: emptySummary(),
    };
  }
  const matched = parseAndMatchVoiceOrder(ocr.extractedText, citySlug);
  return {
    city: matched.city,
    ocrStatus: "ok",
    ocrModel: ocr.ocrModel,
    ocrError: null,
    extractedText: ocr.extractedText,
    items: matched.items,
    summary: matched.summary,
  };
}

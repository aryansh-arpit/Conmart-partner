/**
 * Handwritten Parcha / paper-list OCR via Gemini Vision.
 * Never invents transcription text: missing keys, quota, and model errors
 * return a clear status with empty extractedText.
 */

export const LIST_ORDER_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const LIST_ORDER_JSON_MAX_CHARS = 12_000_000;
export const LIST_ORDER_ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export const LIST_ORDER_PRIMARY_MODEL_DEFAULT = "gemini-flash-latest";
export const LIST_ORDER_FALLBACK_MODEL = "gemini-3.5-flash-lite";
export const LIST_ORDER_OCR_TIMEOUT_MS = 25_000;

export type ListOrderOcrStatus = "ok" | "missing_key" | "quota_exceeded" | "error";

export type ListOrderImage = {
  bytes: Buffer;
  mimeType: string;
};

export type ListOrderOcrResult = {
  ocrStatus: ListOrderOcrStatus;
  ocrModel: string | null;
  ocrError: string | null;
  extractedText: string;
};

export type ListOrderImageParse =
  | { ok: true; image: ListOrderImage; city: string }
  | { ok: false; error: string };

const OCR_PROMPT = [
  "Transcribe this handwritten Indian construction and hardware material list (Parcha).",
  "The paper may be Hindi in Devanagari, Hinglish, or English.",
  "Output clean line-by-line items only.",
  "Preserve quantities, units such as bori, bucket, and pcs, sizes such as 12mm, 3/4 inch, and 1/2\", brand names, and item names.",
  "Output ONLY plain lines. Do not use markdown fences, commentary, headings, or invented items.",
  "If the image has no readable material list, output nothing.",
].join(" ");

const MIME_ALIASES: Record<string, string> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-png": "image/png",
};

type GeminiPart = { text?: string };
type GeminiResponse = {
  candidates?: { content?: { parts?: GeminiPart[] } }[];
  error?: { message?: string; status?: string; code?: number };
};

function geminiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function listOrderPrimaryModel(): string {
  return (process.env.GEMINI_VISION_MODEL || LIST_ORDER_PRIMARY_MODEL_DEFAULT).trim() || LIST_ORDER_PRIMARY_MODEL_DEFAULT;
}

export function normalizeImageMime(raw: string | null | undefined): string {
  const mime = String(raw || "")
    .trim()
    .toLowerCase()
    .split(";")[0]
    .trim();
  return MIME_ALIASES[mime] || mime;
}

export function sniffImageMime(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  if (bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp") {
    const brand = bytes.toString("ascii", 8, 12).toLowerCase();
    if (brand.startsWith("hei") || brand === "mif1" || brand === "msf1" || brand === "hevc") {
      return brand.includes("f") && !brand.startsWith("hei") ? "image/heif" : "image/heic";
    }
  }
  return null;
}

export function validateListOrderImage(bytes: Buffer, mimeType: string): { ok: true; mimeType: string } | { ok: false; error: string } {
  if (!bytes.length) return { ok: false, error: "Add a photo of the paper list." };
  if (bytes.length > LIST_ORDER_IMAGE_MAX_BYTES) return { ok: false, error: "Image must be at most 8 MB." };
  const declared = normalizeImageMime(mimeType);
  const sniffed = sniffImageMime(bytes);
  if (declared && !LIST_ORDER_ALLOWED_MIME.has(declared) && declared !== "application/octet-stream") {
    return { ok: false, error: "Image must be JPEG, PNG, WebP, HEIC, or HEIF." };
  }
  const mime = LIST_ORDER_ALLOWED_MIME.has(declared) ? declared : sniffed || declared;
  if (!LIST_ORDER_ALLOWED_MIME.has(mime)) {
    return { ok: false, error: "Image must be JPEG, PNG, WebP, HEIC, or HEIF." };
  }
  if (sniffed && LIST_ORDER_ALLOWED_MIME.has(declared) && sniffed !== declared && !(declared === "image/heic" && sniffed === "image/heif") && !(declared === "image/heif" && sniffed === "image/heic")) {
    return { ok: false, error: "Image bytes do not match the declared MIME type." };
  }
  return { ok: true, mimeType: sniffed && LIST_ORDER_ALLOWED_MIME.has(sniffed) ? sniffed : mime };
}

function decodeBase64Payload(raw: string): { bytes: Buffer; mimeFromUrl: string } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: "Add a photo of the paper list." };
  const dataUrl = trimmed.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
  const mimeFromUrl = dataUrl ? normalizeImageMime(dataUrl[1]) : "";
  const payload = (dataUrl ? dataUrl[2] : trimmed).replace(/\s+/g, "");
  if (!payload) return { error: "Add a photo of the paper list." };
  try {
    const bytes = Buffer.from(payload, "base64");
    if (!bytes.length) return { error: "Add a photo of the paper list." };
    return { bytes, mimeFromUrl };
  } catch {
    return { error: "imageBase64 must be valid base64 image data." };
  }
}

export function parseListOrderJsonBody(body: Record<string, unknown>): ListOrderImageParse {
  const raw = body.imageBase64 ?? body.image ?? body.file;
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, error: "Add a photo of the paper list." };
  const decoded = decodeBase64Payload(raw);
  if ("error" in decoded) return { ok: false, error: decoded.error };
  const mimeType = normalizeImageMime(String(body.mimeType || decoded.mimeFromUrl || ""));
  const checked = validateListOrderImage(decoded.bytes, mimeType);
  if (!checked.ok) return checked;
  return {
    ok: true,
    image: { bytes: decoded.bytes, mimeType: checked.mimeType },
    city: String(body.city || "").trim(),
  };
}

export async function parseListOrderForm(form: FormData): Promise<ListOrderImageParse> {
  const file = form.get("image") || form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Add a photo of the paper list." };
  const bytes = Buffer.from(await file.arrayBuffer());
  const checked = validateListOrderImage(bytes, file.type || "");
  if (!checked.ok) return checked;
  return {
    ok: true,
    image: { bytes, mimeType: checked.mimeType },
    city: String(form.get("city") || "").trim(),
  };
}

export function cleanOcrText(raw: string): string {
  let text = String(raw || "").replace(/^\uFEFF/, "").trim();
  text = text.replace(/^```(?:\w+)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter((line) => {
      if (!line) return false;
      if (/^(here(?:'s| is)|the list|transcri(?:bed|ption)|items?:)\b/i.test(line)) return false;
      return true;
    });
  return lines.join("\n").trim();
}

function geminiUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

function extractGeminiText(payload: unknown): string {
  const body = payload as GeminiResponse;
  return (body?.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("\n");
}

function isQuotaFailure(status: number, payload: unknown, rawText: string): boolean {
  if (status === 429) return true;
  const blob = `${rawText} ${JSON.stringify(payload || {})}`.toLowerCase();
  return blob.includes("resource_exhausted") || blob.includes("quota") || blob.includes("rate limit");
}

function shouldFallback(status: number): boolean {
  return status === 404 || status === 429 || status >= 500;
}

async function callGeminiVision(model: string, image: ListOrderImage, key: string): Promise<{ status: number; payload: unknown; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIST_ORDER_OCR_TIMEOUT_MS);
  try {
    const response = await fetch(geminiUrl(model), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: OCR_PROMPT },
              { inlineData: { mimeType: image.mimeType, data: image.bytes.toString("base64") } },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    const rawText = await response.text();
    let payload: unknown = null;
    try {
      payload = rawText ? JSON.parse(rawText) : null;
    } catch {
      payload = null;
    }
    return { status: response.status, payload, rawText };
  } finally {
    clearTimeout(timer);
  }
}

function missingKeyResult(): ListOrderOcrResult {
  return {
    ocrStatus: "missing_key",
    ocrModel: null,
    ocrError: "Parcha scan needs a Gemini API key on the server. Type or paste the list, then tap Re-match List.",
    extractedText: "",
  };
}

function quotaResult(): ListOrderOcrResult {
  return {
    ocrStatus: "quota_exceeded",
    ocrModel: null,
    ocrError: "Parcha scan is busy right now (Gemini quota). Type or paste the list, then tap Re-match List.",
    extractedText: "",
  };
}

function errorResult(message: string): ListOrderOcrResult {
  return {
    ocrStatus: "error",
    ocrModel: null,
    ocrError: message,
    extractedText: "",
  };
}

export async function transcribePaperList(image: ListOrderImage): Promise<ListOrderOcrResult> {
  const key = geminiKey();
  if (!key) return missingKeyResult();

  const primary = listOrderPrimaryModel();
  const models = primary === LIST_ORDER_FALLBACK_MODEL ? [primary] : [primary, LIST_ORDER_FALLBACK_MODEL];
  let sawQuota = false;
  let lastError = "Could not read that paper list. Type or paste the items, then tap Re-match List.";

  for (const model of models) {
    try {
      const result = await callGeminiVision(model, image, key);
      if (result.status >= 200 && result.status < 300) {
        const extractedText = cleanOcrText(extractGeminiText(result.payload));
        return { ocrStatus: "ok", ocrModel: model, ocrError: null, extractedText };
      }
      if (isQuotaFailure(result.status, result.payload, result.rawText)) sawQuota = true;
      if (!shouldFallback(result.status) && model === primary) {
        return errorResult(lastError);
      }
    } catch {
      lastError = "Could not read that paper list. Type or paste the items, then tap Re-match List.";
    }
  }

  if (sawQuota) return quotaResult();
  return errorResult(lastError);
}

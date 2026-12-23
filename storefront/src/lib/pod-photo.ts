import type { CheckoutLang } from "./checkout-copy";
import { requestLang } from "./api-lang";

/** JSON or multipart body cap for POST /rider/orders/{id}/pod. Other routes stay at 1 MB. */
export const POD_BODY_MAX_BYTES = 15 * 1024 * 1024;
/** Decoded photo cap. A 10 MB image is about 13.4 MB as base64, which fits in the 15 MB body. */
export const POD_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const POD_MAX_EDGE = 1600;
export const POD_JPEG_QUALITY = 80;

export type PodPhotoErrorCode = "POD_PHOTO_TOO_LARGE" | "POD_PHOTO_INVALID";

export type PodPhotoMessages = { en: string; hi: string; hinglish: string };

export const POD_PHOTO_TOO_LARGE_MESSAGES: PodPhotoMessages = {
  en: "This delivery photo is too large. Use a photo of 10 MB or smaller.",
  hi: "यह डिलीवरी फ़ोटो बहुत बड़ी है। 10 MB या उससे छोटी फ़ोटो इस्तेमाल करें।",
  hinglish: "Yeh delivery photo bahut badi hai. 10 MB ya usse chhoti photo use karein.",
};

export const POD_PHOTO_INVALID_MESSAGES: PodPhotoMessages = {
  en: "This delivery photo is not a valid image. Upload a JPEG, PNG, WebP, or HEIC photo.",
  hi: "यह डिलीवरी फ़ोटो मान्य इमेज नहीं है। JPEG, PNG, WebP या HEIC फ़ोटो अपलोड करें।",
  hinglish: "Yeh delivery photo valid image nahi hai. JPEG, PNG, WebP, ya HEIC photo upload karein.",
};

const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "heif"]);

export class PodPhotoError extends Error {
  readonly code: PodPhotoErrorCode;
  readonly status: number;

  constructor(code: PodPhotoErrorCode) {
    super(code);
    this.name = "PodPhotoError";
    this.code = code;
    this.status = code === "POD_PHOTO_TOO_LARGE" ? 413 : 400;
  }
}

export function isPodPhotoError(error: unknown): error is PodPhotoError {
  return error instanceof PodPhotoError;
}

export function podPhotoMessages(code: PodPhotoErrorCode): PodPhotoMessages {
  return code === "POD_PHOTO_TOO_LARGE" ? POD_PHOTO_TOO_LARGE_MESSAGES : POD_PHOTO_INVALID_MESSAGES;
}

export function podPhotoMessage(code: PodPhotoErrorCode, lang: CheckoutLang): string {
  const messages = podPhotoMessages(code);
  return messages[lang] || messages.en;
}

function langFromAccept(header: string): CheckoutLang | null {
  for (const part of header.split(",")) {
    const tag = part.trim().split(";")[0]?.trim().toLowerCase() || "";
    if (!tag) continue;
    if (tag === "hinglish" || tag.startsWith("hi-latn")) return "hinglish";
    if (tag === "hi" || tag.startsWith("hi-")) return "hi";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return null;
}

/** X-Conmart-Lang, then cm_lang, then Accept-Language, else English. */
export async function podErrorLang(request: Request): Promise<CheckoutLang> {
  const header = (request.headers.get("x-conmart-lang") || "").trim().toLowerCase();
  if (header === "en" || header === "hi" || header === "hinglish") return header;
  const cookie = (request.headers.get("cookie") || "").match(/(?:^|;\s*)cm_lang=([^;]+)/);
  const fromCookie = cookie ? decodeURIComponent(cookie[1]).trim().toLowerCase() : "";
  if (fromCookie === "en" || fromCookie === "hi" || fromCookie === "hinglish") return fromCookie;
  const fromAccept = langFromAccept(request.headers.get("accept-language") || "");
  if (fromAccept) return fromAccept;
  return requestLang(request);
}

export function decodePodBase64(raw: string): Buffer {
  const trimmed = raw.trim();
  const comma = trimmed.indexOf(",");
  const payload = trimmed.startsWith("data:") && comma >= 0 ? trimmed.slice(comma + 1) : trimmed;
  return Buffer.from(payload, "base64");
}

export function assertPodBodySize(byteLength: number): void {
  if (byteLength > POD_BODY_MAX_BYTES) throw new PodPhotoError("POD_PHOTO_TOO_LARGE");
}

export function assertPodImageSize(byteLength: number): void {
  if (byteLength > POD_IMAGE_MAX_BYTES) throw new PodPhotoError("POD_PHOTO_TOO_LARGE");
}

export async function preparePodPhoto(
  bytes: Buffer,
  _contentType = "image/jpeg",
): Promise<{ bytes: Buffer; contentType: string; filename: string }> {
  if (!bytes.length) throw new PodPhotoError("POD_PHOTO_INVALID");
  assertPodImageSize(bytes.length);
  try {
    const sharp = (await import("sharp")).default;
    const image = sharp(bytes, { failOn: "truncated", animated: false });
    const meta = await image.metadata();
    if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) throw new PodPhotoError("POD_PHOTO_INVALID");
    const keepWebp = meta.format === "webp";
    const pipeline = image.rotate().resize({
      width: POD_MAX_EDGE,
      height: POD_MAX_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    });
    const out = keepWebp
      ? await pipeline.webp({ quality: POD_JPEG_QUALITY }).toBuffer()
      : await pipeline.jpeg({ quality: POD_JPEG_QUALITY, mozjpeg: true }).toBuffer();
    return {
      bytes: out,
      contentType: keepWebp ? "image/webp" : "image/jpeg",
      filename: keepWebp ? "pod.webp" : "pod.jpg",
    };
  } catch (error) {
    if (error instanceof PodPhotoError) throw error;
    throw new PodPhotoError("POD_PHOTO_INVALID");
  }
}

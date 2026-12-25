import { absoluteImageUrl, publicBaseUrl } from "./site-url";

export const IMAGE_WIDTHS = [160, 320, 640, 960] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];
export type ImageRenditions = Record<`${ImageWidth}`, string>;

export const PLACEHOLDER_PATH = "/images/product-placeholder.svg";

export function placeholderImageUrl(base = publicBaseUrl()): string {
  return absoluteImageUrl(PLACEHOLDER_PATH, base) || PLACEHOLDER_PATH;
}

function mediaUrl(src: string, width: number, base: string): string {
  const origin = base.replace(/\/$/, "");
  return `${origin}/api/media?src=${encodeURIComponent(src)}&w=${width}`;
}

export function renditionUrl(url: string | null | undefined, width: ImageWidth, base = publicBaseUrl()): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return placeholderImageUrl(base);
  if (trimmed.includes("cdn-upload.hyperzod.app")) return mediaUrl(trimmed, width, base);
  return absoluteImageUrl(trimmed, base) || trimmed;
}

export function imageRenditions(url: string | null | undefined, base = publicBaseUrl()): ImageRenditions {
  return {
    "160": renditionUrl(url, 160, base),
    "320": renditionUrl(url, 320, base),
    "640": renditionUrl(url, 640, base),
    "960": renditionUrl(url, 960, base),
  };
}

export function imageSrcSet(url: string | null | undefined, base = publicBaseUrl()): string {
  const renditions = imageRenditions(url, base);
  return IMAGE_WIDTHS.map((width) => `${renditions[String(width) as `${ImageWidth}`]} ${width}w`).join(", ");
}

export function imageContract(url: string | null | undefined, base = publicBaseUrl()) {
  const trimmed = (url || "").trim();
  const placeholder = !trimmed;
  const imageUrl = placeholder ? null : absoluteImageUrl(trimmed, base);
  return {
    image: imageUrl,
    imageUrl,
    imagePlaceholder: placeholder,
    imageRenditions: imageRenditions(placeholder ? PLACEHOLDER_PATH : trimmed, base),
    imageSrcSet: imageSrcSet(placeholder ? PLACEHOLDER_PATH : trimmed, base),
  };
}

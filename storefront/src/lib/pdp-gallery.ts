import { imageIdentity, sameStorefrontImage, storefrontImageSrc } from "./storefront-image";

export type GalleryImage = { url: string; thumb: string };

export type ProductImageInput = { url: string; thumb?: string | null };

export function galleryImages(
  images: ProductImageInput[],
  extra: Array<string | null | undefined> = [],
): GalleryImage[] {
  const seen = new Set<string>();
  const out: GalleryImage[] = [];
  const push = (urlRaw: string | null | undefined, thumbRaw?: string | null) => {
    const url = storefrontImageSrc(urlRaw);
    if (!url) return;
    const key = imageIdentity(url);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const thumb = storefrontImageSrc(thumbRaw) || url;
    out.push({ url, thumb });
  };
  for (const image of images) push(image.url, image.thumb);
  for (const extraUrl of extra) push(extraUrl, extraUrl);
  return out;
}

export function galleryIndexFor(images: GalleryImage[], url: string | null | undefined): number {
  if (!url) return -1;
  return images.findIndex((image) => sameStorefrontImage(image.url, url) || sameStorefrontImage(image.thumb, url));
}

export function clampGalleryIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

export function nextGalleryIndex(index: number, length: number, delta: number): number {
  return clampGalleryIndex(index + delta, length);
}

export function variantGalleryIndex(images: GalleryImage[], variantImage: string | null | undefined, fallback = 0): number {
  const found = galleryIndexFor(images, variantImage);
  return found >= 0 ? found : clampGalleryIndex(fallback, images.length);
}

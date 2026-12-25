"use client";

import { useState } from "react";
import Image from "next/image";
import { PLACEHOLDER_PATH } from "@/lib/image-renditions";
import { storefrontImageQuality, storefrontImageSrc, shouldUnoptimizeStorefrontImage } from "@/lib/storefront-image";

export function StorefrontImage({
  src,
  alt,
  width,
  height,
  sizes,
  priority,
  className,
  fill,
  srcSet,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
  className?: string;
  fill?: boolean;
  srcSet?: string;
}) {
  const [failed, setFailed] = useState(false);
  const raw = failed ? PLACEHOLDER_PATH : src;
  const normalized = storefrontImageSrc(raw) || PLACEHOLDER_PATH;
  const display = normalized.includes("cdn-upload.hyperzod.app")
    ? `/api/media?src=${encodeURIComponent(normalized)}&w=640`
    : normalized;
  const unoptimized = shouldUnoptimizeStorefrontImage(normalized) || display.startsWith("/api/media?");
  const quality = unoptimized ? undefined : storefrontImageQuality(normalized);
  const onError = () => setFailed(true);
  if (fill) {
    return (
      <Image
        src={display}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        unoptimized={unoptimized}
        quality={quality}
        className={className}
        data-srcset={srcSet || undefined}
        onError={onError}
      />
    );
  }
  return (
    <Image
      src={display}
      alt={alt}
      width={width || 960}
      height={height || 960}
      sizes={sizes}
      priority={priority}
      unoptimized={unoptimized}
      quality={quality}
      className={className}
      data-srcset={srcSet || undefined}
      onError={onError}
    />
  );
}

import Image from "next/image";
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
  const normalized = storefrontImageSrc(src);
  if (!normalized) return null;
  const unoptimized = shouldUnoptimizeStorefrontImage(normalized);
  const quality = storefrontImageQuality(normalized);
  if (fill) {
    return (
      <Image
        src={normalized}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        unoptimized={unoptimized}
        quality={quality}
        className={className}
        data-srcset={srcSet || undefined}
      />
    );
  }
  return (
    <Image
      src={normalized}
      alt={alt}
      width={width || 960}
      height={height || 960}
      sizes={sizes}
      priority={priority}
      unoptimized={unoptimized}
      quality={quality}
      className={className}
      data-srcset={srcSet || undefined}
    />
  );
}

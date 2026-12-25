"use client";

import { useEffect, useId, useRef, useState } from "react";
import { StorefrontImage } from "@/components/storefront-image";
import { clampGalleryIndex, nextGalleryIndex, type GalleryImage } from "@/lib/pdp-gallery";
import { imageSrcSet, PLACEHOLDER_PATH } from "@/lib/image-renditions";

export function ProductGallery({
  images,
  alt,
  index,
  onIndexChange,
}: {
  images: GalleryImage[];
  alt: string;
  index: number;
  onIndexChange: (index: number) => void;
}) {
  const [lightbox, setLightbox] = useState(false);
  const startX = useRef<number | null>(null);
  const labelId = useId();
  const active = clampGalleryIndex(index, images.length);
  const current = images[active];
  const many = images.length > 1;

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(false);
      if (event.key === "ArrowRight") onIndexChange(nextGalleryIndex(active, images.length, 1));
      if (event.key === "ArrowLeft") onIndexChange(nextGalleryIndex(active, images.length, -1));
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [lightbox, active, images.length, onIndexChange]);

  const swipeStart = (clientX: number) => {
    startX.current = clientX;
  };
  const swipeEnd = (clientX: number) => {
    if (startX.current == null || !many) return;
    const delta = clientX - startX.current;
    startX.current = null;
    if (Math.abs(delta) < 36) return;
    onIndexChange(nextGalleryIndex(active, images.length, delta < 0 ? 1 : -1));
  };

  if (!current) {
    return (
      <div className="cm-card overflow-hidden" data-pdp-gallery="empty" data-image-placeholder="1">
        <StorefrontImage src={PLACEHOLDER_PATH} alt={alt} width={960} height={960} sizes="(max-width: 768px) 100vw, 480px" srcSet={imageSrcSet(null)} className="aspect-square w-full object-contain" />
      </div>
    );
  }

  const thumbs = many ? (
    <div className="mt-3 flex gap-2 overflow-x-auto pb-1 md:mt-0 md:w-[76px] md:flex-col md:overflow-y-auto md:overflow-x-hidden" data-pdp-thumbs={images.length}>
      {images.map((image, imageIndex) => {
        const selected = imageIndex === active;
        return (
          <button
            key={image.url}
            type="button"
            aria-label={`View image ${imageIndex + 1} of ${images.length}`}
            aria-pressed={selected}
            onClick={() => onIndexChange(imageIndex)}
            className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-[10px] border bg-white p-1 md:h-[72px] md:w-[72px] ${
              selected ? "border-navy ring-2 ring-navy" : "border-line"
            }`}
          >
            <StorefrontImage src={image.thumb || image.url} alt={alt} width={144} height={144} className="h-full w-full object-contain" />
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <div className="md:flex md:items-start md:gap-3" data-pdp-gallery={images.length}>
      <div className="hidden md:block">{thumbs}</div>
      <div className="cm-card relative min-w-0 flex-1 overflow-hidden p-3">
        <button
          type="button"
          className="relative block w-full"
          aria-labelledby={labelId}
          data-pdp-main-image
          onClick={() => setLightbox(true)}
          onPointerDown={(event) => swipeStart(event.clientX)}
          onPointerUp={(event) => swipeEnd(event.clientX)}
        >
          <span id={labelId} className="sr-only">
            Open larger view of {alt}
          </span>
          <StorefrontImage
            src={current.url}
            alt={alt}
            width={960}
            height={960}
            priority
            sizes="(max-width: 768px) 100vw, 50vw"
            className="mx-auto aspect-square w-full object-contain"
            srcSet={imageSrcSet(current.url)}
          />
        </button>
        {many ? (
          <>
            <p className="absolute right-3 top-3 rounded-full bg-ink/80 px-2 py-1 text-[11px] font-extrabold text-white" data-pdp-counter>
              {active + 1} / {images.length}
            </p>
            <button
              type="button"
              aria-label="Previous image"
              className="absolute left-2 top-1/2 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-line bg-white/95 text-lg font-extrabold text-navy shadow-sm md:grid"
              onClick={() => onIndexChange(nextGalleryIndex(active, images.length, -1))}
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Next image"
              className="absolute right-2 top-1/2 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-line bg-white/95 text-lg font-extrabold text-navy shadow-sm md:grid"
              onClick={() => onIndexChange(nextGalleryIndex(active, images.length, 1))}
            >
              ›
            </button>
          </>
        ) : null}
      </div>
      <div className="md:hidden">{thumbs}</div>
      {many ? (
        <div className="mt-2 flex justify-center gap-1.5 md:hidden" data-pdp-dots>
          {images.map((image, imageIndex) => (
            <button
              key={`dot-${image.url}`}
              type="button"
              aria-label={`Go to image ${imageIndex + 1}`}
              onClick={() => onIndexChange(imageIndex)}
              className={`h-2 w-2 rounded-full ${imageIndex === active ? "bg-navy" : "bg-line"}`}
            />
          ))}
        </div>
      ) : null}
      {lightbox ? (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-[#101413]/95 p-3 text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Product image zoom"
          data-pdp-lightbox="open"
        >
          <div className="flex items-center justify-between gap-3 pb-3">
            <p className="text-sm font-extrabold">
              {active + 1} / {images.length}
            </p>
            <button type="button" className="h-10 rounded-full bg-white/10 px-4 text-sm font-extrabold" onClick={() => setLightbox(false)}>
              Close
            </button>
          </div>
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center"
            onPointerDown={(event) => swipeStart(event.clientX)}
            onPointerUp={(event) => swipeEnd(event.clientX)}
          >
            {many ? (
              <button
                type="button"
                aria-label="Previous image"
                className="absolute left-1 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-2xl"
                onClick={() => onIndexChange(nextGalleryIndex(active, images.length, -1))}
              >
                ‹
              </button>
            ) : null}
            <StorefrontImage src={current.url} alt={alt} width={1400} height={1400} className="max-h-full max-w-full object-contain" />
            {many ? (
              <button
                type="button"
                aria-label="Next image"
                className="absolute right-1 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-2xl"
                onClick={() => onIndexChange(nextGalleryIndex(active, images.length, 1))}
              >
                ›
              </button>
            ) : null}
          </div>
          {many ? (
            <div className="mt-3 flex justify-center gap-2 overflow-x-auto pb-2">
              {images.map((image, imageIndex) => (
                <button
                  key={`zoom-${image.url}`}
                  type="button"
                  aria-label={`View image ${imageIndex + 1} of ${images.length}`}
                  onClick={() => onIndexChange(imageIndex)}
                  className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border bg-white p-1 ${
                    imageIndex === active ? "border-white ring-2 ring-white" : "border-white/30"
                  }`}
                >
                  <StorefrontImage src={image.thumb || image.url} alt={alt} width={112} height={112} className="h-full w-full object-contain" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function OrderThumb({ src, alt, size = 56 }: { src: string | null; alt: string; size?: number }) {
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-[#F4F1EA] text-steel"
      style={{ width: size, height: size }}
      aria-hidden={!src}
    >
      {src ? (
        // Product photos are remote CDN URLs already used on the catalog.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z" stroke="currentColor" strokeWidth="1.6" />
          <path d="M12 12v8M4 8.5l8 3.5 8-3.5" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      )}
    </span>
  );
}

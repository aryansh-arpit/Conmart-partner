"use client";

import Image from "next/image";
import { useState } from "react";

const SLIDES = [
  { src: "/images/banner-1.webp", alt: "Construction materials delivered to your site" },
  { src: "/images/banner-2.webp", alt: "Check your pincode before you order" },
  { src: "/images/banner-3.webp", alt: "Genuine brands, GST invoice, site delivery" },
  { src: "/images/banner-4.webp", alt: "The Conmart app is coming soon" },
];

export function BannerCarousel() {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index] || SLIDES[0];
  return (
    <div className="relative overflow-hidden rounded-[18px] shadow-[0_6px_22px_rgba(20,32,28,.1)]">
      <Image src={slide.src} alt={slide.alt} width={1280} height={720} priority={index === 0} className="aspect-video w-full object-cover" />
      <button type="button" aria-label="Next banner" onClick={() => setIndex((value) => (value + 1) % SLIDES.length)} className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white text-lg text-navy shadow">›</button>
      <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1">
        {SLIDES.map((item, dot) => <span key={item.src} className={`h-1.5 w-1.5 rounded-full ${dot === index ? "bg-white" : "bg-white/50"}`} />)}
      </div>
    </div>
  );
}

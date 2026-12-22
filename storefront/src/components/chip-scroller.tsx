"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLang } from "@/components/language";

export function ChipScroller({ children }: { children: ReactNode }) {
  const { t } = useLang();
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setMore(el.scrollWidth - el.scrollLeft - el.clientWidth > 4);
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [children]);

  return (
    <div className="relative min-w-0 max-w-full">
      <div ref={scroller} className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 pr-10 [scrollbar-width:thin]">
        {children}
      </div>
      {more ? (
        <>
          <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-paper via-paper/90 to-transparent" />
          <button
            type="button"
            aria-label={t("chip_more_categories")}
            className="absolute right-0 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-lg leading-none text-navy shadow-sm"
            onClick={() => scroller.current?.scrollBy({ left: 200, behavior: "smooth" })}
          >
            ›
          </button>
        </>
      ) : null}
    </div>
  );
}

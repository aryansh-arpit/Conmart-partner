"use client";

import Link from "next/link";
import { keepSearchFocus } from "@/components/mobile-search-mode";

export type SearchCategoryChip = { id: number; slug: string; name: string };

export function SearchCategoryChips({
  categories,
  activeIndex = -1,
  onSelect,
  onHover,
}: {
  categories: SearchCategoryChip[];
  activeIndex?: number;
  onSelect?: (slug: string) => void;
  onHover?: (index: number) => void;
}) {
  if (!categories.length) return null;
  return (
    <div
      data-search-category-chips="1"
      role="list"
      aria-label="Categories"
      className="mb-2 flex h-9 items-center gap-1.5 overflow-x-auto overflow-y-hidden whitespace-nowrap overscroll-x-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
    >
      {categories.map((category, index) => {
        const selected = activeIndex === index;
        const className = `inline-flex h-[34px] shrink-0 items-center gap-1 rounded-full border px-2.5 text-[12.5px] font-semibold leading-none ${selected ? "border-navy bg-[#E7F2F1] text-navy" : "border-line bg-white text-navy"}`;
        const body = (
          <>
            <span aria-hidden className="grid h-4 w-4 place-items-center rounded-full bg-[#E7F2F1] text-[9px] font-extrabold text-navy">
              {category.name.slice(0, 1)}
            </span>
            <span className="whitespace-nowrap">{category.name}</span>
          </>
        );
        if (onSelect) {
          return (
            <button
              key={category.id}
              type="button"
              role="option"
              aria-selected={selected}
              onPointerDown={keepSearchFocus}
              onMouseEnter={() => onHover?.(index)}
              onClick={() => onSelect(category.slug)}
              className={className}
            >
              {body}
            </button>
          );
        }
        return (
          <Link key={category.id} href={`/c/${category.slug}`} role="listitem" className={className}>
            {body}
          </Link>
        );
      })}
    </div>
  );
}

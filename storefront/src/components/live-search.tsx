"use client";

import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { keepSearchFocus, useMobileSearch } from "@/components/mobile-search-mode";
import { ProductCard } from "@/components/product-card";
import { SearchCategoryChips } from "@/components/search-category-chips";
import { formatInr } from "@/lib/money";
import { listingCardsFromIndex, peekSearchIndex, preloadSearchIndex, subscribeSearchIndex, suggestFromClientIndex } from "@/lib/search-index-client";
import type { ListingCard } from "@/lib/infinite-scroll";
import type { SuggestCategory, SuggestProduct } from "@/lib/search-suggest";

type Payload = { categories: SuggestCategory[]; products: SuggestProduct[] };

function FilterIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="fill-none stroke-current stroke-[1.8]">
      <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="fill-none stroke-current stroke-[1.8]">
      <circle cx="11" cy="11" r="6.2" />
      <path d="M16 16.2 20 20.2" strokeLinecap="round" />
    </svg>
  );
}

const WORDS = ["cement", "tiles", "wires", "TMT bars", "paint", "pipes", "plywood", "switches", "sand", "bricks"];

function cardsFromSuggest(products: SuggestProduct[]): ListingCard[] {
  return products.map((product) => ({
    id: product.id,
    slug: product.slug,
    name: product.title,
    pricePaise: product.pricePaise,
    comparePaise: product.comparePaise,
    image: product.image,
    variantId: product.variantId || product.id,
    listing: product.listing || "priced",
    qty: product.qty ?? (product.inStock === false ? 0 : 1),
    optionCount: product.optionCount,
    shadeRequired: product.shadeRequired,
    cartQty: 0,
  }));
}

export function LiveSearch({ compact, citySlug, onOpenChange }: { compact?: boolean; citySlug: string; onOpenChange?: (open: boolean) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchUi = useMobileSearch();
  const categorySlug = pathname.startsWith("/c/") ? pathname.slice(3).split("/")[0] || "" : "";
  const root = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef(0);
  const listId = useId();
  const [value, setValue] = useState("");
  const [placeholder, setPlaceholder] = useState("Search for cement");
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [session, setSession] = useState(false);
  const [data, setData] = useState<Payload>({ categories: [], products: [] });
  const [cards, setCards] = useState<ListingCard[]>([]);
  const [active, setActive] = useState(-1);
  const [indexReady, setIndexReady] = useState(false);
  const mobile = Boolean(compact && searchUi?.mobile);
  const searchPage = pathname === "/search";
  const pinned = mobile && (session || focused || searchPage);
  const setGlobalActive = searchUi?.setGlobalActive;

  useEffect(() => {
    let word = 0;
    let count = 0;
    let deleting = false;
    let timer = 0;
    const tick = () => {
      const full = `Search for ${WORDS[word]}`;
      count = deleting ? count - 1 : count + 1;
      setPlaceholder(full.slice(0, Math.max(11, count)));
      let delay = deleting ? 45 : 90;
      if (!deleting && count >= full.length) {
        delay = 1400;
        deleting = true;
      } else if (deleting && count <= 11) {
        deleting = false;
        word = (word + 1) % WORDS.length;
        delay = 300;
      }
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, 400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!compact) return;
    setGlobalActive?.(pinned);
    return () => setGlobalActive?.(false);
  }, [compact, pinned, setGlobalActive]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (pathname === "/search" || pathname.startsWith("/c/")) setValue(params.get("q") || "");
    else {
      setValue("");
      setOpen(false);
      setSession(false);
      setFocused(false);
    }
  }, [pathname]);

  useEffect(() => {
    setIndexReady(Boolean(peekSearchIndex(citySlug)));
    const unsubscribe = subscribeSearchIndex(citySlug, (index) => setIndexReady(Boolean(index)));
    void preloadSearchIndex(citySlug).then((index) => setIndexReady(Boolean(index)));
    return unsubscribe;
  }, [citySlug]);

  useEffect(() => {
    const query = value.trim();
    if (query.length < 1) {
      setData({ categories: [], products: [] });
      setCards([]);
      setOpen(false);
      return;
    }
    const index = peekSearchIndex(citySlug);
    if (index) {
      const found = suggestFromClientIndex(index, query, { category: categorySlug || undefined, limit: mobile ? 12 : 8 });
      setData(found);
      setCards(listingCardsFromIndex(index, query, categorySlug).products.slice(0, 12));
      if (document.activeElement === inputRef.current) setOpen(true);
      setActive(-1);
      return;
    }
    const controller = new AbortController();
    const url = `/api/search/suggest?q=${encodeURIComponent(query)}&city=${encodeURIComponent(citySlug)}${categorySlug ? `&category=${encodeURIComponent(categorySlug)}` : ""}`;
    fetch(url, { signal: controller.signal })
      .then((response) => response.json())
      .then((body: Payload) => {
        const products = body.products || [];
        setData({ categories: body.categories || [], products });
        setCards(cardsFromSuggest(products));
        if (document.activeElement === inputRef.current) setOpen(true);
        setActive(-1);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, [value, citySlug, categorySlug, indexReady, mobile]);

  useEffect(() => {
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, []);

  const options = [
    ...data.categories.map((category) => ({ kind: "category" as const, href: `/c/${category.slug}`, label: category.name, category })),
    ...data.products.map((product) => ({ kind: "product" as const, href: `/p/${product.slug}`, label: product.title, product })),
    { kind: "all" as const, href: categorySlug ? `/c/${categorySlug}?q=${encodeURIComponent(value.trim())}` : `/search?q=${encodeURIComponent(value.trim())}`, label: value.trim() },
  ];

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  function exitSearch() {
    window.clearTimeout(blurTimer.current);
    setOpen(false);
    setFocused(false);
    setSession(false);
    inputRef.current?.blur();
    if (searchPage) {
      if (window.history.length > 1) router.back();
      else router.push("/");
      return;
    }
    setValue("");
    setGlobalActive?.(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      if (pinned) exitSearch();
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(-1, index - 1));
    } else if (event.key === "Enter" && active >= 0 && options[active]) {
      event.preventDefault();
      go(options[active].href);
    }
  }

  const showMobileResults = pinned && Boolean(value.trim()) && (focused || session || open);

  return (
    <div ref={root} className={`relative z-50 ${compact ? "" : "min-w-0 flex-1"}`} data-global-search={compact ? "compact" : "desktop"}>
      <form action={categorySlug ? `/c/${categorySlug}` : "/search"} className={`flex items-center bg-paper ${compact ? "h-12 rounded-xl border border-line" : "h-[46px] rounded-xl border-[1.5px] border-line focus-within:border-coral focus-within:shadow-[0_0_0_4px_rgba(228,91,60,.12)]"} ${pinned ? "rounded-none border-x-0 border-t-0 bg-white" : ""}`}>
        {pinned ? (
          <button type="button" aria-label={searchPage ? "Back" : "Close search"} className="grid h-11 w-11 shrink-0 place-items-center text-xl font-semibold text-navy" onPointerDown={keepSearchFocus} onClick={exitSearch}>
            {"<"}
          </button>
        ) : null}
        <input
          ref={inputRef}
          name="q"
          value={value}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          aria-label="Search"
          placeholder={placeholder}
          data-global-search-input={compact ? "1" : undefined}
          onChange={(event) => setValue(event.target.value)}
          onFocus={() => {
            window.clearTimeout(blurTimer.current);
            setFocused(true);
            setSession(true);
            if (value.trim()) setOpen(true);
          }}
          onBlur={() => {
            blurTimer.current = window.setTimeout(() => {
              if (root.current?.contains(document.activeElement)) return;
              setFocused(false);
            }, 120);
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-[#8C918D]"
        />
        {compact && value ? (
          <button type="button" aria-label="Clear search" className="grid h-11 w-11 place-items-center text-xl text-steel" onPointerDown={keepSearchFocus} onClick={() => { setValue(""); setOpen(false); inputRef.current?.focus(); }}>
            ×
          </button>
        ) : compact && !pinned ? <a href="/search" aria-label="Filter" className="grid h-11 w-11 place-items-center text-steel"><FilterIcon /></a> : null}
        {pinned ? null : <button aria-label="Search" className="grid h-11 w-11 place-items-center text-steel"><SearchIcon /></button>}
      </form>
      {showMobileResults ? (
        <div id={listId} role="listbox" data-mobile-search-results="global" className="fixed inset-x-0 bottom-0 z-40 overflow-y-auto bg-paper px-3 pb-6 pt-2" style={{ top: "calc(52px + env(safe-area-inset-top, 0px))" }}>
          <SearchCategoryChips categories={data.categories} activeIndex={active} onHover={setActive} onSelect={(slug) => go(`/c/${slug}`)} />
          {cards.length ? (
            <div className="cm-product-grid" data-mobile-search-cards="1">
              {cards.map((product) => (
                <div key={product.id}>
                  <ProductCard {...product} />
                </div>
              ))}
            </div>
          ) : (
            <p className="px-1 py-2 text-sm text-steel">No matches for “{value.trim()}”.</p>
          )}
          <button type="button" role="option" aria-selected={active === options.length - 1} onPointerDown={keepSearchFocus} onClick={() => go(categorySlug ? `/c/${categorySlug}?q=${encodeURIComponent(value.trim())}` : `/search?q=${encodeURIComponent(value.trim())}`)} className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl bg-white px-3 text-sm font-bold text-coral-dk">
            See all results for “{value.trim()}”
          </button>
        </div>
      ) : open && !pinned ? (
        <div id={listId} role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[min(50vh,360px)] overflow-y-auto rounded-2xl border border-line bg-white py-2 shadow-[0_10px_26px_rgba(20,32,28,.12)]">
          {data.categories.length ? (
            <div className="flex flex-wrap gap-1 px-2 pb-2">
              {data.categories.map((category, index) => (
                <button key={category.id} type="button" role="option" aria-selected={active === index} onMouseEnter={() => setActive(index)} onClick={() => go(`/c/${category.slug}`)} className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${active === index ? "border-navy bg-[#E7F2F1] text-navy" : "border-line"}`}>
                  {category.name}
                </button>
              ))}
            </div>
          ) : null}
          {data.products.map((product, index) => {
            const optionIndex = data.categories.length + index;
            const discount = product.comparePaise && product.comparePaise > product.pricePaise;
            const outOfStock = product.inStock === false || product.qty === 0;
            return (
              <button key={product.id} type="button" role="option" aria-selected={active === optionIndex} onMouseEnter={() => setActive(optionIndex)} onClick={() => go(`/p/${product.slug}`)} className={`flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left ${active === optionIndex ? "bg-[#FDF0EC]" : ""} ${outOfStock ? "opacity-60" : ""}`}>
                {product.image ? (
                  <Image src={product.image} alt={product.title || "Product"} width={44} height={44} className="h-11 w-11 rounded-lg object-contain" />
                ) : (
                  <span className="grid h-11 w-11 place-items-center rounded-lg bg-paper text-xs font-bold text-navy">C</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{product.title}</span>
                  <span className="block truncate text-xs text-steel">{product.brand || product.categoryName}</span>
                </span>
                <span className="shrink-0 text-right">
                  {outOfStock ? <span className="mb-0.5 block text-[10px] font-extrabold uppercase tracking-wide text-steel">Out of stock</span> : null}
                  <span className="block text-sm font-extrabold">{formatInr(product.pricePaise)}</span>
                  {discount ? <span className="block text-xs text-[#9A9E9B] line-through">{formatInr(product.comparePaise || 0)}</span> : null}
                </span>
              </button>
            );
          })}
          {!data.categories.length && !data.products.length ? <p className="px-3 py-2 text-sm text-steel">No matches for “{value.trim()}”.</p> : null}
          <button type="button" role="option" aria-selected={active === options.length - 1} onMouseEnter={() => setActive(options.length - 1)} onClick={() => go(categorySlug ? `/c/${categorySlug}?q=${encodeURIComponent(value.trim())}` : `/search?q=${encodeURIComponent(value.trim())}`)} className={`mt-1 flex min-h-11 w-full items-center px-3 text-left text-sm font-bold text-coral-dk ${active === options.length - 1 ? "bg-[#FDF0EC]" : ""}`}>
            See all results for “{value.trim()}”
          </button>
        </div>
      ) : null}
    </div>
  );
}

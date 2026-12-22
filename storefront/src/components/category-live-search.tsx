"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useLang } from "@/components/language";
import { keepSearchFocus, useMobileSearch } from "@/components/mobile-search-mode";
import { SearchCategoryChips } from "@/components/search-category-chips";
import { formatInr } from "@/lib/money";
import { listingHref, type ListingQuery } from "@/lib/listing";
import { categoryListingFromIndex, listingCardsFromIndex, peekSearchIndex, preloadSearchIndex, subscribeSearchIndex, suggestFromClientIndex } from "@/lib/search-index-client";
import type { SuggestCategory, SuggestProduct } from "@/lib/search-suggest";

type Payload = { categories: SuggestCategory[]; products: SuggestProduct[] };

export function CategoryLiveSearch({
  path,
  query,
  citySlug,
  categorySlug,
  categoryName,
}: {
  path: string;
  query: ListingQuery;
  citySlug: string;
  categorySlug: string;
  categoryName: string;
}) {
  const { t } = useLang();
  const router = useRouter();
  const searchUi = useMobileSearch();
  const root = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef(0);
  const listId = useId();
  const [value, setValue] = useState(query.q);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Payload>({ categories: [], products: [] });
  const [active, setActive] = useState(-1);
  const [indexReady, setIndexReady] = useState(false);
  const [focusedNow, setFocusedNow] = useState(false);
  const focused = useRef(false);
  const mobile = Boolean(searchUi?.mobile);
  const pinned = mobile && (focusedNow || Boolean(value.trim()));
  const setCategoryActive = searchUi?.setCategoryActive;

  useEffect(() => {
    if (!focused.current) setValue(query.q);
  }, [query.q]);

  useEffect(() => {
    setCategoryActive?.(pinned);
    return () => setCategoryActive?.(false);
  }, [pinned, setCategoryActive]);

  useEffect(() => {
    setIndexReady(Boolean(peekSearchIndex(citySlug)));
    const unsubscribe = subscribeSearchIndex(citySlug, (index) => setIndexReady(Boolean(index)));
    void preloadSearchIndex(citySlug).then((index) => setIndexReady(Boolean(index)));
    return unsubscribe;
  }, [citySlug]);

  useEffect(() => {
    const typed = value.trim();
    const href = listingHref(path, query, { q: typed, page: 1 });
    window.history.replaceState(window.history.state, "", href);
    const index = peekSearchIndex(citySlug);
    if (index) {
      const grid = typed
        ? listingCardsFromIndex(index, typed, categorySlug)
        : categoryListingFromIndex(index, categorySlug);
      window.dispatchEvent(new CustomEvent("conmart:category-q", { detail: { q: typed, grid } }));
      if (!typed) {
        setData({ categories: [], products: [] });
        setOpen(false);
        return;
      }
      const found = suggestFromClientIndex(index, typed, { category: categorySlug, limit: 8 });
      setData({ categories: found.categories, products: found.products });
      if (document.activeElement === inputRef.current) setOpen(true);
      setActive(-1);
      return;
    }
    window.dispatchEvent(new CustomEvent("conmart:category-q", { detail: { q: typed, grid: null } }));
    if (!typed) {
      setData({ categories: [], products: [] });
      setOpen(false);
      return;
    }
    const controller = new AbortController();
    const url = `/api/search/suggest?q=${encodeURIComponent(typed)}&city=${encodeURIComponent(citySlug)}&category=${encodeURIComponent(categorySlug)}`;
    fetch(url, { signal: controller.signal })
      .then((response) => response.json())
      .then((body: Payload) => {
        setData({ categories: body.categories || [], products: body.products || [] });
        if (document.activeElement === inputRef.current) setOpen(true);
        setActive(-1);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, [value, citySlug, categorySlug, path, query, indexReady]);

  useEffect(() => {
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, []);

  const options = [
    ...data.products.map((product) => ({ kind: "product" as const, href: `/p/${product.slug}`, label: product.title })),
    { kind: "all" as const, href: listingHref(path, query, { q: value.trim(), page: 1 }), label: value.trim() },
  ];

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  function exitSearch() {
    window.clearTimeout(blurTimer.current);
    focused.current = false;
    setFocusedNow(false);
    setValue("");
    setOpen(false);
    inputRef.current?.blur();
    setCategoryActive?.(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      if (pinned) exitSearch();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && active >= 0 && options[active] && !pinned) go(options[active].href);
      else window.history.replaceState(window.history.state, "", listingHref(path, query, { q: value.trim(), page: 1 }));
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(-1, index - 1));
    }
  }

  return (
    <div ref={root} className={`relative z-20 min-h-12 ${pinned ? "cm-category-search-pin" : ""}`} data-category-search={pinned ? "pinned" : "idle"}>
      <div className={`flex h-12 items-center rounded-xl border border-line bg-white focus-within:border-coral focus-within:shadow-[0_0_0_4px_rgba(228,91,60,.12)] ${pinned ? "rounded-none border-x-0" : ""}`}>
        {pinned ? (
          <button type="button" aria-label={t("exit_cat_search")} className="grid h-11 w-11 shrink-0 place-items-center text-xl font-semibold text-navy" onPointerDown={keepSearchFocus} onClick={exitSearch}>
            {"<"}
          </button>
        ) : null}
        <input
          ref={inputRef}
          value={value}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          aria-label={t("search_in", { name: categoryName })}
          placeholder={t("search_in", { name: categoryName })}
          data-category-search-input="1"
          onChange={(event) => setValue(event.target.value)}
          onFocus={() => {
            window.clearTimeout(blurTimer.current);
            focused.current = true;
            setFocusedNow(true);
            if (value.trim()) setOpen(true);
          }}
          onBlur={() => {
            blurTimer.current = window.setTimeout(() => {
              if (root.current?.contains(document.activeElement)) return;
              focused.current = false;
              setFocusedNow(false);
            }, 120);
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-[#8C918D]"
        />
        {value ? (
          <button type="button" aria-label={t("search_clear")} className="grid h-11 w-11 place-items-center text-steel" onPointerDown={keepSearchFocus} onClick={() => { setValue(""); setOpen(false); inputRef.current?.focus(); }}>
            ×
          </button>
        ) : (
          <span className="grid h-11 w-11 place-items-center text-steel" aria-hidden>⌕</span>
        )}
      </div>
      {pinned && value.trim() && data.categories.length ? (
        <div className="pt-2" data-category-search-chips>
          <SearchCategoryChips categories={data.categories} onSelect={(slug) => go(`/c/${slug}`)} />
        </div>
      ) : null}
      {open && value.trim() && !pinned ? (
        <div id={listId} role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-[min(50vh,360px)] overflow-y-auto rounded-2xl border border-line bg-white py-2 shadow-[0_10px_26px_rgba(20,32,28,.12)]">
          {data.products.map((product, index) => {
            const discount = product.comparePaise && product.comparePaise > product.pricePaise;
            const outOfStock = product.inStock === false || product.qty === 0;
            return (
              <button key={product.id} type="button" role="option" aria-selected={active === index} onMouseEnter={() => setActive(index)} onClick={() => go(`/p/${product.slug}`)} className={`flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left ${active === index ? "bg-[#FDF0EC]" : ""} ${outOfStock ? "opacity-60" : ""}`}>
                {product.image ? (
                  <Image src={product.image} alt={product.title || t("product_fallback")} width={44} height={44} className="h-11 w-11 rounded-lg object-contain" />
                ) : (
                  <span className="grid h-11 w-11 place-items-center rounded-lg bg-paper text-xs font-medium text-navy">C</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{product.title}</span>
                  <span className="block truncate text-xs text-steel">{product.brand || product.categoryName}</span>
                </span>
                <span className="shrink-0 text-right">
                  {outOfStock ? <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-steel">{t("out_of_stock")}</span> : null}
                  <span className="block text-sm font-semibold">{formatInr(product.pricePaise)}</span>
                  {discount ? <span className="block text-xs text-[#9A9E9B] line-through">{formatInr(product.comparePaise || 0)}</span> : null}
                </span>
              </button>
            );
          })}
          {!data.products.length ? <p className="px-3 py-2 text-sm text-steel">{t("search_no_in", { name: categoryName, q: value.trim() })}</p> : null}
          <button type="button" role="option" aria-selected={active === options.length - 1} onMouseEnter={() => setActive(options.length - 1)} onClick={() => go(listingHref(path, query, { q: value.trim(), page: 1 }))} className={`mt-1 flex min-h-11 w-full items-center px-3 text-left text-sm font-medium text-coral-dk ${active === options.length - 1 ? "bg-[#FDF0EC]" : ""}`}>
            {t("search_see_cat", { name: categoryName, q: value.trim() })}
          </button>
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/components/language";

export function CategoryLiveCount({ initial }: { initial: number }) {
  const [count, setCount] = useState(initial);
  useEffect(() => {
    setCount(initial);
  }, [initial]);
  useEffect(() => {
    function onCount(event: Event) {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === "number") setCount(next);
    }
    window.addEventListener("conmart:category-count", onCount);
    return () => window.removeEventListener("conmart:category-count", onCount);
  }, []);
  const { t } = useLang();
  return <p className="mt-1 text-xs text-steel">{t("products_count", { n: count })}</p>;
}

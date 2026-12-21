"use client";

import { useEffect } from "react";
import { preloadSearchIndex } from "@/lib/search-index-client";

export function SearchIndexPreload({ citySlug }: { citySlug: string }) {
  useEffect(() => {
    void preloadSearchIndex(citySlug);
  }, [citySlug]);
  return null;
}

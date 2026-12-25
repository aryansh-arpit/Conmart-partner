"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export const MOBILE_SEARCH_MQ = "(max-width: 767px)";

type MobileSearchMode = "idle" | "global" | "category";

type MobileSearchContextValue = {
  mobile: boolean;
  mode: MobileSearchMode;
  setGlobalActive: (active: boolean) => void;
  setCategoryActive: (active: boolean) => void;
};

const MobileSearchContext = createContext<MobileSearchContextValue | null>(null);

export function useMobileViewport() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(MOBILE_SEARCH_MQ);
    const sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return mobile;
}

export function MobileSearchProvider({ children }: { children: ReactNode }) {
  const mobile = useMobileViewport();
  const [globalActive, setGlobalActiveState] = useState(false);
  const [categoryActive, setCategoryActiveState] = useState(false);
  const setGlobalActive = useCallback((active: boolean) => setGlobalActiveState(active), []);
  const setCategoryActive = useCallback((active: boolean) => setCategoryActiveState(active), []);
  const mode: MobileSearchMode = !mobile ? "idle" : categoryActive ? "category" : globalActive ? "global" : "idle";
  const value = useMemo(
    () => ({ mobile, mode, setGlobalActive, setCategoryActive }),
    [mobile, mode, setGlobalActive, setCategoryActive],
  );
  return <MobileSearchContext.Provider value={value}>{children}</MobileSearchContext.Provider>;
}

export function useMobileSearch() {
  return useContext(MobileSearchContext);
}

export function keepSearchFocus(event: { preventDefault: () => void }) {
  event.preventDefault();
}

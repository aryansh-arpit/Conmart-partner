import type { RiderProfile } from "@conmart/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";

type RiderSessionValue = {
  ready: boolean;
  rider: RiderProfile | null;
  refresh: () => Promise<void>;
  setRider: (rider: RiderProfile | null) => void;
  signOut: () => Promise<void>;
  fallback: boolean;
};

const RiderContext = createContext<RiderSessionValue | null>(null);

export function RiderProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [rider, setRider] = useState<RiderProfile | null>(null);
  const [fallback, setFallback] = useState(false);

  const refresh = useCallback(async () => {
    const next = await api.riderMe();
    setRider(next);
    setFallback(api.usingFallback());
  }, []);

  const signOut = useCallback(async () => {
    await api.riderLogout();
    setRider(null);
  }, []);

  useEffect(() => {
    let active = true;
    void refresh().finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [refresh]);

  const value = useMemo(() => ({ ready, rider, refresh, setRider, signOut, fallback }), [ready, rider, refresh, signOut, fallback]);
  return <RiderContext.Provider value={value}>{children}</RiderContext.Provider>;
}

export function useRider(): RiderSessionValue {
  const value = useContext(RiderContext);
  if (!value) throw new Error("Rider session is missing.");
  return value;
}

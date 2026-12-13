import {
  cityProfile,
  DEFAULT_CITY_SLUG,
  type Cart,
  type CityProfile,
  type Customer,
  type HealthResponse,
  type Serviceability,
} from "@conmart/shared";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";

const CITY_KEY = "conmart.customer.city";
const PIN_KEY = "conmart.customer.pin";

type SessionValue = {
  ready: boolean;
  city: CityProfile;
  setCity: (slug: string) => void;
  pin: Serviceability | null;
  checkPin: (code: string) => Promise<Serviceability>;
  customer: Customer | null;
  refreshCustomer: () => Promise<void>;
  signOut: () => Promise<void>;
  cart: Cart | null;
  refreshCart: () => Promise<void>;
  acceptOrders: boolean;
  orderMessage: string;
  fallback: boolean;
  health: HealthResponse | null;
};

const SessionContext = createContext<SessionValue | null>(null);

async function readStore(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeStore(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    // City choice still lives in memory when secure storage is unavailable.
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [city, setCityState] = useState<CityProfile>(cityProfile(DEFAULT_CITY_SLUG));
  const [pin, setPin] = useState<Serviceability | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [acceptOrders, setAcceptOrders] = useState(false);
  const [orderMessage, setOrderMessage] = useState("Orders are paused until Conmart turns ordering on.");
  const [fallback, setFallback] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const setCity = useCallback((slug: string) => {
    const next = cityProfile(slug);
    setCityState(next);
    void writeStore(CITY_KEY, next.slug);
  }, []);

  const refreshCart = useCallback(async () => {
    const next = await api.getCart();
    setCart(next);
    setFallback(api.usingFallback());
  }, []);

  const refreshCustomer = useCallback(async () => {
    const next = await api.currentCustomer();
    setCustomer(next);
    setFallback(api.usingFallback());
  }, []);

  const checkPin = useCallback(async (code: string) => {
    const result = await api.checkServiceability(code);
    setPin(result);
    setFallback(api.usingFallback());
    if (result.status === "ok" || result.status === "soon") {
      const next = cityProfile(result.citySlug);
      setCityState(next);
      void writeStore(CITY_KEY, next.slug);
    }
    void writeStore(PIN_KEY, result.code);
    return result;
  }, []);

  const signOut = useCallback(async () => {
    await api.logout();
    setCustomer(null);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const savedCity = await readStore(CITY_KEY);
      const savedPin = await readStore(PIN_KEY);
      if (!active) return;
      setCityState(cityProfile(savedCity || DEFAULT_CITY_SLUG));
      const [nextCustomer, nextCart, config, nextHealth, nextPin] = await Promise.all([
        api.currentCustomer(),
        api.getCart(),
        api.checkoutConfig(),
        api.health(),
        savedPin ? api.checkServiceability(savedPin) : Promise.resolve(null),
      ]);
      if (!active) return;
      setCustomer(nextCustomer);
      setCart(nextCart);
      setAcceptOrders(config.accept_orders);
      setOrderMessage(config.message);
      setHealth(nextHealth);
      setFallback(api.usingFallback());
      if (nextPin) {
        setPin(nextPin);
        if (nextPin.status === "ok" || nextPin.status === "soon") setCityState(cityProfile(nextPin.citySlug));
      }
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      ready,
      city,
      setCity,
      pin,
      checkPin,
      customer,
      refreshCustomer,
      signOut,
      cart,
      refreshCart,
      acceptOrders,
      orderMessage,
      fallback,
      health,
    }),
    [ready, city, setCity, pin, checkPin, customer, refreshCustomer, signOut, cart, refreshCart, acceptOrders, orderMessage, fallback, health],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Session is missing.");
  return value;
}

import {
  cityProfile,
  DEFAULT_CITY_SLUG,
  listCities,
  type CartPayload,
  type CityProfile,
  type Customer,
  type HealthResponse,
  type PinCheck,
} from "@conmart/shared";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";

const CITY_KEY = "conmart.customer.city";
const PIN_KEY = "conmart.customer.pin";

type SessionValue = {
  ready: boolean;
  city: CityProfile;
  setCity: (slug: string) => void;
  pin: PinCheck | null;
  checkPin: (code: string) => Promise<PinCheck>;
  customer: Customer | null;
  refreshCustomer: () => Promise<void>;
  signOut: () => Promise<void>;
  cart: CartPayload | null;
  refreshCart: () => Promise<void>;
  /** Optimistically replace the in-memory cart (e.g. before the server/mock answers). */
  setCartSnapshot: (next: CartPayload) => void;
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
  const [pin, setPin] = useState<PinCheck | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cart, setCart] = useState<CartPayload | null>(null);
  const [acceptOrders, setAcceptOrders] = useState(false);
  const [orderMessage, setOrderMessage] = useState("Orders are paused until Conmart turns ordering on.");
  const [fallback, setFallback] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const cityRef = useRef(city);
  cityRef.current = city;

  const applyCity = useCallback((slug: string) => {
    const next = cityProfile(slug);
    setCityState(next);
    void writeStore(CITY_KEY, next.slug);
  }, []);

  const setCartSnapshot = useCallback((next: CartPayload) => {
    setCart(next);
  }, []);

  const refreshCart = useCallback(async () => {
    const next = await api.cart(cityRef.current.slug);
    setCart(next);
    setAcceptOrders(next.acceptOrders);
    setFallback(api.usingFallback());
  }, []);

  const refreshCustomer = useCallback(async () => {
    const next = await api.currentCustomer();
    setCustomer(next);
    setFallback(api.usingFallback());
  }, []);

  const checkPin = useCallback(async (code: string) => {
    const result = await api.checkPincode(code);
    setPin(result);
    setAcceptOrders(result.acceptOrders);
    setFallback(api.usingFallback());
    if (result.status === "ok") applyCity(result.citySlug);
    if (result.status === "soon") {
      const match = listCities().find((item) => item.name === result.cityName);
      if (match) applyCity(match.slug);
    }
    void writeStore(PIN_KEY, result.code);
    return result;
  }, [applyCity]);

  const signOut = useCallback(async () => {
    await api.logout();
    setCustomer(null);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const savedCity = await readStore(CITY_KEY);
      const savedPin = await readStore(PIN_KEY);
      const initial = cityProfile(savedCity || DEFAULT_CITY_SLUG);
      if (!active) return;
      setCityState(initial);
      cityRef.current = initial;
      const [nextCustomer, nextCart, config, nextHealth, nextPin] = await Promise.all([
        api.currentCustomer(),
        api.cart(initial.slug),
        api.storeConfig(),
        api.health(),
        savedPin ? api.checkPincode(savedPin) : Promise.resolve(null),
      ]);
      if (!active) return;
      setCustomer(nextCustomer);
      setCart(nextCart);
      setAcceptOrders(config.acceptOrders);
      setOrderMessage(config.closedMessage);
      setHealth(nextHealth);
      setFallback(api.usingFallback());
      if (nextPin) {
        setPin(nextPin);
        if (nextPin.status === "ok") setCityState(cityProfile(nextPin.citySlug));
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
      setCity: applyCity,
      pin,
      checkPin,
      customer,
      refreshCustomer,
      signOut,
      cart,
      refreshCart,
      setCartSnapshot,
      acceptOrders,
      orderMessage,
      fallback,
      health,
    }),
    [ready, city, applyCity, pin, checkPin, customer, refreshCustomer, signOut, cart, refreshCart, setCartSnapshot, acceptOrders, orderMessage, fallback, health],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Session is missing.");
  return value;
}

"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { LiveOrderLite } from "./live-order-rank";

export type LiveOrdersSnapshot = {
  orders: LiveOrderLite[];
  pollSeconds: number;
  loaded: boolean;
};

const EMPTY: LiveOrdersSnapshot = { orders: [], pollSeconds: 25, loaded: false };

let snapshot: LiveOrdersSnapshot = EMPTY;
let listeners = new Set<() => void>();
let timer: number | null = null;
let inflight: Promise<void> | null = null;
let watching = false;
let loggedIn = false;

function emit() {
  for (const listener of listeners) listener();
}

function setSnapshot(next: LiveOrdersSnapshot) {
  snapshot = next;
  emit();
}

async function load() {
  if (!loggedIn) {
    setSnapshot({ orders: [], pollSeconds: 25, loaded: true });
    return;
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await fetch("/api/v1/me/orders/active", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) {
        if (response.status === 401) setSnapshot({ orders: [], pollSeconds: snapshot.pollSeconds, loaded: true });
        return;
      }
      const body = (await response.json()) as { ok?: boolean; data?: { orders?: LiveOrderLite[]; pollSeconds?: number } };
      if (!body.ok) return;
      const pollSeconds = Math.max(5, body.data?.pollSeconds || 25);
      setSnapshot({ orders: body.data?.orders || [], pollSeconds, loaded: true });
      schedule();
    } catch {
      /* keep the last good snapshot */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function schedule() {
  if (timer != null) window.clearInterval(timer);
  timer = null;
  if (!watching || !loggedIn) return;
  timer = window.setInterval(() => void load(), snapshot.pollSeconds * 1000);
}

export function watchLiveOrders(nextLoggedIn: boolean) {
  loggedIn = nextLoggedIn;
  watching = true;
  if (!loggedIn) {
    if (timer != null) window.clearInterval(timer);
    timer = null;
    setSnapshot({ orders: [], pollSeconds: 25, loaded: true });
    return;
  }
  void load();
  schedule();
}

export function subscribeLiveOrders(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLiveOrdersSnapshot() {
  return snapshot;
}

export function useLiveOrders(isLoggedIn: boolean) {
  const snap = useSyncExternalStore(subscribeLiveOrders, getLiveOrdersSnapshot, () => EMPTY);
  useEffect(() => {
    watchLiveOrders(isLoggedIn);
  }, [isLoggedIn]);
  return snap;
}

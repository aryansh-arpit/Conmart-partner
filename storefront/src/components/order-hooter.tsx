"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ackAlerts,
  applyAlertPoll,
  claimSoundTab,
  emptyHooterMemory,
  nextPollDelay,
  pruneHandled,
  silenceAlerts,
  type HooterMemory,
  type TabLock,
} from "@/lib/hooter-state";

export type HooterKind = "warehouse" | "desk" | "rider";

type AlertRow = {
  id: number;
  orderId: number;
  orderNumber: string;
  city: string;
  createdAt: string;
  isTest: boolean;
  active: boolean;
  itemCount: number;
  offerExpiresAt?: string | null;
};

type Payload = {
  ok: boolean;
  data?: {
    serverTime: string;
    cursor: { sinceId: number; since: string };
    bootstrap: boolean;
    alerts: AlertRow[];
  };
};

const SOUND: Record<HooterKind, string> = {
  warehouse: "/sounds/hooter_order.wav",
  desk: "/sounds/hooter_order.wav",
  rider: "/sounds/hooter_rider.wav",
};

const POLL_MS: Record<HooterKind, number> = {
  warehouse: 4000,
  desk: 4000,
  rider: 3000,
};

const SOUND_MS: Record<HooterKind, number> = {
  warehouse: 120_000,
  desk: 120_000,
  rider: 10 * 60_000,
};

function storageKey(kind: HooterKind, name: string) {
  return `conmart-hooter:${kind}:${name}`;
}

function readMemory(kind: HooterKind): HooterMemory {
  try {
    const raw = localStorage.getItem(storageKey(kind, "memory"));
    if (!raw) return emptyHooterMemory();
    const parsed = JSON.parse(raw) as HooterMemory;
    return {
      bootstrapped: Boolean(parsed.bootstrapped),
      seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds : [],
      silencedIds: Array.isArray(parsed.silencedIds) ? parsed.silencedIds : [],
      ackedIds: Array.isArray(parsed.ackedIds) ? parsed.ackedIds : [],
    };
  } catch {
    return emptyHooterMemory();
  }
}

function writeMemory(kind: HooterKind, memory: HooterMemory) {
  localStorage.setItem(storageKey(kind, "memory"), JSON.stringify(memory));
}

function readMute(kind: HooterKind): boolean {
  return localStorage.getItem(storageKey(kind, "mute")) === "1";
}

function tabId(): string {
  const key = "conmart-hooter:tab";
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  sessionStorage.setItem(key, id);
  return id;
}

export function OrderHooter({
  kind,
  pollUrl,
  openHref,
}: {
  kind: HooterKind;
  pollUrl: string;
  openHref: string;
}) {
  const router = useRouter();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const memoryRef = useRef<HooterMemory>(emptyHooterMemory());
  const cursorRef = useRef<{ sinceId: number; since: string } | null>(null);
  const soundingRef = useRef(false);
  const pendingPlay = useRef(false);
  const lockedRef = useRef(true);
  const mutedRef = useRef(false);
  const pollRef = useRef<() => Promise<void>>(async () => undefined);
  const unlockRef = useRef<(playTest: boolean) => Promise<boolean>>(async () => false);
  const stopTimer = useRef<number>(0);
  const titleRef = useRef("");
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const failuresRef = useRef(0);
  const stopped401 = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [bannerIds, setBannerIds] = useState<number[]>([]);
  const [sounding, setSounding] = useState(false);
  const [locked, setLocked] = useState(true);
  const [muted, setMuted] = useState(false);
  const [leader, setLeader] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const me = useMemo(() => (typeof window === "undefined" ? "ssr" : tabId()), []);

  const persist = useCallback(
    (memory: HooterMemory) => {
      memoryRef.current = memory;
      writeMemory(kind, memory);
      channelRef.current?.postMessage({ type: "memory", memory });
    },
    [kind],
  );

  const stopSound = useCallback(() => {
    soundingRef.current = false;
    setSounding(false);
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    if (stopTimer.current) window.clearTimeout(stopTimer.current);
    stopTimer.current = 0;
    if (titleRef.current) document.title = titleRef.current;
    void wakeRef.current?.release().catch(() => undefined);
    wakeRef.current = null;
    try {
      navigator.vibrate?.(0);
    } catch {
      /* ignore */
    }
  }, []);

  const unlockAudio = useCallback(async (playTest: boolean) => {
    const audio = audioRef.current;
    if (!audio) return false;
    try {
      if (!soundingRef.current) {
        audio.muted = true;
        await audio.play();
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
      }
      lockedRef.current = false;
      setLocked(false);
      localStorage.setItem(storageKey(kind, "unlocked"), "1");
      if (pendingPlay.current) {
        pendingPlay.current = false;
        void startSound();
      } else if (playTest && !soundingRef.current) {
        audio.loop = false;
        await audio.play();
        window.setTimeout(() => {
          if (!soundingRef.current) {
            audio.pause();
            audio.currentTime = 0;
            audio.loop = true;
          }
        }, 700);
      }
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return !lockedRef.current;
      lockedRef.current = true;
      setLocked(true);
      return false;
    }
  }, [kind]);

  const startSound = useCallback(async () => {
    if (mutedRef.current) return;
    if (lockedRef.current) {
      pendingPlay.current = true;
      return;
    }
    const lockRaw = localStorage.getItem(storageKey(kind, "tab-lock"));
    let lock: TabLock | null = null;
    try {
      lock = lockRaw ? (JSON.parse(lockRaw) as TabLock) : null;
    } catch {
      lock = null;
    }
    const claimed = claimSoundTab(lock, me, Date.now());
    localStorage.setItem(storageKey(kind, "tab-lock"), JSON.stringify(claimed.lock));
    setLeader(claimed.leader);
    if (!claimed.leader) return;
    const audio = audioRef.current;
    if (!audio) return;
    try {
      audio.loop = true;
      audio.muted = false;
      await audio.play();
      soundingRef.current = true;
      setSounding(true);
      setLocked(false);
      if (!titleRef.current) titleRef.current = document.title;
      document.title = kind === "rider" ? "Naya job · Rider" : "Naya order · Hooter";
      if (kind === "rider") {
        try {
          navigator.vibrate?.([500, 180, 500, 180, 800]);
        } catch {
          /* ignore */
        }
      }
      if (document.hidden && Notification.permission === "granted") {
        try {
          new Notification(kind === "rider" ? "Naya delivery job" : "Naya order aaya", {
            body: "Hooter baj raha hai. App kholo.",
            tag: `conmart-hooter-${kind}`,
          });
        } catch {
          /* ignore */
        }
      }
      try {
        wakeRef.current = (await navigator.wakeLock?.request("screen")) || null;
      } catch {
        wakeRef.current = null;
      }
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
      stopTimer.current = window.setTimeout(() => {
        persist(silenceAlerts(memoryRef.current, bannerIds));
        stopSound();
      }, SOUND_MS[kind]);
    } catch {
      setLocked(true);
      soundingRef.current = false;
      setSounding(false);
    }
  }, [bannerIds, kind, locked, me, muted, persist, stopSound]);

  const activeKey = useRef("");
  const poll = useCallback(async () => {
    if (stopped401.current) return;
    const cursor = cursorRef.current;
    const url = new URL(pollUrl, window.location.origin);
    if (cursor) {
      url.searchParams.set("sinceId", String(cursor.sinceId));
      url.searchParams.set("since", cursor.since);
    }
    let response: Response;
    try {
      response = await fetch(url.toString(), { cache: "no-store", credentials: "same-origin" });
    } catch {
      failuresRef.current += 1;
      return;
    }
    if (response.status === 401) {
      stopped401.current = true;
      stopSound();
      return;
    }
    if (!response.ok) {
      failuresRef.current += 1;
      return;
    }
    failuresRef.current = 0;
    const json = (await response.json()) as Payload;
    if (!json.ok || !json.data) return;
    cursorRef.current = json.data.cursor;
    const incoming = json.data.alerts || [];
    setAlerts(incoming);
    const applied = applyAlertPoll(memoryRef.current, incoming);
    persist(pruneHandled(applied.memory, applied.activeIds));
    setBannerIds(applied.bannerIds);
    const live = applied.activeIds.filter((id) => !memoryRef.current.silencedIds.includes(id));
    if (applied.play) void startSound();
    else if (soundingRef.current && live.length === 0) stopSound();
    const nextKey = applied.activeIds.join(",");
    if (activeKey.current && activeKey.current !== nextKey) router.refresh();
    activeKey.current = nextKey;
  }, [kind, persist, pollUrl, router, startSound, stopSound]);
  pollRef.current = poll;
  unlockRef.current = unlockAudio;

  useEffect(() => {
    memoryRef.current = readMemory(kind);
    mutedRef.current = readMute(kind);
    setMuted(mutedRef.current);
    lockedRef.current = true;
    setLocked(true);
    const audio = new Audio(SOUND[kind]);
    audio.preload = "auto";
    audio.loop = true;
    audioRef.current = audio;
    if (localStorage.getItem(storageKey(kind, "unlocked")) === "1") {
      audio.muted = true;
      void audio.play().then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
        lockedRef.current = false;
        setLocked(false);
      }).catch(() => {
        lockedRef.current = true;
        setLocked(true);
      });
    }
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(`conmart-hooter-${kind}`) : null;
    channelRef.current = channel;
    channel?.addEventListener("message", (event: MessageEvent<{ type: string; memory?: HooterMemory }>) => {
      if (event.data?.type === "memory" && event.data.memory) {
        memoryRef.current = event.data.memory;
      }
      if (event.data?.type === "silence") stopSound();
    });
    const unlockOnce = () => {
      void unlockRef.current(false);
    };
    window.addEventListener("pointerdown", unlockOnce, { once: true });
    window.addEventListener("keydown", unlockOnce, { once: true });
    let timer = 0;
    const loop = async () => {
      if (stopped401.current) return;
      if (!navigator.onLine) {
        failuresRef.current += 1;
      } else {
        await pollRef.current();
      }
      const delay = nextPollDelay(failuresRef.current, POLL_MS[kind]);
      timer = window.setTimeout(() => void loop(), delay);
    };
    void loop();
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const beat = window.setInterval(() => {
      if (!soundingRef.current) return;
      const claimed = claimSoundTab(
        (() => {
          try {
            return JSON.parse(localStorage.getItem(storageKey(kind, "tab-lock")) || "null") as TabLock | null;
          } catch {
            return null;
          }
        })(),
        me,
        Date.now(),
      );
      localStorage.setItem(storageKey(kind, "tab-lock"), JSON.stringify(claimed.lock));
      setLeader(claimed.leader);
      if (!claimed.leader) stopSound();
    }, 1500);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(clock);
      window.clearInterval(beat);
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
      channel?.close();
      stopSound();
    };
  }, [kind, me, stopSound]);

  const visible = alerts.filter((alert) => bannerIds.includes(alert.id) && alert.active);
  useEffect(() => {
    const previous = document.body.style.paddingTop;
    document.body.style.paddingTop = visible.length ? "220px" : previous;
    return () => {
      document.body.style.paddingTop = previous;
    };
  }, [visible.length]);
  const soundLabel = locked ? "Hooter band hai" : muted ? "Hooter mute hai" : sounding && leader ? "Hooter chal raha hai" : "Hooter taiyaar hai";

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[80] flex flex-col items-stretch gap-2 p-2" data-hooter={sounding ? "sounding" : locked ? "locked" : "ready"} data-hooter-kind={kind}>
      <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl border border-black/10 bg-white/95 px-3 py-2 text-sm shadow">
        <span className="font-semibold">{soundLabel}</span>
        {locked ? (
          <button type="button" className="h-11 rounded-xl bg-coral px-3 font-semibold text-white" onClick={() => void unlockAudio(true)}>
            Hooter chalu karein
          </button>
        ) : null}
        <button
          type="button"
          className="h-11 rounded-xl border border-line px-3 font-semibold"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            localStorage.setItem(storageKey(kind, "mute"), next ? "1" : "0");
            mutedRef.current = next;
            if (next) stopSound();
          }}
        >
          {muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" className="h-11 rounded-xl border border-line px-3 font-semibold" onClick={() => void unlockAudio(true)}>
          Test
        </button>
        {typeof Notification !== "undefined" && Notification.permission === "default" ? (
          <button type="button" className="h-11 rounded-xl border border-line px-3 font-semibold" onClick={() => void Notification.requestPermission()}>
            Notice on
          </button>
        ) : null}
      </div>
      {visible.length ? (
        <div className="pointer-events-auto mx-auto w-full max-w-3xl rounded-2xl border-4 border-[#9d2c1a] bg-[#fff1ee] p-3 shadow-lg" data-hooter-banner="1">
          <p className="text-lg font-extrabold">{kind === "rider" ? "Naya job assign hua" : "Naya order aaya"}</p>
          <ul className="mt-2 space-y-2">
            {visible.map((alert) => {
              const remain = alert.offerExpiresAt ? Math.max(0, Math.ceil((Date.parse(alert.offerExpiresAt) - now) / 1000)) : null;
              return (
                <li key={alert.id} className="rounded-xl bg-white p-3">
                  <p className="text-xl font-extrabold">
                    {alert.orderNumber}
                    {alert.isTest ? <span className="ml-2 rounded bg-black px-2 py-0.5 text-sm text-white">TEST</span> : null}
                    <span className="ml-2 text-base font-semibold">{alert.itemCount} item</span>
                  </p>
                  <p className="text-sm">{alert.city}</p>
                  {remain != null ? <p className="text-base font-bold">Offer {remain}s</p> : null}
                  <a
                    className="mt-2 inline-flex h-12 items-center rounded-xl bg-navy px-4 font-semibold text-white"
                    href={openHref}
                    onClick={() => {
                      persist(silenceAlerts(memoryRef.current, [alert.id]));
                      stopSound();
                    }}
                  >
                    Order kholo
                  </a>
                </li>
              );
            })}
          </ul>
          {sounding ? (
            <button
              type="button"
              className="mt-3 h-16 w-full rounded-2xl bg-[#9d2c1a] text-2xl font-extrabold text-white"
              onClick={() => {
                persist(silenceAlerts(memoryRef.current, visible.map((alert) => alert.id)));
                channelRef.current?.postMessage({ type: "silence" });
                stopSound();
              }}
            >
              Awaaz band karein
            </button>
          ) : (
            <button
              type="button"
              className="mt-3 h-12 w-full rounded-xl border border-line font-semibold"
              onClick={() => persist(ackAlerts(memoryRef.current, visible.map((alert) => alert.id)))}
            >
              Theek hai
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

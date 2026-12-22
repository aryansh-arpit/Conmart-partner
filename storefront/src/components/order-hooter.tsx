"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ackAlerts,
  activeAlertKey,
  applyAlertPoll,
  claimSoundTab,
  emptyHooterMemory,
  nextPollDelay,
  pruneHandled,
  shouldRefreshActiveAlerts,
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

const BANNER_PREVIEW = 3;

export const HOOTER_TEXT = {
  locked: "Hooter band hai",
  muted: "Hooter mute hai",
  sounding: "Hooter chal raha hai",
  ready: "Hooter taiyaar hai",
  unlock: "Hooter chalu karein",
  on: "Hooter on",
  off: "Hooter off",
  mute: "Mute",
  unmute: "Unmute",
  test: "Test",
  notice: "Notice on",
  menu: "Aur",
  newOrder: "Naya order aaya",
  newJob: "Naya job assign hua",
  item: "item",
  offer: "Offer",
  open: "Order kholo",
  stop: "Awaaz band karein",
  ack: "Theek hai",
  more: "aur order",
  testTag: "TEST",
  titleOrder: "Naya order · Hooter",
  titleJob: "Naya job · Rider",
  noticeOrder: "Naya order aaya",
  noticeJob: "Naya delivery job",
  noticeBody: "Hooter baj raha hai. App kholo.",
  cancelled: "Order cancel ho gaya",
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

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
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
  const lockedRef = useRef(true);
  const mutedRef = useRef(false);
  const ringIdsRef = useRef<number[]>([]);
  const unlockPromise = useRef<Promise<boolean> | null>(null);
  const unlockWantsTest = useRef(false);
  const pollRef = useRef<() => Promise<void>>(async () => undefined);
  const stopTimer = useRef<number>(0);
  const titleRef = useRef("");
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const failuresRef = useRef(0);
  const stopped401 = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const activeKey = useRef<string | null>(null);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [bannerIds, setBannerIds] = useState<number[]>([]);
  const [sounding, setSounding] = useState(false);
  const [locked, setLocked] = useState(true);
  const [muted, setMuted] = useState(false);
  const [leader, setLeader] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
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
      audio.loop = true;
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

  const startSound = useCallback(async () => {
    if (mutedRef.current || lockedRef.current) return;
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
      if (audio.paused) await audio.play();
      soundingRef.current = true;
      setSounding(true);
      lockedRef.current = false;
      setLocked(false);
      if (!titleRef.current) titleRef.current = document.title;
      document.title = kind === "rider" ? HOOTER_TEXT.titleJob : HOOTER_TEXT.titleOrder;
      if (kind === "rider") {
        try {
          navigator.vibrate?.([500, 180, 500, 180, 800]);
        } catch {
          /* ignore */
        }
      }
      if (document.hidden && Notification.permission === "granted") {
        try {
          new Notification(kind === "rider" ? HOOTER_TEXT.noticeJob : HOOTER_TEXT.noticeOrder, {
            body: HOOTER_TEXT.noticeBody,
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
        persist(silenceAlerts(memoryRef.current, ringIdsRef.current));
        stopSound();
      }, SOUND_MS[kind]);
    } catch (error) {
      if (isAbort(error) && soundingRef.current) return;
      soundingRef.current = false;
      setSounding(false);
    }
  }, [kind, me, persist, stopSound]);

  const unlockAudio = useCallback(
    async (playTest: boolean) => {
      if (playTest) unlockWantsTest.current = true;
      if (unlockPromise.current) return unlockPromise.current;
      const run = (async () => {
        const audio = audioRef.current;
        if (!audio) return false;
        try {
          audio.muted = true;
          await audio.play();
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
          lockedRef.current = false;
          setLocked(false);
          localStorage.setItem(storageKey(kind, "unlocked"), "1");
          const live = ringIdsRef.current.filter((id) => !memoryRef.current.silencedIds.includes(id));
          const playTestNow = unlockWantsTest.current;
          unlockWantsTest.current = false;
          if (live.length && !mutedRef.current) {
            await startSound();
          } else if (playTestNow) {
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
          if (isAbort(error) && !lockedRef.current) return true;
          lockedRef.current = true;
          setLocked(true);
          return false;
        }
      })();
      unlockPromise.current = run.finally(() => {
        unlockPromise.current = null;
      });
      return unlockPromise.current;
    },
    [kind, startSound],
  );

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
    const applied = applyAlertPoll(memoryRef.current, incoming, { rider: kind === "rider", now: Date.now() });
    persist(pruneHandled(applied.memory, applied.activeIds));
    setBannerIds(applied.bannerIds);
    ringIdsRef.current = applied.ringIds;
    if (applied.play && !lockedRef.current) void startSound();
    else if (soundingRef.current && applied.ringIds.length === 0) stopSound();
    const nextKey = activeAlertKey(applied.activeIds);
    if (shouldRefreshActiveAlerts(activeKey.current, nextKey)) router.refresh();
    activeKey.current = nextKey;
  }, [kind, persist, pollUrl, router, startSound, stopSound]);
  pollRef.current = poll;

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
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(`conmart-hooter-${kind}`) : null;
    channelRef.current = channel;
    channel?.addEventListener("message", (event: MessageEvent<{ type: string; memory?: HooterMemory }>) => {
      if (event.data?.type === "memory" && event.data.memory) memoryRef.current = event.data.memory;
      if (event.data?.type === "silence") stopSound();
    });
    const unlockOnce = () => {
      void unlockAudio(false);
    };
    window.addEventListener("pointerdown", unlockOnce, { once: true });
    window.addEventListener("keydown", unlockOnce, { once: true });
    let timer = 0;
    const loop = async () => {
      if (stopped401.current) return;
      if (!navigator.onLine) failuresRef.current += 1;
      else await pollRef.current();
      timer = window.setTimeout(() => void loop(), nextPollDelay(failuresRef.current, POLL_MS[kind]));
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
  }, [kind, me, stopSound, unlockAudio]);

  const visible = alerts
    .filter((alert) => bannerIds.includes(alert.id) && alert.active)
    .slice()
    .sort((a, b) => b.id - a.id);
  const preview = visible.slice(0, BANNER_PREVIEW);
  const extra = Math.max(0, visible.length - preview.length);
  const soundLabel = locked ? HOOTER_TEXT.locked : muted ? HOOTER_TEXT.muted : sounding && leader ? HOOTER_TEXT.sounding : HOOTER_TEXT.ready;
  const powerLabel = locked ? HOOTER_TEXT.unlock : muted ? HOOTER_TEXT.on : HOOTER_TEXT.off;

  return (
    <div
      className="relative z-30 flex flex-col items-stretch gap-2 px-2 py-2"
      data-hooter={sounding ? "sounding" : locked ? "locked" : "ready"}
      data-hooter-kind={kind}
    >
      <div className="relative mx-auto flex w-full max-w-3xl items-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm shadow-sm">
        <span className="min-w-0 flex-1 truncate font-medium text-ink" data-hooter-label="1">
          {soundLabel}
        </span>
        <button
          type="button"
          className="h-11 shrink-0 rounded-xl bg-navy px-3 font-medium text-white"
          data-hooter-unlock={locked ? "1" : undefined}
          data-hooter-power="1"
          onClick={() => {
            if (locked) {
              void unlockAudio(true);
              return;
            }
            const next = !muted;
            setMuted(next);
            localStorage.setItem(storageKey(kind, "mute"), next ? "1" : "0");
            mutedRef.current = next;
            if (next) stopSound();
            else if (ringIdsRef.current.length) void startSound();
          }}
        >
          {powerLabel}
        </button>
        <button
          type="button"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card font-medium text-ink"
          aria-expanded={menuOpen}
          aria-label={HOOTER_TEXT.menu}
          data-hooter-menu="1"
          onClick={() => setMenuOpen((open) => !open)}
        >
          ···
        </button>
        {menuOpen ? (
          <div className="absolute right-2 top-full z-10 mt-1 flex min-w-36 flex-col gap-1 rounded-xl border border-line bg-card p-2 shadow-sm" data-hooter-menu-panel="1">
            <button type="button" className="h-11 rounded-lg px-3 text-left font-medium text-ink" onClick={() => void unlockAudio(true)}>
              {HOOTER_TEXT.test}
            </button>
            {typeof Notification !== "undefined" && Notification.permission === "default" ? (
              <button type="button" className="h-11 rounded-lg px-3 text-left font-medium text-ink" onClick={() => void Notification.requestPermission()}>
                {HOOTER_TEXT.notice}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {visible.length ? (
        <div
          className="mx-auto flex max-h-[min(62dvh,28rem)] w-full max-w-3xl flex-col rounded-xl border border-line border-l-4 border-l-coral bg-card p-3 shadow-sm"
          data-hooter-banner="1"
        >
          <p className="shrink-0 text-base font-semibold text-ink">{kind === "rider" ? HOOTER_TEXT.newJob : HOOTER_TEXT.newOrder}</p>
          <ul className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto" data-hooter-list="1">
            {preview.map((alert) => {
              const remain = alert.offerExpiresAt ? Math.max(0, Math.ceil((Date.parse(alert.offerExpiresAt) - now) / 1000)) : null;
              return (
                <li key={alert.id} className="rounded-xl border border-line bg-paper p-3">
                  <p className="font-semibold text-ink">
                    {alert.orderNumber}
                    {alert.isTest ? (
                      <span className="ml-2 inline-flex rounded border border-line bg-card px-1.5 py-0.5 align-middle text-[11px] font-medium text-steel">
                        {HOOTER_TEXT.testTag}
                      </span>
                    ) : null}
                    <span className="ml-2 text-sm font-normal text-steel">
                      {alert.itemCount} {HOOTER_TEXT.item}
                    </span>
                  </p>
                  <p className="text-sm font-normal text-steel">{alert.city}</p>
                  {remain != null ? (
                    <p className="text-sm font-medium text-ink">
                      {HOOTER_TEXT.offer} {remain}s
                    </p>
                  ) : null}
                  <a
                    className="mt-2 inline-flex h-11 items-center rounded-xl bg-navy px-4 font-medium text-white"
                    href={openHref}
                    onClick={() => {
                      persist(silenceAlerts(memoryRef.current, [alert.id]));
                      stopSound();
                    }}
                  >
                    {HOOTER_TEXT.open}
                  </a>
                </li>
              );
            })}
          </ul>
          {extra ? (
            <p className="mt-2 shrink-0 text-sm font-normal text-steel" data-hooter-more="1">
              +{extra} {HOOTER_TEXT.more}
            </p>
          ) : null}
          {sounding ? (
            <button
              type="button"
              data-hooter-stop="1"
              className="mt-3 h-11 w-full shrink-0 rounded-xl border border-line bg-card font-medium text-ink"
              onClick={() => {
                persist(silenceAlerts(memoryRef.current, visible.map((alert) => alert.id)));
                channelRef.current?.postMessage({ type: "silence" });
                stopSound();
              }}
            >
              {HOOTER_TEXT.stop}
            </button>
          ) : (
            <button
              type="button"
              className="mt-3 h-11 w-full shrink-0 rounded-xl border border-line bg-card font-medium text-ink"
              onClick={() => persist(ackAlerts(memoryRef.current, visible.map((alert) => alert.id)))}
            >
              {HOOTER_TEXT.ack}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

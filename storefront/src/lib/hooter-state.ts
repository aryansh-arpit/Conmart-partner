export type HooterAlert = {
  id: number;
  active: boolean;
  createdAt?: string;
  kind?: string;
  ringAt?: string;
  ringEveryMinutes?: number;
};

export const UNASSIGNED_RING_PULSE_MS = 60 * 1000;

export type HooterMemory = {
  bootstrapped: boolean;
  seenIds: number[];
  silencedIds: number[];
  ackedIds: number[];
};

export const RING_WINDOW_MS = 10 * 60 * 1000;

export function emptyHooterMemory(): HooterMemory {
  return { bootstrapped: false, seenIds: [], silencedIds: [], ackedIds: [] };
}

function uniq(ids: number[]): number[] {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
}

export function alertShouldRing(
  alert: HooterAlert,
  opts: { now: number; rider: boolean; silenced: Set<number> },
): boolean {
  if (!alert.active || opts.silenced.has(alert.id)) return false;
  if (opts.rider) return true;
  if (alert.kind === "unassigned") {
    const anchor = Date.parse(alert.ringAt || alert.createdAt || "");
    if (!Number.isFinite(anchor)) return false;
    const age = opts.now - anchor;
    if (age < 0) return true;
    if (age <= RING_WINDOW_MS) return true;
    const everyMin = Number(alert.ringEveryMinutes);
    const period = (Number.isFinite(everyMin) && everyMin > 0 ? everyMin : 10) * 60 * 1000;
    return age % period < UNASSIGNED_RING_PULSE_MS;
  }
  const created = Date.parse(alert.createdAt || "");
  if (!Number.isFinite(created)) return false;
  return opts.now - created <= RING_WINDOW_MS;
}

export function applyAlertPoll(
  memory: HooterMemory,
  alerts: HooterAlert[],
  opts: { now?: number; rider?: boolean } = {},
): { memory: HooterMemory; freshIds: number[]; activeIds: number[]; bannerIds: number[]; play: boolean; ringIds: number[] } {
  const now = opts.now ?? Date.now();
  const rider = Boolean(opts.rider);
  const activeIds = uniq(alerts.filter((alert) => alert.active).map((alert) => alert.id));
  const known = new Set(memory.seenIds);
  const acked = new Set(memory.ackedIds);
  const silenced = new Set(memory.silencedIds);
  const ringIds = alerts.filter((alert) => alertShouldRing(alert, { now, rider, silenced })).map((alert) => alert.id);
  const seenIds = uniq([...memory.seenIds, ...alerts.map((alert) => alert.id), ...activeIds]);
  const freshIds = memory.bootstrapped ? activeIds.filter((id) => !known.has(id)) : [];
  return {
    memory: { ...memory, bootstrapped: true, seenIds },
    freshIds,
    activeIds,
    bannerIds: activeIds.filter((id) => !acked.has(id)),
    play: ringIds.length > 0,
    ringIds: uniq(ringIds),
  };
}

export function silenceAlerts(memory: HooterMemory, ids: number[]): HooterMemory {
  return { ...memory, silencedIds: uniq([...memory.silencedIds, ...ids]), seenIds: uniq([...memory.seenIds, ...ids]) };
}

export function ackAlerts(memory: HooterMemory, ids: number[]): HooterMemory {
  return {
    ...memory,
    ackedIds: uniq([...memory.ackedIds, ...ids]),
    silencedIds: uniq([...memory.silencedIds, ...ids]),
    seenIds: uniq([...memory.seenIds, ...ids]),
  };
}

export function pruneHandled(memory: HooterMemory, activeIds: number[]): HooterMemory {
  const active = new Set(activeIds);
  return {
    ...memory,
    silencedIds: memory.silencedIds.filter((id) => active.has(id)),
    ackedIds: memory.ackedIds.filter((id) => active.has(id)),
  };
}

export type TabLock = { tabId: string; until: number };

export function claimSoundTab(lock: TabLock | null, tabId: string, now: number, ttlMs = 4000): { lock: TabLock; leader: boolean } {
  if (!lock || lock.until <= now || lock.tabId === tabId) {
    return { lock: { tabId, until: now + ttlMs }, leader: true };
  }
  return { lock, leader: false };
}

export function nextPollDelay(failures: number, baseMs: number): number {
  if (failures <= 0) return baseMs;
  return Math.min(30_000, baseMs * 2 ** Math.min(failures, 4));
}

export function activeAlertKey(ids: number[]): string {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b).join(",");
}

/** Refresh the server-rendered order list when the active alert set changes, including the first poll. */
export function shouldRefreshActiveAlerts(previousKey: string | null, nextKey: string): boolean {
  if (previousKey === null) return nextKey !== "";
  return previousKey !== nextKey;
}

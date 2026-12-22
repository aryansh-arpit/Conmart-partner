export type HooterAlert = {
  id: number;
  active: boolean;
};

export type HooterMemory = {
  bootstrapped: boolean;
  seenIds: number[];
  silencedIds: number[];
  ackedIds: number[];
};

export function emptyHooterMemory(): HooterMemory {
  return { bootstrapped: false, seenIds: [], silencedIds: [], ackedIds: [] };
}

function uniq(ids: number[]): number[] {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
}

export function applyAlertPoll(
  memory: HooterMemory,
  alerts: HooterAlert[],
): { memory: HooterMemory; freshIds: number[]; activeIds: number[]; bannerIds: number[]; play: boolean } {
  const activeIds = uniq(alerts.filter((alert) => alert.active).map((alert) => alert.id));
  const known = new Set(memory.seenIds);
  const acked = new Set(memory.ackedIds);
  if (!memory.bootstrapped) {
    const seenIds = uniq([...memory.seenIds, ...alerts.map((alert) => alert.id), ...activeIds]);
    return {
      memory: { ...memory, bootstrapped: true, seenIds },
      freshIds: [],
      activeIds,
      bannerIds: activeIds.filter((id) => !acked.has(id)),
      play: false,
    };
  }
  const freshIds = activeIds.filter((id) => !known.has(id));
  const seenIds = uniq([...memory.seenIds, ...alerts.map((alert) => alert.id), ...activeIds]);
  const silenced = new Set(memory.silencedIds);
  return {
    memory: { ...memory, bootstrapped: true, seenIds },
    freshIds,
    activeIds,
    bannerIds: activeIds.filter((id) => !acked.has(id)),
    play: freshIds.some((id) => !silenced.has(id)),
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

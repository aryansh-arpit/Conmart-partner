import { getSqlite } from "./db";
import { sweepLateFeeWaivers } from "./late-fee-waiver";

const SWEEP_MS = 60_000;
const LOCK_KEY = "late_fee_waiver_lock";
const LOCK_MS = 55_000;

type SweepState = {
  timer: ReturnType<typeof setInterval> | null;
  running: boolean;
};

const globalForSweep = globalThis as unknown as { conmartLateFeeSweep?: SweepState };

function inTestRuntime(): boolean {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.npm_lifecycle_event === "test") return true;
  return process.argv.some((arg) => arg === "--test" || arg.includes(".test."));
}

function inBuildRuntime(): boolean {
  const phase = process.env.NEXT_PHASE || "";
  return phase === "phase-production-build" || phase === "phase-development-build";
}

function acquireLock(): boolean {
  const sqlite = getSqlite();
  const now = Date.now();
  try {
    sqlite.exec("BEGIN IMMEDIATE");
    const row = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get(LOCK_KEY) as { value: string } | undefined;
    const until = row?.value ? Number(row.value) : 0;
    if (Number.isFinite(until) && until > now) {
      sqlite.exec("COMMIT");
      return false;
    }
    sqlite.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(LOCK_KEY, String(now + LOCK_MS));
    sqlite.exec("COMMIT");
    return true;
  } catch {
    try {
      sqlite.exec("ROLLBACK");
    } catch {
      /* already closed */
    }
    return false;
  }
}

function releaseLock(): void {
  try {
    getSqlite().prepare("DELETE FROM settings WHERE key = ?").run(LOCK_KEY);
  } catch {
    /* next run can expire the lock */
  }
}

/** One late-fee pass. The settings lock keeps a single runner across processes. */
export function runLateFeeWaiverTick(now = Date.now()): number {
  if (!acquireLock()) return 0;
  try {
    return sweepLateFeeWaivers(now);
  } finally {
    releaseLock();
  }
}

export function startLateFeeWaiverTimer(options?: { force?: boolean; intervalMs?: number }): boolean {
  if (!options?.force) {
    if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") return false;
    if (inBuildRuntime() || inTestRuntime()) return false;
  }
  if (globalForSweep.conmartLateFeeSweep?.timer) return false;

  const state: SweepState = { timer: null, running: false };
  globalForSweep.conmartLateFeeSweep = state;

  const tick = () => {
    if (state.running) return;
    state.running = true;
    try {
      runLateFeeWaiverTick();
    } catch (error) {
      console.error("late fee sweep", error instanceof Error ? error.message : "error");
    } finally {
      state.running = false;
    }
  };

  tick();
  const intervalMs = options?.intervalMs && options.intervalMs >= 50 ? options.intervalMs : SWEEP_MS;
  state.timer = setInterval(tick, intervalMs);
  state.timer.unref();
  return true;
}

export function stopLateFeeWaiverTimer(): void {
  const state = globalForSweep.conmartLateFeeSweep;
  if (!state?.timer) return;
  clearInterval(state.timer);
  state.timer = null;
  state.running = false;
}

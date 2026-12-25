import { releaseSlaLock, runSlaTick } from "./engine";

const SLA_MS = 60_000;

type SweepState = {
  timer: ReturnType<typeof setInterval> | null;
  running: boolean;
};

const globalForSla = globalThis as unknown as { conmartSlaSweep?: SweepState };

function inTestRuntime(): boolean {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.npm_lifecycle_event === "test") return true;
  return process.argv.some((arg) => arg === "--test" || arg.includes(".test."));
}

function inBuildRuntime(): boolean {
  const phase = process.env.NEXT_PHASE || "";
  return phase === "phase-production-build" || phase === "phase-development-build";
}

export function startSlaAlertTimer(options?: { force?: boolean; intervalMs?: number }): boolean {
  if (!options?.force) {
    if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") return false;
    if (inBuildRuntime() || inTestRuntime()) return false;
  }
  if (globalForSla.conmartSlaSweep?.timer) return false;

  const state: SweepState = { timer: null, running: false };
  globalForSla.conmartSlaSweep = state;

  const tick = () => {
    if (state.running) return;
    state.running = true;
    void runSlaTick({ holder: slaSchedulerHolder() })
      .catch((error) => {
        console.error("sla sweep", error instanceof Error ? error.message : "error");
      })
      .finally(() => {
        state.running = false;
      });
  };

  tick();
  const intervalMs = options?.intervalMs && options.intervalMs >= 50 ? options.intervalMs : SLA_MS;
  state.timer = setInterval(tick, intervalMs);
  state.timer.unref();
  return true;
}

export function slaAlertTimerStarted(): boolean {
  return Boolean(globalForSla.conmartSlaSweep?.timer);
}

export function stopSlaAlertTimer(): void {
  const state = globalForSla.conmartSlaSweep;
  if (!state?.timer) return;
  clearInterval(state.timer);
  state.timer = null;
  state.running = false;
}

export function slaSchedulerHolder(): string {
  return `pid-${process.pid}`;
}

let shutdownHooked = false;

/** Clear the SLA timer and release the DB lock so systemd can stop the process promptly. */
export function installSlaShutdownHooks(): void {
  if (shutdownHooked) return;
  shutdownHooked = true;
  const stop = () => {
    stopSlaAlertTimer();
    try {
      releaseSlaLock(slaSchedulerHolder());
    } catch (error) {
      console.error("sla shutdown", error instanceof Error ? error.message : "error");
    }
    process.exit(0);
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

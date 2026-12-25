import { sweepExpiredOffers } from "./delivery";
import { sweepUnassignedStaffHooters } from "./fcm-hooter";
import { sweepExpiredRazorpayOrders } from "./payment-expiry";
import { sweepTaskOffers } from "./phase23-data";
import { runRetentionJob } from "./retention";

const SWEEP_MS = 12_000;

type SweepState = {
  timer: ReturnType<typeof setInterval> | null;
  running: boolean;
};

const globalForSweep = globalThis as unknown as { conmartOfferSweep?: SweepState };

function inTestRuntime(): boolean {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.npm_lifecycle_event === "test") return true;
  return process.argv.some((arg) => arg === "--test" || arg.includes(".test."));
}

function inBuildRuntime(): boolean {
  const phase = process.env.NEXT_PHASE || "";
  return phase === "phase-production-build" || phase === "phase-development-build";
}

/** One sweep of expired rider offers and expired task offers. Safe to call from the timer or a request. */
export function runOfferSweepTick(): void {
  sweepExpiredOffers();
  sweepTaskOffers();
  sweepUnassignedStaffHooters();
  sweepExpiredRazorpayOrders();
  runRetentionJob();
}

/**
 * Start the process-wide offer timeout timer.
 * No-ops during `next build`, the edge runtime, and tests. A globalThis guard
 * keeps a single timer even if this module is evaluated more than once.
 */
export function startOfferSweepTimer(options?: { force?: boolean; intervalMs?: number }): boolean {
  if (!options?.force) {
    if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") return false;
    if (inBuildRuntime() || inTestRuntime()) return false;
  }
  if (globalForSweep.conmartOfferSweep?.timer) return false;

  const state: SweepState = { timer: null, running: false };
  globalForSweep.conmartOfferSweep = state;

  const tick = () => {
    if (state.running) return;
    state.running = true;
    try {
      runOfferSweepTick();
    } catch (error) {
      console.error("offer sweep", error instanceof Error ? error.message : "error");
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

export function offerSweepTimerStarted(): boolean {
  return Boolean(globalForSweep.conmartOfferSweep?.timer);
}

export function stopOfferSweepTimer(): void {
  const state = globalForSweep.conmartOfferSweep;
  if (!state?.timer) return;
  clearInterval(state.timer);
  state.timer = null;
  state.running = false;
}

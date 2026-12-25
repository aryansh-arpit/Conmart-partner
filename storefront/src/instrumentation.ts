export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { bootstrap } = await import("./lib/bootstrap");
  bootstrap();
  const { startOfferSweepTimer } = await import("./lib/offer-sweep");
  startOfferSweepTimer();
  const { startLateFeeWaiverTimer } = await import("./lib/late-fee-sweep");
  startLateFeeWaiverTimer();
  const { startSlaAlertTimer, installSlaShutdownHooks } = await import("./lib/sla/scheduler");
  startSlaAlertTimer();
  installSlaShutdownHooks();
  const { runRetentionJob } = await import("./lib/retention");
  runRetentionJob();
}

import fs from "node:fs";
import path from "node:path";
import { getSqlite, nowIso } from "./db";
import { intSetting } from "./settings";
import { podPrivateRoot } from "./pod-security";

const LOCK_KEY = "retention_job_lock";
const LOCK_MS = 60_000;

export function gpsRetentionDays(): number {
  const value = intSetting("gps_retention_days", 30);
  return value > 0 ? value : 30;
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

export function deleteExpiredRiderLocations(now = Date.now()): number {
  const cutoff = new Date(now - gpsRetentionDays() * 24 * 60 * 60 * 1000).toISOString();
  const result = getSqlite().prepare("DELETE FROM rider_locations WHERE recorded_at < ?").run(cutoff);
  return Number(result.changes || 0);
}

function referencedPodNames(): Set<string> {
  const rows = getSqlite().prepare("SELECT pod_photo_url as url FROM orders WHERE pod_photo_url LIKE 'pod-private:%'").all() as { url: string }[];
  return new Set(rows.map((row) => row.url.slice("pod-private:".length)).filter(Boolean));
}

export function deleteOrphanPodFiles(): number {
  const root = podPrivateRoot();
  if (!fs.existsSync(root)) return 0;
  const keep = referencedPodNames();
  let removed = 0;
  for (const name of fs.readdirSync(root)) {
    if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) continue;
    if (keep.has(name)) continue;
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep)) continue;
    try {
      if (fs.statSync(file).isFile()) {
        fs.unlinkSync(file);
        removed += 1;
      }
    } catch {
      /* another run may have removed it */
    }
  }
  return removed;
}

/** Idempotent GPS and orphan POD cleanup. Safe if two runs overlap. */
export function runRetentionJob(): { locations: number; pods: number; skipped: boolean } {
  if (!acquireLock()) return { locations: 0, pods: 0, skipped: true };
  try {
    const locations = deleteExpiredRiderLocations();
    const pods = deleteOrphanPodFiles();
    return { locations, pods, skipped: false };
  } finally {
    releaseLock();
  }
}

export function retentionLockHeld(): boolean {
  const row = getSqlite().prepare("SELECT value FROM settings WHERE key = ?").get(LOCK_KEY) as { value: string } | undefined;
  return Boolean(row?.value && Number(row.value) > Date.now());
}

export { nowIso };

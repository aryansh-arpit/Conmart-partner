import type Database from "better-sqlite3";

const MARKER = "timing_copy_migrate_v1";

const TAGLINE = "Construction materials, delivered across Lucknow.";
const TIMING = "Fast delivery";
const TIMING_HI = "तेज़ डिलीवरी";
const TIMING_HINGLISH = "Fast delivery";

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { name: string } | undefined;
  return Boolean(row);
}

function columnNames(sqlite: Database.Database, table: string): Set<string> {
  return new Set((sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name));
}

function markerDone(sqlite: Database.Database): boolean {
  if (!tableExists(sqlite, "settings")) return false;
  const row = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get(MARKER) as { value: string } | undefined;
  return row?.value === "done";
}

function looksLikeOldTiming(value: string): boolean {
  return /60\s*[–-]\s*90|60\s*to\s*90|60–90 minutes|60-90 minutes/i.test(value);
}

/** One-time rewrite of stored 60–90 minute timing. Safe to call twice. */
export function migrateTimingCopy(sqlite: Database.Database): { table: string; id: string; column: string; before: string; after: string }[] {
  const changes: { table: string; id: string; column: string; before: string; after: string }[] = [];
  if (!tableExists(sqlite, "settings")) return changes;
  if (markerDone(sqlite)) return changes;

  const upsert = sqlite.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  const timing = sqlite.prepare("SELECT value FROM settings WHERE key = 'delivery_timing'").get() as { value: string } | undefined;
  if (timing?.value && looksLikeOldTiming(timing.value)) {
    upsert.run("delivery_timing", TIMING);
    changes.push({ table: "settings", id: "delivery_timing", column: "value", before: timing.value, after: TIMING });
  }
  const tagline = sqlite.prepare("SELECT value FROM settings WHERE key = 'tagline'").get() as { value: string } | undefined;
  if (tagline?.value && looksLikeOldTiming(tagline.value)) {
    upsert.run("tagline", TAGLINE);
    changes.push({ table: "settings", id: "tagline", column: "value", before: tagline.value, after: TAGLINE });
  }
  for (const [key, after] of [
    ["delivery_timing_hi", TIMING_HI],
    ["delivery_timing_hinglish", TIMING_HINGLISH],
    ["tagline_hi", "निर्माण सामग्री, पूरे लखनऊ में डिलीवरी।"],
    ["tagline_hinglish", TAGLINE],
  ] as const) {
    const row = sqlite.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    if (row?.value && looksLikeOldTiming(row.value)) {
      upsert.run(key, after);
      changes.push({ table: "settings", id: key, column: "value", before: row.value, after });
    }
  }

  if (tableExists(sqlite, "cities") && columnNames(sqlite, "cities").has("delivery_time_text")) {
    const rows = sqlite.prepare("SELECT id, delivery_time_text as value FROM cities").all() as { id: number; value: string }[];
    for (const row of rows) {
      if (row.value && looksLikeOldTiming(row.value)) {
        sqlite.prepare("UPDATE cities SET delivery_time_text = ? WHERE id = ?").run(TIMING, row.id);
        changes.push({ table: "cities", id: String(row.id), column: "delivery_time_text", before: row.value, after: TIMING });
      }
    }
    const cityCols = columnNames(sqlite, "cities");
    for (const column of ["delivery_time_text_hi", "delivery_time_text_hinglish"]) {
      if (!cityCols.has(column)) continue;
      const after = column.endsWith("_hi") ? TIMING_HI : TIMING_HINGLISH;
      const extra = sqlite.prepare(`SELECT id, ${column} as value FROM cities`).all() as { id: number; value: string }[];
      for (const row of extra) {
        if (row.value && looksLikeOldTiming(row.value)) {
          sqlite.prepare(`UPDATE cities SET ${column} = ? WHERE id = ?`).run(after, row.id);
          changes.push({ table: "cities", id: String(row.id), column, before: row.value, after });
        }
      }
    }
  }

  upsert.run(MARKER, "done");
  for (const change of changes) {
    console.info(`Rewrote timing copy in ${change.table}.${change.column} (${change.id})`);
  }
  return changes;
}

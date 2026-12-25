import { getSqlite, nowIso } from "../db";
import { getSetting, intSetting } from "../settings";

export const SLA_RULE_KEYS = [
  "not_accepted",
  "pack_not_started",
  "packing_slow",
  "rider_not_assigned",
  "pickup_slow",
  "not_dispatched",
  "late",
] as const;

export type SlaRuleKey = (typeof SLA_RULE_KEYS)[number];

export type SlaRule = {
  ruleKey: SlaRuleKey;
  cityId: number;
  warehouseId: number;
  enabled: boolean;
  thresholdMinutes: number;
  responsibleRoles: string[];
  repeatIntervalMinutes: number;
  escalateAfterRepeats: number;
};

export const SLA_RULE_DEFAULTS: Record<SlaRuleKey, Omit<SlaRule, "cityId" | "warehouseId">> = {
  not_accepted: {
    ruleKey: "not_accepted",
    enabled: true,
    thresholdMinutes: 5,
    responsibleRoles: ["store_manager"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
  pack_not_started: {
    ruleKey: "pack_not_started",
    enabled: true,
    thresholdMinutes: 10,
    responsibleRoles: ["warehouse"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
  packing_slow: {
    ruleKey: "packing_slow",
    enabled: true,
    thresholdMinutes: 15,
    responsibleRoles: ["warehouse"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
  rider_not_assigned: {
    ruleKey: "rider_not_assigned",
    enabled: true,
    thresholdMinutes: 5,
    responsibleRoles: ["dispatcher"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
  pickup_slow: {
    ruleKey: "pickup_slow",
    enabled: true,
    thresholdMinutes: 10,
    responsibleRoles: ["rider"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
  not_dispatched: {
    ruleKey: "not_dispatched",
    enabled: true,
    thresholdMinutes: 0,
    responsibleRoles: ["dispatcher", "warehouse"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
  late: {
    ruleKey: "late",
    enabled: true,
    thresholdMinutes: 0,
    responsibleRoles: ["rider"],
    repeatIntervalMinutes: 5,
    escalateAfterRepeats: 3,
  },
};

export const SLA_RULE_COPY: Record<SlaRuleKey, { title: string; stuckLabel: (stage: string, minutes: number) => string; mailLine: (orderNumber: string) => string }> = {
  not_accepted: {
    title: "Not accepted",
    stuckLabel: (_stage, minutes) => `Placed ${minutes} min`,
    mailLine: (orderNumber) => `Order ${orderNumber} is not being accepted`,
  },
  pack_not_started: {
    title: "Packing not started",
    stuckLabel: (_stage, minutes) => `Confirmed ${minutes} min`,
    mailLine: (orderNumber) => `Order ${orderNumber} packing has not started`,
  },
  packing_slow: {
    title: "Packing taking too long",
    stuckLabel: (_stage, minutes) => `Packing ${minutes} min`,
    mailLine: (orderNumber) => `Order ${orderNumber} is still being packed`,
  },
  rider_not_assigned: {
    title: "Rider not assigned",
    stuckLabel: (_stage, minutes) => `Packed ${minutes} min`,
    mailLine: (orderNumber) => `Order ${orderNumber} is packed but no rider is assigned`,
  },
  pickup_slow: {
    title: "Rider has not picked up",
    stuckLabel: (_stage, minutes) => `Assigned ${minutes} min`,
    mailLine: (orderNumber) => `Order ${orderNumber} is assigned but not handed over`,
  },
  not_dispatched: {
    title: "Not dispatched from warehouse",
    stuckLabel: (stage, minutes) => `${stage || "Packed"} ${minutes} min`,
    mailLine: (orderNumber) => `Order ${orderNumber} is not being dispatched from the warehouse`,
  },
  late: {
    title: "Out for delivery past ETA",
    stuckLabel: (_stage, minutes) => `Out for delivery ${minutes} min past ETA`,
    mailLine: (orderNumber) => `Order ${orderNumber} is late`,
  },
};

export function slaKind(rule: SlaRuleKey): string {
  return `sla_${rule}`;
}

export function ruleFromKind(kind: string): SlaRuleKey | null {
  if (!kind.startsWith("sla_")) return null;
  const key = kind.slice(4) as SlaRuleKey;
  return (SLA_RULE_KEYS as readonly string[]).includes(key) ? key : null;
}

function parseRoles(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function rowToRule(row: {
  ruleKey: string;
  cityId: number;
  warehouseId: number;
  enabled: number;
  thresholdMinutes: number;
  responsibleRoles: string;
  repeatIntervalMinutes: number;
  escalateAfterRepeats: number;
}): SlaRule | null {
  if (!(SLA_RULE_KEYS as readonly string[]).includes(row.ruleKey)) return null;
  const key = row.ruleKey as SlaRuleKey;
  const fallback = SLA_RULE_DEFAULTS[key];
  return {
    ruleKey: key,
    cityId: row.cityId,
    warehouseId: row.warehouseId,
    enabled: row.enabled === 1,
    thresholdMinutes: Number.isFinite(row.thresholdMinutes) ? row.thresholdMinutes : fallback.thresholdMinutes,
    responsibleRoles: parseRoles(row.responsibleRoles).length ? parseRoles(row.responsibleRoles) : fallback.responsibleRoles,
    repeatIntervalMinutes: row.repeatIntervalMinutes > 0 ? row.repeatIntervalMinutes : fallback.repeatIntervalMinutes,
    escalateAfterRepeats: row.escalateAfterRepeats > 0 ? row.escalateAfterRepeats : fallback.escalateAfterRepeats,
  };
}

export function ensureSlaDefaults(): void {
  const sqlite = getSqlite();
  const stamp = nowIso();
  const insert = sqlite.prepare(
    `INSERT OR IGNORE INTO sla_rules (rule_key, city_id, warehouse_id, enabled, threshold_minutes, responsible_roles, repeat_interval_minutes, escalate_after_repeats, updated_at)
     VALUES (?, 0, 0, 1, ?, ?, ?, ?, ?)`,
  );
  for (const key of SLA_RULE_KEYS) {
    const rule = SLA_RULE_DEFAULTS[key];
    insert.run(key, rule.thresholdMinutes, rule.responsibleRoles.join(","), rule.repeatIntervalMinutes, rule.escalateAfterRepeats, stamp);
  }
  sqlite.prepare(`INSERT OR IGNORE INTO sla_scheduler_lock (id, holder, locked_until) VALUES (1, '', '')`).run();
}

export function listSlaRules(): SlaRule[] {
  ensureSlaDefaults();
  const rows = getSqlite()
    .prepare(
      `SELECT rule_key as ruleKey, city_id as cityId, warehouse_id as warehouseId, enabled,
              threshold_minutes as thresholdMinutes, responsible_roles as responsibleRoles,
              repeat_interval_minutes as repeatIntervalMinutes, escalate_after_repeats as escalateAfterRepeats
       FROM sla_rules ORDER BY city_id, warehouse_id, rule_key`,
    )
    .all() as Parameters<typeof rowToRule>[0][];
  return rows.map(rowToRule).filter((row): row is SlaRule => Boolean(row));
}

export function resolveSlaRule(ruleKey: SlaRuleKey, cityId: number, warehouseId: number): SlaRule {
  ensureSlaDefaults();
  const sqlite = getSqlite();
  const pick = (city: number, warehouse: number) =>
    sqlite
      .prepare(
        `SELECT rule_key as ruleKey, city_id as cityId, warehouse_id as warehouseId, enabled,
                threshold_minutes as thresholdMinutes, responsible_roles as responsibleRoles,
                repeat_interval_minutes as repeatIntervalMinutes, escalate_after_repeats as escalateAfterRepeats
         FROM sla_rules WHERE rule_key = ? AND city_id = ? AND warehouse_id = ?`,
      )
      .get(ruleKey, city, warehouse) as Parameters<typeof rowToRule>[0] | undefined;
  const row = (warehouseId ? pick(cityId, warehouseId) : undefined) || (cityId ? pick(cityId, 0) : undefined) || pick(0, 0);
  return rowToRule(row || { ...SLA_RULE_DEFAULTS[ruleKey], cityId: 0, warehouseId: 0, enabled: 1, responsibleRoles: SLA_RULE_DEFAULTS[ruleKey].responsibleRoles.join(",") })!;
}

export function saveSlaRule(input: {
  ruleKey: SlaRuleKey;
  cityId?: number;
  warehouseId?: number;
  enabled: boolean;
  thresholdMinutes: number;
  responsibleRoles: string[];
  repeatIntervalMinutes: number;
  escalateAfterRepeats: number;
}): void {
  ensureSlaDefaults();
  const cityId = Math.max(0, Math.floor(input.cityId || 0));
  const warehouseId = Math.max(0, Math.floor(input.warehouseId || 0));
  getSqlite()
    .prepare(
      `INSERT INTO sla_rules (rule_key, city_id, warehouse_id, enabled, threshold_minutes, responsible_roles, repeat_interval_minutes, escalate_after_repeats, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(rule_key, city_id, warehouse_id) DO UPDATE SET
         enabled = excluded.enabled,
         threshold_minutes = excluded.threshold_minutes,
         responsible_roles = excluded.responsible_roles,
         repeat_interval_minutes = excluded.repeat_interval_minutes,
         escalate_after_repeats = excluded.escalate_after_repeats,
         updated_at = excluded.updated_at`,
    )
    .run(
      input.ruleKey,
      cityId,
      warehouseId,
      input.enabled ? 1 : 0,
      Math.max(0, Math.floor(input.thresholdMinutes)),
      input.responsibleRoles.join(","),
      Math.max(1, Math.floor(input.repeatIntervalMinutes || 5)),
      Math.max(1, Math.floor(input.escalateAfterRepeats || 3)),
      nowIso(),
    );
}

export function travelBufferMinutes(): number {
  const value = intSetting("sla_travel_buffer_minutes", 15);
  return value >= 0 && value <= 180 ? value : 15;
}

export function ackPauseMinutes(): number {
  const value = intSetting("sla_ack_pause_minutes", 15);
  return value > 0 && value <= 240 ? value : 15;
}

export function digestCap(): number {
  const value = intSetting("sla_digest_cap", 5);
  return value > 0 && value <= 50 ? value : 5;
}

export function slaEmailsEnabled(): boolean {
  return getSetting("sla_alert_emails_enabled") === "true";
}

export function splitEmails(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\s]+/)) {
    const email = part.trim().toLowerCase();
    if (!email || !email.includes("@") || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

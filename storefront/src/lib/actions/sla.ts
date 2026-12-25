"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "../auth";
import { acknowledgeSlaAlert, resolveSlaAlert } from "../sla/engine";
import { SLA_RULE_KEYS, saveSlaRule, type SlaRuleKey } from "../sla/rules";
import { setSetting } from "../settings";
import { audit } from "../notify";

function go(path: string, message: string) {
  redirect(`${path}${path.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`);
}

export async function ackSlaAlertAction(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id") || 0);
  const saved = acknowledgeSlaAlert(id, user.id);
  if (!saved.ok) redirect(`/admin/alerts?error=${encodeURIComponent(saved.error)}`);
  go("/admin/alerts", "Alert acknowledged");
}

export async function resolveSlaAlertAction(formData: FormData) {
  const user = await requireStaff("orders.update");
  const id = Number(formData.get("id") || 0);
  const saved = resolveSlaAlert(id, user.id);
  if (!saved.ok) redirect(`/admin/alerts?error=${encodeURIComponent(saved.error)}`);
  go("/admin/alerts", "Alert resolved");
}

export async function saveSlaSettingsAction(formData: FormData) {
  const user = await requireStaff("settings.manage");
  setSetting("sla_alert_emails_enabled", formData.get("sla_alert_emails_enabled") === "on" ? "true" : "false");
  setSetting("sla_ack_pause_minutes", String(Math.max(1, Number(formData.get("sla_ack_pause_minutes") || 15) || 15)));
  setSetting("sla_digest_cap", String(Math.max(1, Number(formData.get("sla_digest_cap") || 5) || 5)));
  setSetting("sla_travel_buffer_minutes", String(Math.max(0, Number(formData.get("sla_travel_buffer_minutes") || 15) || 0)));
  for (const key of [
    "alert_cc_support",
    "alert_cc_sales",
    "alert_cc_ho",
    "alert_email_store_manager",
    "alert_email_warehouse",
    "alert_email_dispatcher",
    "alert_email_rider",
    "alert_email_support",
    "alert_email_ho",
  ]) {
    setSetting(key, String(formData.get(key) || "").slice(0, 500));
  }
  const cityId = Math.max(0, Number(formData.get("cityId") || 0) || 0);
  const warehouseId = Math.max(0, Number(formData.get("warehouseId") || 0) || 0);
  for (const ruleKey of SLA_RULE_KEYS) {
    saveSlaRule({
      ruleKey: ruleKey as SlaRuleKey,
      cityId,
      warehouseId,
      enabled: formData.get(`${ruleKey}_enabled`) === "on",
      thresholdMinutes: Number(formData.get(`${ruleKey}_threshold`) || 0) || 0,
      responsibleRoles: String(formData.get(`${ruleKey}_roles`) || "")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
      repeatIntervalMinutes: Number(formData.get(`${ruleKey}_repeat`) || 5) || 5,
      escalateAfterRepeats: Number(formData.get(`${ruleKey}_escalate`) || 3) || 3,
    });
  }
  audit(user.id, "sla.settings", "settings", "sla", `city ${cityId} warehouse ${warehouseId}`);
  go("/admin/settings", "SLA alert settings saved");
}

export async function saveSlaOverrideAction(formData: FormData) {
  const user = await requireStaff("settings.manage");
  const ruleKey = String(formData.get("ruleKey") || "") as SlaRuleKey;
  if (!(SLA_RULE_KEYS as readonly string[]).includes(ruleKey)) redirect("/admin/settings?error=Unknown%20SLA%20rule");
  const cityId = Math.max(0, Number(formData.get("cityId") || 0) || 0);
  const warehouseId = Math.max(0, Number(formData.get("warehouseId") || 0) || 0);
  saveSlaRule({
    ruleKey,
    cityId,
    warehouseId,
    enabled: formData.get("enabled") === "on",
    thresholdMinutes: Number(formData.get("thresholdMinutes") || 0) || 0,
    responsibleRoles: String(formData.get("responsibleRoles") || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
    repeatIntervalMinutes: Number(formData.get("repeatIntervalMinutes") || 5) || 5,
    escalateAfterRepeats: Number(formData.get("escalateAfterRepeats") || 3) || 3,
  });
  audit(user.id, "sla.override", "settings", ruleKey, `city ${cityId} warehouse ${warehouseId}`);
  go("/admin/settings", "SLA override saved");
}

import { getSqlite } from "../db";
import { getSetting } from "../settings";
import { splitEmails } from "./rules";

export type RecipientPlan = {
  to: string[];
  cc: string[];
  responsibleLabel: string;
};

function staffEmailsForRole(role: string, storeId: number | null): string[] {
  const sqlite = getSqlite();
  if (role === "store_manager") {
    return (
      sqlite
        .prepare(`SELECT email FROM staff WHERE active = 1 AND role = 'store_manager' AND (? IS NULL OR store_id IS NULL OR store_id = ?)`)
        .all(storeId, storeId) as { email: string }[]
    ).map((row) => row.email);
  }
  if (role === "dispatcher") {
    return (
      sqlite.prepare(`SELECT email FROM staff WHERE active = 1 AND role IN ('owner', 'store_manager')`).all() as { email: string }[]
    ).map((row) => row.email);
  }
  if (role === "support") {
    return (sqlite.prepare(`SELECT email FROM staff WHERE active = 1 AND role = 'support'`).all() as { email: string }[]).map((row) => row.email);
  }
  if (role === "ho") {
    return (sqlite.prepare(`SELECT email FROM staff WHERE active = 1 AND role = 'owner'`).all() as { email: string }[]).map((row) => row.email);
  }
  return [];
}

function settingEmails(role: string): string[] {
  return splitEmails(getSetting(`alert_email_${role}`) || "");
}

export function planRecipients(input: {
  roles: string[];
  storeId: number | null;
  escalate: boolean;
}): RecipientPlan {
  const to = new Set<string>();
  for (const role of input.roles) {
    for (const email of settingEmails(role)) to.add(email);
    for (const email of staffEmailsForRole(role, input.storeId)) {
      if (email.includes("@")) to.add(email.trim().toLowerCase());
    }
  }
  const cc = new Set<string>([
    ...splitEmails(getSetting("alert_cc_support")),
    ...splitEmails(getSetting("alert_cc_sales")),
    ...splitEmails(getSetting("alert_cc_ho")),
    ...splitEmails(getSetting("alert_email_support")),
  ]);
  if (input.escalate) {
    for (const email of settingEmails("ho")) cc.add(email);
    for (const email of staffEmailsForRole("ho", input.storeId)) cc.add(email.trim().toLowerCase());
  }
  for (const email of to) cc.delete(email);
  return {
    to: [...to],
    cc: [...cc],
    responsibleLabel: input.roles.join(", ") || "ops",
  };
}

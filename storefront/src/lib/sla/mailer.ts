import nodemailer from "nodemailer";
import { getSetting } from "../settings";
import { slaEmailsEnabled, splitEmails } from "./rules";

export type SlaMail = {
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  html: string;
};

export type SlaMailResult = {
  mode: "sent" | "dry_run" | "skipped";
  reason: string;
  to: string[];
  cc: string[];
  subject: string;
};

type SendFn = (mail: SlaMail) => Promise<void>;

let sendOverride: SendFn | null = null;
const dryRunLog: SlaMail[] = [];

export function smtpConfigured(): boolean {
  return Boolean((process.env.SMTP_HOST || "").trim() && (process.env.ALERT_FROM_EMAIL || process.env.SMTP_USER || "").trim());
}

export function emailStatusLabel(): string {
  if (!slaEmailsEnabled()) return "email not configured";
  if (!smtpConfigured()) return "email not configured";
  return "email on";
}

export function setSlaMailerForTests(fn: SendFn | null): void {
  sendOverride = fn;
}

export function slaDryRunLog(): SlaMail[] {
  return dryRunLog.slice();
}

export function clearSlaDryRunLog(): void {
  dryRunLog.length = 0;
}

function fromAddress(): string {
  return (process.env.ALERT_FROM_EMAIL || process.env.SMTP_USER || "alerts@conmart.in").trim();
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "send failed";
  return message.replace(/(pass(word)?|secret|auth)[=: ]+\S+/gi, "$1 [redacted]").slice(0, 180);
}

async function sendSmtp(mail: SlaMail): Promise<void> {
  const port = Number(process.env.SMTP_PORT || 587) || 587;
  const transporter = nodemailer.createTransport({
    host: (process.env.SMTP_HOST || "").trim(),
    port,
    secure: port === 465,
    auth:
      process.env.SMTP_USER || process.env.SMTP_PASS
        ? { user: (process.env.SMTP_USER || "").trim(), pass: process.env.SMTP_PASS || "" }
        : undefined,
  });
  await transporter.sendMail({
    from: fromAddress(),
    to: mail.to.join(", "),
    cc: mail.cc.length ? mail.cc.join(", ") : undefined,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
}

export async function sendSlaMail(mail: SlaMail): Promise<SlaMailResult> {
  const to = splitEmails(mail.to.join(","));
  const cc = splitEmails(mail.cc.join(",")).filter((email) => !to.includes(email));
  if (!to.length && !cc.length) {
    console.info(`[sla-mail] dry-run no recipients subject=${mail.subject}`);
    dryRunLog.push({ ...mail, to, cc });
    return { mode: "skipped", reason: "no recipients", to, cc, subject: mail.subject };
  }
  const payload = { ...mail, to: to.length ? to : cc, cc: to.length ? cc : [] };
  if (sendOverride) {
    await sendOverride(payload);
    return { mode: "sent", reason: "test", to: payload.to, cc: payload.cc, subject: payload.subject };
  }
  if (!slaEmailsEnabled() || !smtpConfigured()) {
    dryRunLog.push(payload);
    console.info(`[sla-mail] dry-run to=${payload.to.length} cc=${payload.cc.length} subject=${payload.subject}`);
    return { mode: "dry_run", reason: emailStatusLabel(), to: payload.to, cc: payload.cc, subject: payload.subject };
  }
  try {
    await sendSmtp(payload);
    console.info(`[sla-mail] sent to=${payload.to.length} cc=${payload.cc.length} subject=${payload.subject}`);
    return { mode: "sent", reason: "", to: payload.to, cc: payload.cc, subject: payload.subject };
  } catch (error) {
    console.error(`[sla-mail] ${safeError(error)}`);
    return { mode: "dry_run", reason: "send failed", to: payload.to, cc: payload.cc, subject: payload.subject };
  }
}

export function sampleAlertHtml(input: {
  orderNumber: string;
  city: string;
  warehouse: string;
  stage: string;
  minutesStuck: number;
  items: string;
  rider: string;
  staff: string;
  adminUrl: string;
  responsible: string;
  line: string;
  to?: string;
  cc?: string;
  subject?: string;
}): string {
  return `<!doctype html>
<html><body style="font-family:Arial,sans-serif;color:#10233f;background:#f6f3ec;padding:24px">
  <div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #e4ddd0;border-radius:16px;padding:24px">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;color:#8a8175">CONMART INTERNAL ALERT</p>
    <h1 style="margin:0 0 12px;font-size:22px">${escapeHtml(input.line)}</h1>
    <p style="margin:0 0 16px">This message is for staff only. It is not sent to the customer.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      ${input.subject ? `<tr><td style="padding:6px 0;color:#5c564c">Subject</td><td>${escapeHtml(input.subject)}</td></tr>` : ""}
      ${input.to ? `<tr><td style="padding:6px 0;color:#5c564c">To</td><td>${escapeHtml(input.to)}</td></tr>` : ""}
      ${input.cc ? `<tr><td style="padding:6px 0;color:#5c564c">CC</td><td>${escapeHtml(input.cc)}</td></tr>` : ""}
      <tr><td style="padding:6px 0;color:#5c564c">Order</td><td>${escapeHtml(input.orderNumber)}</td></tr>
      <tr><td style="padding:6px 0;color:#5c564c">City / warehouse</td><td>${escapeHtml(input.city)} · ${escapeHtml(input.warehouse)}</td></tr>
      <tr><td style="padding:6px 0;color:#5c564c">Stage</td><td>${escapeHtml(input.stage)}</td></tr>
      <tr><td style="padding:6px 0;color:#5c564c">Time stuck</td><td>${input.minutesStuck} min</td></tr>
      <tr><td style="padding:6px 0;color:#5c564c">Items</td><td>${escapeHtml(input.items)}</td></tr>
      <tr><td style="padding:6px 0;color:#5c564c">Rider / staff</td><td>${escapeHtml(input.rider || "—")} / ${escapeHtml(input.staff || "—")}</td></tr>
      <tr><td style="padding:6px 0;color:#5c564c">Responsible</td><td>${escapeHtml(input.responsible)}</td></tr>
    </table>
    <p style="margin:20px 0 0"><a href="${escapeHtml(input.adminUrl)}" style="color:#10233f;font-weight:700">Open order in admin</a></p>
  </div>
</body></html>`;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] || ch);
}

void getSetting;

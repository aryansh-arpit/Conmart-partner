import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-otp-"));
const dbFile = path.join(dir, "otp.db");
process.env.DATABASE_URL = `file:${dbFile}`;
process.env.SECRET_KEY = "otp-test-secret";
process.env.ENV = "development";
process.env.OTP_DEV_MODE = "true";
delete process.env.MSG91_AUTH_KEY;
delete process.env.MSG91_AUTHKEY;
delete process.env.MSG91_OTP_TEMPLATE_ID;
delete process.env.MSG91_SENDER_ID;

const ready = (async () => {
  const otp = await import("../src/lib/otp");
  const db = await import("../src/lib/db/index");
  const auth = await import("../src/lib/auth");
  const schema = await import("../src/lib/db/schema");
  db.getDb();
  return { otp, getDb: db.getDb, getSqlite: db.getSqlite, hashOtp: auth.hashOtp, newOtpCode: auth.newOtpCode, schema };
})();

const T0 = Date.parse("2026-06-01T00:00:00.000Z");

function silence<T>(run: () => Promise<T> | T): Promise<{ value: T; logs: string }> {
  const methods = ["log", "info", "debug", "warn", "error"] as const;
  const original = methods.map((method) => console[method]);
  const lines: string[] = [];
  for (const method of methods) {
    console[method] = (...args: unknown[]) => {
      lines.push(args.map((arg) => String(arg)).join(" "));
    };
  }
  return Promise.resolve()
    .then(run)
    .finally(() => {
      methods.forEach((method, index) => {
        console[method] = original[index];
      });
    })
    .then((value) => ({ value, logs: lines.join("\n") }));
}

test("otp codes are 6 digits and stored as a hash", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const code = newOtpCode();
  assert.match(code, /^\d{6}$/);
  assert.notEqual(hashOtp(code), code);
  const { value, logs } = await silence(() =>
    otp.issueCustomerOtp({ phoneRaw: "9876543210", ip: "ip-hash", now: T0, code: "123456" }),
  );
  assert.equal(value.ok, true);
  if (!value.ok) return;
  assert.equal(value.devCode, "123456");
  assert.equal(logs.includes("123456"), false);
  const row = getDb().select().from(schema.otpChallenges).where(eq(schema.otpChallenges.destination, "919876543210")).get();
  assert.ok(row);
  assert.equal(row.codeHash, hashOtp("123456"));
  assert.notEqual(row.codeHash, "123456");
  assert.equal(row.devCode, "123456");
  assert.equal(new Date(row.expiresAt).getTime() - new Date(row.createdAt).getTime(), otp.OTP_TTL_MS);
});

test("verify creates a nameless customer and rejects a reused code", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const issued = otp.verifyCustomerOtp({ phoneRaw: "98765 43210", code: "123456", now: T0 + 1000 });
  assert.equal(issued.ok, true);
  if (!issued.ok) return;
  assert.equal(issued.created, true);
  const customer = getDb().select().from(schema.customers).where(eq(schema.customers.phone, "919876543210")).get();
  assert.ok(customer);
  assert.equal(customer.name, "");
  assert.equal(customer.id, issued.customerId);
  const again = otp.verifyCustomerOtp({ phoneRaw: "9876543210", code: "123456", now: T0 + 2000 });
  assert.equal(again.ok, false);
  if (again.ok) return;
  assert.match(again.error, /use ho chuka/i);
});

test("a later login reuses the same customer", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const sent = await otp.issueCustomerOtp({ phoneRaw: "9876543210", ip: "ip-reuse", now: T0 + 60_000, code: "654321" });
  assert.equal(sent.ok, true);
  const verified = otp.verifyCustomerOtp({ phoneRaw: "9876543210", code: "654321", now: T0 + 61_000 });
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  assert.equal(verified.created, false);
  const rows = getDb().select().from(schema.customers).where(eq(schema.customers.phone, "919876543210")).all();
  assert.equal(rows.length, 1);
  assert.equal(verified.customerId, rows[0].id);
});

test("five wrong tries invalidate the otp", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const sent = await otp.issueCustomerOtp({ phoneRaw: "9811111111", ip: "ip-tries", now: T0, code: "112233" });
  assert.equal(sent.ok, true);
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const wrong = otp.verifyCustomerOtp({ phoneRaw: "9811111111", code: "000000", now: T0 + attempt * 1000 });
    assert.equal(wrong.ok, false);
    if (wrong.ok) return;
    assert.match(wrong.error, /match nahi/i);
  }
  const fifth = otp.verifyCustomerOtp({ phoneRaw: "9811111111", code: "000000", now: T0 + 5000 });
  assert.equal(fifth.ok, false);
  if (fifth.ok) return;
  assert.match(fifth.error, /5 galat/i);
  const row = getDb()
    .select()
    .from(schema.otpChallenges)
    .where(eq(schema.otpChallenges.destination, "919811111111"))
    .all()
    .sort((a, b) => b.id - a.id)[0];
  assert.equal(row.attempts, 5);
  assert.ok(row.consumedAt);
  const after = otp.verifyCustomerOtp({ phoneRaw: "9811111111", code: "112233", now: T0 + 6000 });
  assert.equal(after.ok, false);
});

test("otp expires after 5 minutes", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const sent = await otp.issueCustomerOtp({ phoneRaw: "9822222222", ip: "ip-expire", now: T0, code: "445566" });
  assert.equal(sent.ok, true);
  const early = otp.verifyCustomerOtp({ phoneRaw: "9822222222", code: "445566", now: T0 + otp.OTP_TTL_MS - 1000 });
  assert.equal(early.ok, true);
  const sentLate = await otp.issueCustomerOtp({ phoneRaw: "9833333333", ip: "ip-expire-2", now: T0, code: "778899" });
  assert.equal(sentLate.ok, true);
  const late = otp.verifyCustomerOtp({ phoneRaw: "9833333333", code: "778899", now: T0 + otp.OTP_TTL_MS + 1 });
  assert.equal(late.ok, false);
  if (late.ok) return;
  assert.match(late.error, /expire/i);
});

test("per-number cooldown and hourly cap", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const first = await otp.issueCustomerOtp({ phoneRaw: "9844444444", ip: "ip-cool", now: T0, code: "101010" });
  assert.equal(first.ok, true);
  const soon = await otp.issueCustomerOtp({ phoneRaw: "9844444444", ip: "ip-cool", now: T0 + 1000, code: "202020" });
  assert.equal(soon.ok, false);
  if (soon.ok) return;
  assert.match(soon.error, /second/i);
  for (let i = 1; i < 5; i += 1) {
    const sent = await otp.issueCustomerOtp({
      phoneRaw: "9844444444",
      ip: "ip-hour",
      now: T0 + i * 31_000,
      code: "303030",
    });
    assert.equal(sent.ok, true, sent.ok ? "" : sent.error);
  }
  const blocked = await otp.issueCustomerOtp({
    phoneRaw: "9844444444",
    ip: "ip-hour",
    now: T0 + 5 * 31_000,
    code: "404040",
  });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.match(blocked.error, /ghante/i);
});

test("per-ip hourly cap is persisted in sqlite", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  for (let i = 0; i < otp.OTP_IP_PER_HOUR; i += 1) {
    const phone = `97${String(i).padStart(8, "0")}`;
    const sent = await otp.issueCustomerOtp({ phoneRaw: phone, ip: "ip-flood", now: T0 + i * 31_000, code: "135790" });
    assert.equal(sent.ok, true, sent.ok ? "" : sent.error);
  }
  const blocked = await otp.issueCustomerOtp({ phoneRaw: "9699999999", ip: "ip-flood", now: T0 + 21 * 31_000, code: "135790" });
  assert.equal(blocked.ok, false);
  if (blocked.ok) return;
  assert.match(blocked.error, /network/i);
  const extra = new (await import("better-sqlite3")).default(dbFile, { readonly: true });
  const row = extra.prepare("SELECT count FROM rate_limits WHERE key = ?").get("otp-ip:ip-flood") as { count: number };
  assert.equal(row.count, otp.OTP_IP_PER_HOUR);
  const challenges = extra.prepare("SELECT COUNT(*) AS n FROM otp_challenges").get() as { n: number };
  assert.ok(challenges.n > 0);
  extra.close();
});

test("invalid numbers and a missing provider do not store a code", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const bad = await otp.issueCustomerOtp({ phoneRaw: "5123456789", ip: "ip-bad", now: T0 });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.match(bad.error, /6, 7, 8 ya 9/);
  const before = getDb().select().from(schema.otpChallenges).all().length;
  const previousDev = process.env.OTP_DEV_MODE;
  const previousEnv = process.env.ENV;
  process.env.OTP_DEV_MODE = "false";
  process.env.ENV = "production";
  delete process.env.MSG91_AUTH_KEY;
  delete process.env.MSG91_AUTHKEY;
  delete process.env.MSG91_OTP_TEMPLATE_ID;
  try {
    const { value, logs } = await silence(() => otp.issueCustomerOtp({ phoneRaw: "9855555555", ip: "ip-off", now: T0, code: "909090" }));
    assert.equal(value.ok, false);
    if (value.ok) return;
    assert.match(value.error, /OTP abhi on nahi/);
    assert.equal("devCode" in value, false);
    assert.equal(logs.includes("909090"), false);
  } finally {
    process.env.OTP_DEV_MODE = previousDev;
    process.env.ENV = previousEnv;
  }
  assert.equal(getDb().select().from(schema.otpChallenges).all().length, before);
});

test("msg91 sends the sms and does not return the code", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  process.env.MSG91_AUTH_KEY = "test-auth-key";
  process.env.MSG91_OTP_TEMPLATE_ID = "template-77";
  process.env.MSG91_SENDER_ID = "CONMRT";
  process.env.OTP_DEV_MODE = "true";
  let seenUrl = "";
  let seenAuth = "";
  try {
    const { value, logs } = await silence(() =>
      otp.issueCustomerOtp({
        phoneRaw: "9866666666",
        ip: "ip-msg91",
        now: T0,
        code: "246810",
        fetchImpl: async (url, init) => {
          seenUrl = String(url);
          const headers = new Headers(init?.headers);
          seenAuth = headers.get("authkey") || "";
          return new Response(JSON.stringify({ type: "success" }), { status: 200 });
        },
      }),
    );
    assert.equal(value.ok, true);
    if (!value.ok) return;
    assert.equal(value.devCode, undefined);
    assert.equal(seenUrl.includes("test-auth-key"), false);
    assert.match(seenUrl, /template_id=template-77/);
    assert.match(seenUrl, /otp_expiry=5/);
    assert.match(seenUrl, /sender=CONMRT/);
    assert.match(seenUrl, /mobile=919866666666/);
    assert.equal(seenAuth, "test-auth-key");
    assert.equal(logs.includes("246810"), false);
    assert.equal(logs.includes("test-auth-key"), false);
    const row = getDb().select().from(schema.otpChallenges).where(eq(schema.otpChallenges.destination, "919866666666")).get();
    assert.ok(row);
    assert.equal(row.devCode, null);
    assert.equal(row.codeHash, hashOtp("246810"));

    const failed = await otp.issueCustomerOtp({
      phoneRaw: "9877777777",
      ip: "ip-msg91-fail",
      now: T0 + 60_000,
      code: "333333",
      fetchImpl: async () => new Response(JSON.stringify({ type: "error" }), { status: 200 }),
    });
    assert.equal(failed.ok, false);
    assert.equal(getDb().select().from(schema.otpChallenges).where(eq(schema.otpChallenges.destination, "919877777777")).get(), undefined);
  } finally {
    delete process.env.MSG91_AUTH_KEY;
    delete process.env.MSG91_OTP_TEMPLATE_ID;
    delete process.env.MSG91_SENDER_ID;
    process.env.OTP_DEV_MODE = "true";
    process.env.ENV = "development";
  }
});

test("MSG91_AUTHKEY is accepted when MSG91_AUTH_KEY is empty", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const settings = otp.msg91Settings({ MSG91_AUTHKEY: "legacy-key", MSG91_OTP_TEMPLATE_ID: "tmpl", MSG91_SENDER_ID: "" });
  assert.deepEqual(settings, { authKey: "legacy-key", templateId: "tmpl", senderId: "" });
  assert.equal(otp.msg91Settings({ OTP_DEV_MODE: "true" }), null);
});

test("otp index migration can be applied twice", async () => {
  const { otp, getDb, getSqlite, hashOtp, newOtpCode, schema } = await ready;
  const sqlite = getSqlite();
  sqlite.exec("CREATE INDEX IF NOT EXISTS `otp_challenges_destination_created` ON `otp_challenges` (`destination`, `created_at`)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS `otp_challenges_destination_created` ON `otp_challenges` (`destination`, `created_at`)");
  const index = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'otp_challenges_destination_created'")
    .get() as { name: string };
  assert.equal(index.name, "otp_challenges_destination_created");
});

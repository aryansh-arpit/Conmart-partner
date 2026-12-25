import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  LIST_ORDER_SCAN_LIMIT,
  VOICE_ORDER_PARSE_LIMIT,
} from "../src/lib/security";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-ai-rate-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
delete process.env.GEMINI_API_KEY;

test("POST /api/v1/list-order/scan returns 429 after the per-IP scan limit", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();

  let lastOk = 0;
  for (let i = 0; i < LIST_ORDER_SCAN_LIMIT; i += 1) {
    const response = await handleV1(
      new Request("http://127.0.0.1/api/v1/list-order/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ city: "lucknow" }),
      }),
      ["list-order", "scan"],
    );
    assert.equal(response.status, 400);
    lastOk = response.status;
  }
  assert.equal(lastOk, 400);

  const blocked = await handleV1(
    new Request("http://127.0.0.1/api/v1/list-order/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ city: "lucknow" }),
    }),
    ["list-order", "scan"],
  );
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) >= 1);
  const body = (await blocked.json()) as { ok: boolean; error: { code: string; message: string } };
  assert.equal(body.ok, false);
  assert.equal(body.error.code, "rate");
  assert.match(body.error.message, /scan/i);
});

test("POST /api/v1/voice-order/parse returns 429 after the per-IP parse limit", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();

  for (let i = 0; i < VOICE_ORDER_PARSE_LIMIT; i += 1) {
    const response = await handleV1(
      new Request("http://127.0.0.1/api/v1/voice-order/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "2 toti", city: "lucknow" }),
      }),
      ["voice-order", "parse"],
    );
    assert.equal(response.status, 200);
  }

  const blocked = await handleV1(
    new Request("http://127.0.0.1/api/v1/voice-order/parse", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "2 toti", city: "lucknow" }),
    }),
    ["voice-order", "parse"],
  );
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) >= 1);
  const body = (await blocked.json()) as { ok: boolean; error: { code: string; message: string } };
  assert.equal(body.ok, false);
  assert.equal(body.error.code, "rate");
  assert.match(body.error.message, /list matches|later/i);
});

import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("no port"));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function waitFor(url: string, tries = 80): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status >= 400) return response;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw last instanceof Error ? last : new Error(`Timed out waiting for ${url}`);
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout?.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      output += String(chunk);
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} failed (${code}): ${output.slice(-2000)}`));
    });
  });
}

test("admin.ts does not load the SLA engine with require()", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/lib/v1/admin.ts"), "utf8");
  assert.equal(/require\(\s*["']\.\.\/sla\//.test(source), false);
  assert.match(source, /from "\.\.\/sla\/engine"/);
});

test("production build serves admin SLA and order APIs with 200", { timeout: 240_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-sla-prod-"));
  const dbFile = path.join(dir, "store.db");
  process.env.DATABASE_URL = `file:${dbFile}`;
  process.env.ENV = "development";
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.ADMIN_EMAIL = "owner@conmart.in";
  process.env.SECRET_KEY = "sla-prod-secret";
  process.env.OTP_DEV_MODE = "true";
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.ALERT_FROM_EMAIL;

  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const store = sqlite.prepare("SELECT id FROM stores WHERE city_id = ? ORDER BY id LIMIT 1").get(city.id) as { id: number };
  const stamp = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO orders (id, number, public_token, guest_name, guest_phone, city_id, store_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, is_test, created_at, updated_at)
       VALUES (8, 'CMPROD8', 'tok-prod-8', 'Prod', '919800011122', ?, ?, 'Site', '226001', 'placed', 'cod', 'pending', 10000, 10000, 0, ?, ?)`,
    )
    .run(city.id, store.id, stamp, stamp);

  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const buildEnv = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_DIST_DIR: ".next-sla-prod",
    ENV: "development",
    SECRET_KEY: "sla-prod-secret",
    ADMIN_PASSWORD: "test-admin-password",
    DATABASE_URL: `file:${dbFile}`,
  };
  await run(process.execPath, [nextBin, "build"], buildEnv);

  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: process.cwd(),
    env: { ...buildEnv, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let output = "";
  child.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  const stop = () => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  };

  try {
    await waitFor(`http://127.0.0.1:${port}/api/health`);
    const login = await fetch(`http://127.0.0.1:${port}/api/v1/admin/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@conmart.in", password: "test-admin-password" }),
    });
    const loginJson = (await login.json()) as { ok: boolean; data?: { token?: string }; error?: { message?: string } };
    assert.equal(login.ok, true, output.slice(-1500));
    assert.equal(loginJson.ok, true, loginJson.error?.message || output.slice(-1500));
    const token = String(loginJson.data?.token || "");
    assert.ok(token);

    for (const pathName of ["/api/v1/admin/orders", "/api/v1/admin/orders/8", "/api/v1/admin/dashboard", "/api/v1/admin/sla-alerts"]) {
      const response = await fetch(`http://127.0.0.1:${port}${pathName}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const body = await response.text();
      assert.equal(response.status, 200, `${pathName} -> ${response.status} ${body.slice(0, 400)} ${output.slice(-800)}`);
      const json = JSON.parse(body) as { ok: boolean };
      assert.equal(json.ok, true, pathName);
    }
  } finally {
    stop();
  }
});

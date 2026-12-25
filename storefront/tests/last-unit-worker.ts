import fs from "node:fs";
import { bootstrap } from "../src/lib/bootstrap";
import { getSqlite } from "../src/lib/db/index";
import { createApiOrder } from "../src/lib/api-orders";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(file: string) {
  const started = Date.now();
  while (!fs.existsSync(file)) {
    if (Date.now() - started > 15000) throw new Error(`Timed out waiting for ${file}`);
    await sleep(20);
  }
}

async function main() {
  bootstrap();
  getSqlite().pragma("busy_timeout = 15000");
  const readyFile = process.env.READY_FILE;
  const goFile = process.env.GO_FILE;
  if (readyFile) fs.writeFileSync(readyFile, "1");
  if (goFile) await waitFor(goFile);
  const variantId = Number(process.env.VARIANT_ID);
  const phone = process.env.PHONE || "9876502999";
  const placed = await createApiOrder({
    name: "Last Unit Race",
    phone,
    address: "12 Residency Road Lucknow",
    pincode: "226010",
    payment: "cod",
    lines: [{ variantId, qty: 1 }],
  });
  process.stdout.write(JSON.stringify({ ok: placed.ok, error: placed.ok ? "" : placed.error }));
}

void main().catch((error) => {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

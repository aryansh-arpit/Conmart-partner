import { createApiOrder } from "../src/lib/api-orders";

async function main() {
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

void main();

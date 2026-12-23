import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-track-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "chat-track-secret";
delete process.env.GEMINI_API_KEY;

test("Ask Conmart points order-status questions at Track Order and live status", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { answerChatQuestion, isOrderTrackQuestion } = await import("../src/lib/chat-search");
  const { getSqlite } = await import("../src/lib/db");
  assert.equal(isOrderTrackQuestion("mera order kahan hai"), true);
  assert.equal(isOrderTrackQuestion("where is my order"), true);
  assert.equal(isOrderTrackQuestion("order status"), true);

  const guest = answerChatQuestion("where is my order", { lang: "en" });
  assert.match(guest.reply, /clock/i);
  assert.match(guest.reply, /Track tab/);
  assert.match(guest.reply, /\/track/);
  assert.match(guest.reply, /Live Orders/);

  const guestHi = answerChatQuestion("mera order kahan hai", { lang: "hinglish" });
  assert.match(guestHi.reply, /Track Order|clock|Track tab|\/track/);

  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100077', 'Chat Buyer', datetime('now'))").run().lastInsertRowid);
  const stamp = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status)
       VALUES ('CMCHAT1', 'tok-chat', ?, 'Chat Buyer', '919811100077', ?, 'Site', '226001', 'out_for_delivery', 'cod', 'pending', 10000, 10000, ?, ?, 'OUT_FOR_DELIVERY')`,
    )
    .run(customerId, city.id, stamp, stamp);
  const live = answerChatQuestion("where is my order", { lang: "en", customerId });
  assert.match(live.reply, /CMCHAT1/);
  assert.match(live.reply, /Out for delivery|out for delivery/i);
  assert.equal(live.reply.includes("CM10004"), false);
});

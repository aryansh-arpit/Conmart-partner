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

test("Ask Conmart asks guests to log in and logged-in customers to pick an order", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { answerChatQuestion, isOrderTrackQuestion } = await import("../src/lib/chat-search");
  const { getSqlite } = await import("../src/lib/db");
  assert.equal(isOrderTrackQuestion("mera order kahan hai"), true);
  assert.equal(isOrderTrackQuestion("where is my order"), true);
  assert.equal(isOrderTrackQuestion("order status"), true);

  const guest = answerChatQuestion("where is my order", { lang: "en" });
  assert.match(guest.reply, /log in/i);

  const guestHi = answerChatQuestion("मेरा ऑर्डर कहाँ है", { lang: "en" });
  assert.match(guestHi.reply, /लॉगिन/);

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
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES ((SELECT id FROM orders WHERE number = 'CMCHAT1'), 'UltraTech Cement', 1, 10000)").run();

  const live = answerChatQuestion("where is my order", { lang: "en", customerId });
  assert.match(live.displayText || live.reply, /Which order should I check/);
  assert.match(live.reply, /CMCHAT1/);
  assert.equal(/No order number is needed/.test(live.reply), false);
  assert.equal(live.blocks?.some((block) => block.type === "order_choices"), true);

  const picked = answerChatQuestion("CMCHAT1", { lang: "en", customerId, history: [{ role: "user", text: "where is my order" }, { role: "assistant", text: live.reply }], state: live.state });
  assert.match(picked.reply, /CMCHAT1/);
  assert.match(picked.reply, /Out for delivery|out for delivery/i);
  assert.equal(picked.blocks?.some((block) => block.type === "order_card"), true);

  const liveHinglish = answerChatQuestion("mera order kahan hai", { lang: "en", customerId });
  assert.match(liveHinglish.reply, /Kaunsa order/);
});

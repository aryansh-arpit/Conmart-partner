import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-refund-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "chat-refund-secret";
process.env.ADMIN_PASSWORD = "test-admin-password";
delete process.env.GEMINI_API_KEY;

function insertOrder(
  sqlite: import("better-sqlite3").Database,
  input: { number: string; customerId: number; cityId: number; status: string; deliveryStatus?: string; paymentStatus?: string; walletPaidPaise?: number },
) {
  const now = new Date().toISOString();
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, delivery_paise, total_paise, wallet_paid_paise, created_at, updated_at, delivery_status)
         VALUES (?, ?, ?, 'Buyer', '919811100077', ?, 'Site', '226001', ?, 'cod', ?, 10000, 4900, 14900, ?, ?, ?, ?)`,
      )
      .run(input.number, `tok-${input.number}`, input.customerId, input.cityId, input.status, input.paymentStatus || "pending", input.walletPaidPaise || 0, now, now, input.deliveryStatus || "").lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'Cement', 1, 10000)").run(id);
  return id;
}

test("refund intent in Hinglish asks for an order, keeps follow-up context, and explains each state", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { setSetting } = await import("../src/lib/settings");
  const { storeConfig } = await import("../src/lib/shop-api");
  setSetting("wallet_enabled", "true");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100077', 'Refund Buyer', datetime('now'))").run().lastInsertRowid);
  insertOrder(sqlite, { number: "CM40001", customerId, cityId: city.id, status: "out_for_delivery", deliveryStatus: "OUT_FOR_DELIVERY" });
  insertOrder(sqlite, { number: "CM40002", customerId, cityId: city.id, status: "cancelled", deliveryStatus: "CANCELLED" });
  insertOrder(sqlite, { number: "CM40003", customerId, cityId: city.id, status: "cancelled", deliveryStatus: "CANCELLED", walletPaidPaise: 5000, paymentStatus: "pending" });
  const deliveredId = insertOrder(sqlite, { number: "CM40004", customerId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", paymentStatus: "collected" });

  const ask = answerChatQuestion("Apna order ka refund kaise milega", { lang: "en", customerId });
  assert.match(ask.displayText || ask.reply, /Refund kis order ka hai|order tap/i);
  assert.equal(ask.state?.intent, "refund");
  assert.equal(ask.blocks?.some((block) => block.type === "order_choices"), true);
  assert.equal(/original payment method|bank account/i.test(ask.reply), false);
  const choices = ask.blocks?.find((block) => block.type === "order_choices");
  if (choices?.type === "order_choices") {
    assert.equal(choices.orders[0]?.number, "CM40004");
  }

  const follow = answerChatQuestion("Ok but what is the procedure", {
    lang: "hinglish",
    customerId,
    history: [{ role: "user", text: "Apna order ka refund kaise milega" }, { role: "assistant", text: ask.reply }],
    state: ask.state,
  });
  assert.equal(follow.state?.intent, "refund");
  assert.match(follow.displayText || follow.reply, /Refund kis order ka hai|order tap/i);

  const live = answerChatQuestion("CM40001", { lang: "hinglish", customerId, state: { intent: "refund", lang: "hinglish" } });
  assert.match(live.reply, /deliver nahi hua|refund ki zarurat nahi/i);
  assert.match(live.reply, /cancel/i);
  assert.equal(/bank account|original payment method/i.test(live.reply), false);

  const cancelled = answerChatQuestion("CM40002", { lang: "hinglish", customerId, state: { intent: "refund", lang: "hinglish" } });
  assert.match(cancelled.reply, /cancel hua|koi refund due nahi/i);

  const walletCancel = answerChatQuestion("CM40003", { lang: "hinglish", customerId, state: { intent: "refund", lang: "hinglish" } });
  assert.match(walletCancel.reply, /Conmart Wallet/);
  assert.match(walletCancel.reply, /₹50|50/);

  const delivered = answerChatQuestion("CM40004", { lang: "hinglish", customerId, state: { intent: "refund", lang: "hinglish" } });
  assert.match(delivered.reply, /Step 1/);
  assert.match(delivered.reply, /Step 2/);
  assert.match(delivered.reply, /Step 3/);
  assert.match(delivered.reply, /Conmart Wallet/);
  assert.equal(delivered.actions.some((action) => /Return shuru karo/.test(action.label)), true);
  assert.equal(delivered.blocks?.filter((block) => block.type === "need_help").length, 1);
  assert.equal(delivered.actions.some((action) => action.type === "need_help"), false);
  assert.equal(/8417900834|\+91|original payment method|bank account/i.test(delivered.reply), false);

  const started = answerChatQuestion("return CM40004", { lang: "hinglish", customerId, state: delivered.state });
  assert.match(started.reply, /return|wapas|kitni|qty|quantity|Cement/i);
  assert.equal(started.state?.intent, "return");

  const config = storeConfig();
  assert.match(config.chatWelcome.hinglish, /Hinglish/);
  assert.equal(typeof deliveredId, "number");
});

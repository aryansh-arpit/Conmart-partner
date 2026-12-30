import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-cancel-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "chat-cancel-secret";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.OTP_DEV_MODE = "true";
delete process.env.GEMINI_API_KEY;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db");
  const { setSetting } = await import("../src/lib/settings");
  setSetting("accept_orders", "true");
  setSetting("wallet_enabled", "true");
  setSetting("late_fee_waiver_enabled", "true");
  setSetting("late_fee_waiver_grace_min", "0");
  setSetting("customer_cancel_before_handover", "true");
  return { sqlite: db.getSqlite() };
})();

function customer(sqlite: import("better-sqlite3").Database, phone: string) {
  sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES (?, 'Cancel Buyer', ?)").run(phone, new Date().toISOString());
  return (sqlite.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: number }).id;
}

function place(
  sqlite: import("better-sqlite3").Database,
  input: {
    number: string;
    customerId: number;
    status: string;
    deliveryStatus?: string;
    minutesAgo: number;
    promisedEtaAt?: string | null;
    riderId?: number | null;
  },
) {
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const created = new Date(Date.now() - input.minutesAgo * 60_000).toISOString();
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status,
          subtotal_paise, delivery_paise, total_paise, promised_eta_at, delivery_status, delivery_rider_id, created_at, updated_at)
         VALUES (?, ?, ?, 'Cancel Buyer', '919800033344', ?, 'Site', '226001', ?, 'cod', 'pending', 10000, 4900, 14900, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.number,
        `tok-${input.number}`,
        input.customerId,
        city.id,
        input.status,
        input.promisedEtaAt === undefined ? new Date(Date.now() - 30 * 60_000).toISOString() : input.promisedEtaAt,
        input.deliveryStatus || "",
        input.riderId ?? null,
        created,
        created,
      ).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, 'Cement', 1, 10000)").run(id);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', '', 'buyer', ?)").run(id, created);
  if (input.status !== "placed") sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)").run(id, created);
  return id;
}

test("late confirmed cancel prompt is short, rider status is not duplicated, and late keep works", async () => {
  const { sqlite } = await ready;
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { orderIsLate, keepLateOrder, customerCancelOrder } = await import("../src/lib/customer-cancel");
  const customerId = customer(sqlite, "919800033301");
  const orderId = place(sqlite, { number: "CM10004", customerId, status: "confirmed", minutesAgo: 8 * 24 * 60, promisedEtaAt: null });

  assert.equal(orderIsLate(orderId), true);

  const opened = answerChatQuestion("cancel CM10004", { lang: "en", customerId });
  const prompt = opened.displayText || opened.reply;
  assert.match(prompt, /Sorry for the delay on CM10004\. Why would you like to cancel\?/);
  assert.equal(/rider will be assigned after the warehouse/i.test(opened.reply), false);
  assert.equal(/Need help if you want us to check/i.test(prompt), false);
  assert.equal(/Rider not assigned yet/i.test(opened.reply), false);
  assert.equal(/8417900834|20 km/.test(opened.reply), false);
  assert.equal(opened.blocks?.some((block) => block.type === "cancel_reason"), true);
  const card = opened.blocks?.find((block) => block.type === "order_card");
  assert.equal(card?.type, "order_card");
  if (card?.type === "order_card") {
    assert.equal(card.order.riderName, "");
    assert.equal(card.order.riderStatus, "");
    const riderMentions = [card.order.statusLabel, card.order.etaText, card.order.riderStatus].filter((text) => /rider/i.test(text));
    assert.ok(riderMentions.length <= 1);
  }

  const hinglish = answerChatQuestion("CM10004 cancel kar do", { lang: "hinglish", customerId });
  assert.match(hinglish.displayText || hinglish.reply, /delay ke liye sorry\. Cancel kyun karna chahoge\?/);
  const hindi = answerChatQuestion("CM10004 रद्द करो", { lang: "hi", customerId });
  assert.match(hindi.displayText || hindi.reply, /देरी के लिए माफ़ कीजिए। आप रद्द क्यों करना चाहेंगे\?/);

  sqlite.prepare("UPDATE orders SET delivery_fee_waived_paise = 4900, total_paise = 10000 WHERE id = ?").run(orderId);
  const lateTap = answerChatQuestion("It got late", {
    lang: "en",
    customerId,
    state: opened.state,
    action: { type: "select_cancel_reason", orderId, reason: "late" },
  });
  assert.match(lateTap.displayText || lateTap.reply, /Sorry for the delay on CM10004/);
  assert.equal(lateTap.blocks?.some((block) => block.type === "late_options"), true);
  assert.equal(lateTap.blocks?.some((block) => block.type === "cancel_comment"), false);
  const lateBlock = lateTap.blocks?.find((block) => block.type === "late_options");
  if (lateBlock?.type === "late_options") {
    assert.equal(lateBlock.keepLabel, "Keep order — waive delivery charge");
    assert.equal(lateBlock.cancelLabel, "Cancel — full refund");
  }
  assert.equal(lateTap.state?.cancelStep, "late_choice");

  const kept = keepLateOrder(orderId);
  assert.equal(kept.ok, true);
  const afterKeep = sqlite.prepare("SELECT status, delivery_fee_waived_paise as waived FROM orders WHERE id = ?").get(orderId) as { status: string; waived: number };
  assert.equal(afterKeep.status, "confirmed");
  assert.equal(afterKeep.waived, 4900);

  const cancelId = place(sqlite, { number: "CM10014", customerId, status: "packed", deliveryStatus: "AT_WAREHOUSE", minutesAgo: 300, promisedEtaAt: null });
  assert.equal(orderIsLate(cancelId), true);
  const cancelOpen = answerChatQuestion("cancel CM10014", { lang: "en", customerId });
  const latePacked = answerChatQuestion("It got late", {
    lang: "en",
    customerId,
    state: cancelOpen.state,
    action: { type: "select_cancel_reason", orderId: cancelId, reason: "late" },
  });
  const toComment = answerChatQuestion("Cancel — full refund", {
    lang: "en",
    customerId,
    state: latePacked.state,
    action: { type: "cancel_late_order", orderId: cancelId },
  });
  assert.match(toComment.displayText || toComment.reply, /Want to add a quick note\? \(Optional\)/);
  assert.equal(toComment.blocks?.some((block) => block.type === "cancel_comment"), true);
  const skipBlock = toComment.blocks?.find((block) => block.type === "cancel_comment");
  if (skipBlock?.type === "cancel_comment") assert.equal(skipBlock.skipLabel, "Skip");
  assert.equal(/Any comment\? Optional/.test(toComment.reply), false);

  const skipped = answerChatQuestion("skip", { lang: "en", customerId, state: toComment.state });
  const confirmed = answerChatQuestion("yes", { lang: "en", customerId, state: skipped.state, action: { type: "confirm_cancel", orderId: cancelId } });
  assert.match(confirmed.reply, /CM10014 is cancelled/);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(cancelId) as { status: string }).status, "cancelled");

  const again = answerChatQuestion("cancel CM10014", { lang: "en", customerId });
  assert.equal(again.blocks?.some((block) => block.type === "late_options" || block.type === "cancel_reason"), false);
  assert.match(again.displayText || again.reply, /no longer be cancelled|already closed|already cancelled/i);
  const keepCancelled = keepLateOrder(cancelId);
  assert.equal(keepCancelled.ok, false);
  if (!keepCancelled.ok) assert.equal(keepCancelled.status, 409);
  const cancelCancelled = customerCancelOrder(cancelId, `customer:${customerId}`, { reasonCode: "late" });
  assert.equal(cancelCancelled.ok, false);
  if (!cancelCancelled.ok) assert.equal(cancelCancelled.status, 409);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = ?").get(cancelId) as { status: string }).status, "cancelled");
});

test("comment skip chip is localised and typing skip still works", async () => {
  const { sqlite } = await ready;
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const customerId = customer(sqlite, "919800033302");
  const orderId = place(sqlite, {
    number: "CM10024",
    customerId,
    status: "placed",
    minutesAgo: 10,
    promisedEtaAt: new Date(Date.now() + 60 * 60_000).toISOString(),
  });
  const opened = answerChatQuestion("cancel CM10024", { lang: "hinglish", customerId });
  assert.match(opened.displayText || opened.reply, /cancel kyun karna chahoge/i);
  const reason = answerChatQuestion("Plan change", {
    lang: "hinglish",
    customerId,
    state: opened.state,
    action: { type: "select_cancel_reason", orderId, reason: "plan_change" },
  });
  assert.match(reason.displayText || reason.reply, /Koi chhoti si baat likhna chahoge\? \(Optional\)/);
  const skip = reason.blocks?.find((block) => block.type === "cancel_comment");
  assert.equal(skip?.type, "cancel_comment");
  if (skip?.type === "cancel_comment") assert.equal(skip.skipLabel, "Skip karein");

  const hindiOpen = answerChatQuestion("cancel CM10024", { lang: "hi", customerId });
  const hindiReason = answerChatQuestion("प्लान बदल गया", {
    lang: "hi",
    customerId,
    state: hindiOpen.state,
    action: { type: "select_cancel_reason", orderId, reason: "plan_change" },
  });
  const hindiSkip = hindiReason.blocks?.find((block) => block.type === "cancel_comment");
  if (hindiSkip?.type === "cancel_comment") assert.equal(hindiSkip.skipLabel, "स्किप करें");

  const typed = answerChatQuestion("skip", { lang: "hinglish", customerId, state: reason.state });
  assert.equal(typed.blocks?.some((block) => block.type === "confirm_cancel"), true);
  const chip = answerChatQuestion("skip", {
    lang: "hinglish",
    customerId,
    state: reason.state,
    action: { type: "skip_cancel_comment", orderId },
  });
  assert.equal(chip.blocks?.some((block) => block.type === "confirm_cancel"), true);
});

test("named rider is the only extra rider row on the chat order card", async () => {
  const { sqlite } = await ready;
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const customerId = customer(sqlite, "919800033303");
  const riderId = Number(sqlite.prepare("INSERT INTO riders (name, phone, pin_hash, vehicle_type, max_load_kg, online, created_at) VALUES ('Ramchandra', '919800033399', 'x', 'bike', 40, 1, ?)").run(new Date().toISOString()).lastInsertRowid);
  place(sqlite, { number: "CM10034", customerId, status: "confirmed", minutesAgo: 20, promisedEtaAt: new Date(Date.now() + 40 * 60_000).toISOString(), riderId });
  const picked = answerChatQuestion("CM10034", { lang: "en", customerId, state: { intent: "track" } });
  const card = picked.blocks?.find((block) => block.type === "order_card");
  assert.equal(card?.type, "order_card");
  if (card?.type === "order_card") {
    assert.equal(card.order.riderName, "Ramchandra");
    assert.match(card.order.riderStatus, /Ramchandra/);
  }
});

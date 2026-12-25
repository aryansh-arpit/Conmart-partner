import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-returns-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "chat-return-secret";
process.env.ADMIN_PASSWORD = "test-admin-password";
delete process.env.GEMINI_API_KEY;

function insertOrder(
  sqlite: import("better-sqlite3").Database,
  input: { number: string; customerId: number; cityId: number; status: string; deliveryStatus?: string; minutesAgo: number; items: { name: string; qty: number }[]; deliveredAt?: string | null },
) {
  const created = new Date(Date.now() - input.minutesAgo * 60_000).toISOString();
  const deliveredAt = input.deliveredAt === undefined ? (input.status === "delivered" ? created : null) : input.deliveredAt;
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, delivered_at, handed_over_at)
         VALUES (?, ?, ?, 'Buyer', '919811100188', ?, 'Site', '226001', ?, 'cod', 'pending', 10000, 14900, ?, ?, ?, ?, ?)`,
      )
      .run(input.number, `tok-${input.number}`, input.customerId, input.cityId, input.status, created, created, input.deliveryStatus || "", deliveredAt, input.status === "delivered" ? created : null).lastInsertRowid,
  );
  for (const item of input.items) sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, ?, ?, 5000)").run(id, item.name, item.qty);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', '', 'buyer', ?)").run(id, created);
  if (input.status === "delivered") sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'delivered', '', 'rider', ?)").run(id, deliveredAt || created);
  return id;
}

test("return flow asks for order, item, qty, reason, and confirmation before opening a support case", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { setSetting } = await import("../src/lib/settings");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100188', 'Return Buyer', datetime('now'))").run().lastInsertRowid);
  const otherId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100189', 'Other Return', datetime('now'))").run().lastInsertRowid);

  insertOrder(sqlite, { number: "CM30010", customerId, cityId: city.id, status: "placed", minutesAgo: 20, items: [{ name: "Switch", qty: 1 }] });
  insertOrder(sqlite, { number: "CM30009", customerId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", minutesAgo: 40, items: [{ name: "River sand", qty: 2 }, { name: "Bricks", qty: 1 }] });
  insertOrder(sqlite, { number: "CM30008", customerId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", minutesAgo: 60 * 80, deliveredAt: new Date(Date.now() - 80 * 60 * 60_000).toISOString(), items: [{ name: "CPVC pipe", qty: 1 }] });
  insertOrder(sqlite, { number: "CM30999", customerId: otherId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", minutesAgo: 15, items: [{ name: "Secret sand", qty: 1 }] });

  const guest = answerChatQuestion("I want to return", { lang: "en" });
  assert.match(guest.reply, /log in/i);

  const start = answerChatQuestion("I want to return", { lang: "en", customerId });
  assert.match(start.displayText || start.reply, /Which order should I return/);
  assert.equal(start.blocks?.some((block) => block.type === "order_choices"), true);
  const choices = start.blocks?.find((block) => block.type === "order_choices");
  if (choices?.type === "order_choices") {
    assert.equal(choices.orders[0]?.number, "CM30009");
    assert.equal(choices.orders[0]?.eligible, true);
    assert.equal(choices.orders.some((order) => order.number === "CM30010"), false);
    assert.equal(choices.orders.find((order) => order.number === "CM30008")?.eligible, false);
  }
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM support_cases").get() as { n: number }).n, 0);

  const picked = answerChatQuestion("CM30009", {
    lang: "en",
    customerId,
    history: [{ role: "user", text: "I want to return" }, { role: "assistant", text: start.reply }],
    state: start.state,
  });
  assert.match(picked.displayText || picked.reply, /Which item from CM30009/);
  assert.equal(picked.blocks?.some((block) => block.type === "return_items"), true);

  const item = answerChatQuestion("River sand", {
    lang: "en",
    customerId,
    history: [{ role: "user", text: "I want to return" }, { role: "assistant", text: start.reply }, { role: "user", text: "CM30009" }, { role: "assistant", text: picked.reply }],
    state: picked.state,
  });
  assert.match(item.displayText || item.reply, /How many of River sand/);

  const qty = answerChatQuestion("2", {
    lang: "en",
    customerId,
    state: item.state,
    history: [{ role: "user", text: "River sand" }, { role: "assistant", text: item.reply }],
  });
  assert.match(qty.displayText || qty.reply, /another item/i);

  const more = answerChatQuestion("no", { lang: "en", customerId, state: qty.state, history: [{ role: "user", text: "2" }, { role: "assistant", text: qty.reply }] });
  assert.match(more.displayText || more.reply, /reason for the return/i);
  assert.equal(more.blocks?.some((block) => block.type === "return_reason"), true);

  const reasonAsk = answerChatQuestion("Damaged", { lang: "en", customerId, state: more.state, history: [{ role: "user", text: "no" }, { role: "assistant", text: more.reply }] });
  assert.match(reasonAsk.displayText || reasonAsk.reply, /photo/i);
  const reason = answerChatQuestion("skip", { lang: "en", customerId, state: reasonAsk.state, history: [{ role: "user", text: "Damaged" }, { role: "assistant", text: reasonAsk.reply }] });
  assert.match(reason.displayText || reason.reply, /Should I send this return request for CM30009/);
  assert.equal(reason.blocks?.some((block) => block.type === "confirm_return"), true);
  assert.equal(/bank/i.test(reason.reply), false);
  assert.equal(/text-only|केवल टेक्स्ट|sirf text/i.test(reason.reply), false);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM support_cases").get() as { n: number }).n, 0);

  const confirmed = answerChatQuestion("yes", { lang: "en", customerId, state: reason.state, history: [{ role: "user", text: "Damaged" }, { role: "assistant", text: reason.reply }] });
  assert.match(confirmed.reply, /return case|review|khula|open/i);
  assert.match(confirmed.reply, /Conmart Wallet|never more than what was paid|paid amount/i);
  assert.equal(/Conmart Wallet/.test(confirmed.reply), true);
  const created = sqlite.prepare("SELECT subject, status FROM support_cases WHERE order_id = (SELECT id FROM orders WHERE number = 'CM30009')").get() as { subject: string; status: string };
  assert.equal(created.subject, "return");
  assert.equal(created.status, "open");

  const deliveredId = (sqlite.prepare("SELECT id FROM orders WHERE number = 'CM30009'").get() as { id: number }).id;
  const status = answerChatQuestion("return status", { lang: "en", customerId, state: { intent: "return", selectedOrderId: deliveredId } });
  assert.match(status.reply, /CM30009/);
  assert.match(status.reply, /open/);

  const foreign = answerChatQuestion("return CM30999", { lang: "en", customerId });
  assert.match(foreign.reply, /not on this account/);

  const live = answerChatQuestion("return CM30010", { lang: "en", customerId });
  assert.match(live.reply, /not delivered yet/);
  assert.match(live.reply, /cancel/i);

  const late = answerChatQuestion("return CM30008", { lang: "en", customerId });
  assert.match(late.reply, /return window/);
  assert.match(late.reply, /Need help/);

  setSetting("wallet_enabled", "true");
  const wallet = answerChatQuestion("refund kab milega", { lang: "en", customerId, state: { intent: "return", selectedOrderId: deliveredId } });
  assert.match(wallet.reply, /Conmart Wallet/);
  assert.equal(/bank/i.test(wallet.reply), false);
  assert.equal(/8417900834|\+91/.test(`${start.reply} ${confirmed.reply} ${wallet.reply}`), false);
});

test("Hinglish return stays Hinglish and cement change of mind is blocked", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100190', 'Hinglish Return', datetime('now'))").run().lastInsertRowid);
  insertOrder(sqlite, { number: "CM30100", customerId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", minutesAgo: 25, items: [{ name: "Birla White Cement", qty: 1 }] });

  const start = answerChatQuestion("return karna hai", { lang: "en", customerId });
  assert.match(start.displayText || start.reply, /Kaunsa order return karun/);
  assert.equal(/Which order should I return/.test(start.displayText || start.reply), false);

  const picked = answerChatQuestion("CM30100", { lang: "hinglish", customerId, state: start.state, history: [{ role: "user", text: "return karna hai" }, { role: "assistant", text: start.reply }] });
  assert.match(picked.displayText || picked.reply, /wajah kya hai/);

  const blocked = answerChatQuestion("Extra / not needed", { lang: "hinglish", customerId, state: picked.state, history: [{ role: "user", text: "CM30100" }, { role: "assistant", text: picked.reply }] });
  assert.match(blocked.reply, /change of mind/);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM support_cases WHERE order_id = (SELECT id FROM orders WHERE number = 'CM30100')").get() as { n: number }).n, 0);

  const wrong = answerChatQuestion("galat maal aaya", { lang: "hinglish", customerId });
  const named = answerChatQuestion("CM30100", { lang: "hinglish", customerId, state: wrong.state, history: [{ role: "user", text: "galat maal aaya" }, { role: "assistant", text: wrong.reply }] });
  assert.match(named.displayText || named.reply, /return request bhejun/);
  const done = answerChatQuestion("haan", { lang: "hinglish", customerId, state: named.state, history: [{ role: "user", text: "CM30100" }, { role: "assistant", text: named.reply }] });
  assert.match(done.reply, /return case khula|team ke paas review/);
  assert.match(done.reply, /Conmart Wallet/);
});

function assertPolicyReply(reply: string) {
  assert.match(reply, /12/);
  assert.match(reply, /72|3 din|3 days|3 दिन/);
  assert.match(reply, /₹49|Rs\.?\s*49|49/);
  assert.match(reply, /Conmart Wallet/);
  assert.match(reply, /photo|फ़ोटो|फोटो/i);
  assert.match(reply, /QC/);
  assert.match(reply, /Need help/);
  assert.equal(/20\s*km/i.test(reply), false);
  assert.equal(/8417900834|\+91/.test(reply), false);
  assert.equal(/Return start karne ke liye OTP se login karo\.?$/.test(reply.trim()), false);
  assert.equal(/^Please log in with OTP to start a return\.?$/.test(reply.trim()), false);
}

test("logged-out policy questions explain return and exchange rules instead of asking for OTP first", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { isReturnPolicyQuestion, isActionableReturnRequest } = await import("../src/lib/chat-return-policy");
  const { setSetting } = await import("../src/lib/settings");

  for (const question of [
    "Return aur exchange policy kya hai?",
    "What is your return policy?",
    "Exchange kitne din me hota hai?",
    "refund kaise milta hai",
    "Returns & refunds",
  ]) {
    assert.equal(isReturnPolicyQuestion(question), true, question);
    assert.equal(isActionableReturnRequest(question), false, question);
    const guest = answerChatQuestion(question, { lang: "en" });
    assertPolicyReply(guest.reply);
    assert.equal(guest.blocks?.some((block) => block.type === "order_choices"), false);
  }

  const hinglish = answerChatQuestion("Return aur exchange policy kya hai?", { lang: "en" });
  assert.match(hinglish.reply, /OTP se login karo/);
  assert.match(hinglish.reply, /12 ghante/);
  assert.match(hinglish.reply, /3 din/);

  const english = answerChatQuestion("What is your return policy?", { lang: "en" });
  assert.match(english.reply, /sign in with OTP/i);
  assert.match(english.reply, /12 hours/);
  assert.match(english.reply, /3 days/);

  setSetting("return_damage_window_hours", "18");
  setSetting("return_change_of_mind_window_hours", "48");
  setSetting("exchange_rider_fee_paise", "5900");
  const live = answerChatQuestion("What is your return policy?", { lang: "en" });
  assert.match(live.reply, /18 hours/);
  assert.match(live.reply, /48 hours/);
  assert.match(live.reply, /₹59/);
  setSetting("return_damage_window_hours", "12");
  setSetting("return_change_of_mind_window_hours", "72");
  setSetting("exchange_rider_fee_paise", "4900");
});

test("logged-out return-start requests still ask for OTP login", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { isReturnPolicyQuestion, isActionableReturnRequest } = await import("../src/lib/chat-return-policy");

  for (const question of [
    "Mera order damaged aaya hai, return karna hai",
    "I want to return my order",
    "exchange karna hai",
    "mera order wapas karna hai",
  ]) {
    assert.equal(isActionableReturnRequest(question), true, question);
    assert.equal(isReturnPolicyQuestion(question), false, question);
    const guest = answerChatQuestion(question, { lang: "en" });
    assert.match(guest.reply, /OTP|log in/i);
    assert.equal(/12 hours of delivery|12 ghante ke andar photo/i.test(guest.reply), false);
  }

  const hinglish = answerChatQuestion("Mera order damaged aaya hai, return karna hai", { lang: "en" });
  assert.match(hinglish.reply, /Return start karne ke liye OTP se login karo/);
});

test("logged-in policy questions still explain the policy and do not start a return", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100191', 'Policy Buyer', datetime('now'))").run().lastInsertRowid);
  insertOrder(sqlite, { number: "CM30110", customerId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", minutesAgo: 20, items: [{ name: "Switch", qty: 1 }] });

  const policy = answerChatQuestion("What is your return policy?", { lang: "en", customerId });
  assertPolicyReply(policy.reply);
  assert.match(policy.reply, /guided return flow/i);
  assert.equal(policy.blocks?.some((block) => block.type === "order_choices"), false);

  const start = answerChatQuestion("I want to return", { lang: "en", customerId });
  assert.match(start.displayText || start.reply, /Which order should I return/);
});

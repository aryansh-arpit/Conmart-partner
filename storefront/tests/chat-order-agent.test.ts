import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-orders-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.SECRET_KEY = "chat-order-secret";
process.env.ADMIN_PASSWORD = "test-admin-password";
delete process.env.GEMINI_API_KEY;

function insertOrder(
  sqlite: import("better-sqlite3").Database,
  input: { number: string; customerId: number; cityId: number; status: string; deliveryStatus?: string; minutesAgo: number; items: string[]; handedOver?: boolean },
) {
  const created = new Date(Date.now() - input.minutesAgo * 60_000).toISOString();
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at, delivery_status, handed_over_at)
         VALUES (?, ?, ?, 'Buyer', '919811100088', ?, 'Site', '226001', ?, 'cod', 'pending', 10000, 14900, ?, ?, ?, ?)`,
      )
      .run(input.number, `tok-${input.number}`, input.customerId, input.cityId, input.status, created, created, input.deliveryStatus || "", input.handedOver ? created : null).lastInsertRowid,
  );
  for (const name of input.items) sqlite.prepare("INSERT INTO order_items (order_id, name, qty, unit_paise) VALUES (?, ?, 1, 5000)").run(id, name);
  sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'placed', '', 'buyer', ?)").run(id, created);
  if (input.status !== "placed") sqlite.prepare("INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (?, 'confirmed', '', 'desk', ?)").run(id, created);
  return id;
}

test("order agent handles cancel, live count, language, follow-up, and resolution", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const { detectChatLang } = await import("../src/lib/chat-lang");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100088', 'Agent Buyer', datetime('now'))").run().lastInsertRowid);
  const otherId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100089', 'Other Buyer', datetime('now'))").run().lastInsertRowid);

  insertOrder(sqlite, { number: "CM20010", customerId, cityId: city.id, status: "placed", minutesAgo: 180, items: ["UltraTech Cement"] });
  insertOrder(sqlite, { number: "CM20011", customerId, cityId: city.id, status: "confirmed", minutesAgo: 40, items: ["River sand", "Bricks"] });
  insertOrder(sqlite, { number: "CM20012", customerId, cityId: city.id, status: "packed", deliveryStatus: "AT_WAREHOUSE", minutesAgo: 30, items: ["TMT bar"] });
  insertOrder(sqlite, { number: "CM20013", customerId, cityId: city.id, status: "out_for_delivery", deliveryStatus: "OUT_FOR_DELIVERY", minutesAgo: 200, items: ["Apex paint"], handedOver: true });
  insertOrder(sqlite, { number: "CM20014", customerId, cityId: city.id, status: "out_for_delivery", deliveryStatus: "OUT_FOR_DELIVERY", minutesAgo: 8, items: ["CPVC pipe"], handedOver: true });
  insertOrder(sqlite, { number: "CM20015", customerId, cityId: city.id, status: "placed", minutesAgo: 10, items: ["Switch"] });
  insertOrder(sqlite, { number: "CM20009", customerId, cityId: city.id, status: "delivered", deliveryStatus: "DELIVERED", minutesAgo: 400, items: ["White cement"], handedOver: true });
  insertOrder(sqlite, { number: "CM20999", customerId: otherId, cityId: city.id, status: "placed", minutesAgo: 12, items: ["Secret item"] });

  assert.equal(detectChatLang("pl cancel my order", "hinglish"), "en");
  assert.equal(detectChatLang("track CM90006", "hinglish"), "hinglish");
  assert.equal(detectChatLang("cancel CM90006", "hinglish"), "hinglish");
  assert.equal(detectChatLang("mera order cancel kar do", "en"), "hinglish");
  assert.equal(detectChatLang("मेरा ऑर्डर रद्द करो", "en"), "hi");

  const guest = answerChatQuestion("pl cancel my order", { lang: "en" });
  assert.match(guest.reply, /log in/i);

  const cancelList = answerChatQuestion("pl cancel my order", { lang: "en", customerId });
  assert.match(cancelList.reply, /Which order should I cancel/);
  assert.match(cancelList.reply, /CM20010/);
  assert.equal(/CM20009/.test(cancelList.reply), false);
  const cancelChoices = cancelList.blocks?.find((block) => block.type === "order_choices");
  assert.equal(cancelChoices?.type, "order_choices");
  if (cancelChoices?.type === "order_choices") {
    assert.equal(cancelChoices.orders.some((order) => order.number === "CM20009"), false);
    assert.equal(cancelChoices.orders[0]?.eligible, true);
    assert.ok(cancelChoices.orders.findIndex((order) => order.eligible) < cancelChoices.orders.findIndex((order) => !order.eligible));
  }
  const stillPlaced = sqlite.prepare("SELECT status FROM orders WHERE number = 'CM20010'").get() as { status: string };
  assert.equal(stillPlaced.status, "placed");

  const named = answerChatQuestion("CM20010", {
    lang: "en",
    customerId,
    history: [{ role: "user", text: "pl cancel my order" }, { role: "assistant", text: cancelList.reply }],
    state: cancelList.state,
  });
  assert.match(named.reply, /Why would you like to cancel|reason/i);
  assert.equal(/cancel kar doon/.test(named.displayText || named.reply), false);
  assert.equal(named.displayText?.includes("UltraTech Cement"), false);
  assert.equal(named.blocks?.some((block) => block.type === "cancel_reason"), true);
  assert.equal(named.blocks?.some((block) => block.type === "order_card"), true);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE number = 'CM20010'").get() as { status: string }).status, "placed");

  const reason = answerChatQuestion("Plan change", {
    lang: "en",
    customerId,
    history: [{ role: "user", text: "CM20010" }, { role: "assistant", text: named.reply }],
    state: named.state,
    action: { type: "select_cancel_reason", orderId: named.state?.pendingCancelOrderId || undefined, reason: "plan_change" },
  });
  const skipped = answerChatQuestion("skip", {
    lang: "en",
    customerId,
    history: [{ role: "assistant", text: reason.reply }],
    state: reason.state,
  });
  const confirmed = answerChatQuestion("yes", {
    lang: "en",
    customerId,
    history: [
      { role: "user", text: "pl cancel my order" },
      { role: "assistant", text: cancelList.reply },
      { role: "user", text: "CM20010" },
      { role: "assistant", text: named.reply },
    ],
    state: skipped.state,
  });
  assert.match(confirmed.reply, /CM20010 is cancelled/);
  assert.match(confirmed.reply, /nothing was charged|nothing to pay/i);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE number = 'CM20010'").get() as { status: string }).status, "cancelled");

  const foreign = answerChatQuestion("cancel CM20999", { lang: "en", customerId });
  assert.match(foreign.reply, /not on this account/);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE number = 'CM20999'").get() as { status: string }).status, "placed");

  const handover = answerChatQuestion("cancel CM20013", { lang: "en", customerId });
  assert.match(handover.reply, /Why would you like to cancel|reason/i);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE number = 'CM20013'").get() as { status: string }).status, "out_for_delivery");

  const live = answerChatQuestion("how many of my orders are live", { lang: "en", customerId });
  assert.match(live.reply, /^You have 5 live orders\./);
  assert.match(live.reply, /CM20015 · Switch · Placed/);
  assert.match(live.reply, /CM20011 · River sand \+1 more · Confirmed/);
  assert.equal(/No order number is needed/.test(live.reply), false);
  assert.equal(/Running late/.test(live.reply.split("\n").find((line) => line.startsWith("CM20011")) || ""), false);
  assert.match(live.reply, /CM20013 · Apex paint · Out for delivery · Running late/);

  const liveHi = answerChatQuestion("मेरे कितने ऑर्डर लाइव हैं", { lang: "en", customerId });
  assert.match(liveHi.reply, /लाइव/);

  const liveHinglish = answerChatQuestion("mere kitne orders live hain", { lang: "en", customerId });
  assert.match(liveHinglish.reply, /Aapke 5 orders live hain/);

  const follow = answerChatQuestion("?", {
    lang: "en",
    customerId,
    history: [
      { role: "assistant", text: "Ask Conmart AI · Lucknow." },
      { role: "user", text: "how many of my orders are live" },
      { role: "assistant", text: live.reply },
    ],
    state: live.state,
  });
  assert.equal(/Ask Conmart AI · Lucknow/.test(follow.reply), false);
  assert.equal(/You have 5 live orders/.test(follow.reply), false);
  assert.match(follow.reply, /What should I do next/);
  assert.equal(follow.actions.some((action) => /Details of an order/.test(action.label)), true);
  assert.equal(follow.actions.some((action) => /Cancel an order/.test(action.label)), true);

  const track = answerChatQuestion("track my order", { lang: "en", customerId });
  assert.match(track.reply, /Which order should I check/);
  assert.equal(track.blocks?.some((block) => block.type === "order_choices"), true);
  const late = answerChatQuestion("CM20013", {
    lang: "en",
    customerId,
    history: [{ role: "user", text: "track my order" }, { role: "assistant", text: track.reply }],
    state: track.state,
  });
  assert.match(late.reply, /Sorry/);
  assert.match(late.reply, /delay on CM20013/);
  assert.equal(/delivery aim/.test(late.reply), false);
  const handoverAfterTrack = answerChatQuestion("cancel CM20013", {
    lang: "en",
    customerId,
    history: [
      { role: "user", text: "track my order" },
      { role: "assistant", text: track.reply },
      { role: "user", text: "CM20013" },
      { role: "assistant", text: late.reply },
    ],
    state: late.state,
  });
  assert.match(handoverAfterTrack.reply, /Why would you like to cancel|reason/i);
  const etaFollow = answerChatQuestion("kab tak aayega?", {
    lang: "en",
    customerId,
    history: [
      { role: "user", text: "track my order" },
      { role: "assistant", text: track.reply },
      { role: "user", text: "CM20013" },
      { role: "assistant", text: late.reply },
    ],
    state: late.state,
  });
  assert.match(etaFollow.reply, /CM20013/);

  const yesterday = answerChatQuestion("yesterday's order", { lang: "en", customerId, state: { intent: "track" } });
  assert.ok(yesterday.reply.length > 0);

  const ambiguousTime = answerChatQuestion("aaj ka order", { lang: "hinglish", customerId, state: { intent: "track" } });
  assert.ok(/Kaunsa order|CM200/.test(ambiguousTime.reply));

  const phone = `${cancelList.reply} ${live.reply} ${handover.reply}`;
  assert.equal(/8417900834|\+91/.test(phone), false);
});

test("single eligible order is offered directly and still needs confirmation", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100090', 'One Buyer', datetime('now'))").run().lastInsertRowid);
  insertOrder(sqlite, { number: "CM20100", customerId, cityId: city.id, status: "placed", minutesAgo: 15, items: ["Cement"] });
  insertOrder(sqlite, { number: "CM20101", customerId, cityId: city.id, status: "out_for_delivery", deliveryStatus: "OUT_FOR_DELIVERY", minutesAgo: 20, items: ["Paint"], handedOver: true });
  const offer = answerChatQuestion("mera order cancel kar do", { lang: "en", customerId });
  assert.match(offer.displayText || offer.reply, /Kaunsa order cancel karun/);
  const named = answerChatQuestion("CM20100", { lang: "hinglish", customerId, state: offer.state, history: [{ role: "user", text: "mera order cancel kar do" }, { role: "assistant", text: offer.reply }] });
  assert.match(named.displayText || named.reply, /Cancel kyun karna chahoge|reason/i);
  assert.equal((sqlite.prepare("SELECT status FROM orders WHERE number = 'CM20100'").get() as { status: string }).status, "placed");
  const reason = answerChatQuestion("Plan change", { lang: "hinglish", customerId, state: named.state, action: { type: "select_cancel_reason", orderId: named.state?.pendingCancelOrderId || undefined, reason: "plan_change" } });
  const skipped = answerChatQuestion("skip", { lang: "hinglish", customerId, state: reason.state });
  const done = answerChatQuestion("haan", { lang: "hinglish", customerId, state: skipped.state, history: [{ role: "user", text: "mera order cancel kar do" }, { role: "assistant", text: offer.reply }, { role: "user", text: "CM20100" }, { role: "assistant", text: named.reply }] });
  assert.match(done.reply, /CM20100 cancel ho gaya|CM20100 is cancelled/);
});

test("order card uses the product 160/320 image rendition when the item has a photo", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100091', 'Photo Buyer', datetime('now'))").run().lastInsertRowid);
  const product = sqlite
    .prepare(
      `SELECT v.id as variantId, p.name as name FROM variants v JOIN products p ON p.id = v.product_id
       JOIN product_images pi ON pi.product_id = p.id WHERE TRIM(COALESCE(pi.url, '')) != '' ORDER BY p.id LIMIT 1`,
    )
    .get() as { variantId: number; name: string };
  const created = new Date().toISOString();
  const orderId = Number(
    sqlite
      .prepare(
        `INSERT INTO orders (number, public_token, customer_id, guest_name, guest_phone, city_id, address_line, pincode, status, payment_method, payment_status, subtotal_paise, total_paise, created_at, updated_at)
         VALUES ('CM20200', 'tok-photo', ?, 'Photo Buyer', '919811100091', ?, 'Site', '226001', 'placed', 'cod', 'pending', 10000, 14900, ?, ?)`,
      )
      .run(customerId, city.id, created, created).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO order_items (order_id, variant_id, name, qty, unit_paise) VALUES (?, ?, ?, 1, 10000)").run(orderId, product.variantId, product.name);
  const picked = answerChatQuestion("CM20200", { lang: "en", customerId, state: { intent: "track" } });
  const card = picked.blocks?.find((block) => block.type === "order_card");
  assert.equal(card?.type, "order_card");
  if (card?.type === "order_card") {
    assert.ok(card.order.imageUrl);
    assert.match(card.order.imageUrl || "", /w=160|cdn-upload|https:\/\//);
    assert.ok(card.order.imageUrl320);
    assert.match(card.order.etaText, /Arriving in |Expected /);
  }
});

test("overdue placed order card shows rider assignment pending instead of a fresh expected time", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { getSqlite } = await import("../src/lib/db");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const customerId = Number(sqlite.prepare("INSERT INTO customers (phone, name, created_at) VALUES ('919811100092', 'Late Placed', datetime('now'))").run().lastInsertRowid);
  insertOrder(sqlite, { number: "CM20300", customerId, cityId: city.id, status: "placed", minutesAgo: 180, items: ["UltraTech Cement"] });
  insertOrder(sqlite, { number: "CM20301", customerId, cityId: city.id, status: "confirmed", minutesAgo: 180, items: ["River sand"] });
  insertOrder(sqlite, { number: "CM20302", customerId, cityId: city.id, status: "packed", deliveryStatus: "AT_WAREHOUSE", minutesAgo: 180, items: ["TMT bar"] });

  for (const [number, lang, next] of [
    ["CM20300", "en", /Rider assignment pending/],
    ["CM20301", "hinglish", /Rider jald assign hoga/],
    ["CM20302", "hi", /राइडर असाइन होना बाकी है/],
  ] as const) {
    const picked = answerChatQuestion(number, { lang, customerId, state: { intent: "track" } });
    assert.match(picked.displayText || picked.reply, /Sorry for the delay|delay ke liye sorry|देरी के लिए माफ़/);
    const card = picked.blocks?.find((block) => block.type === "order_card");
    assert.equal(card?.type, "order_card");
    if (card?.type === "order_card") {
      assert.equal(/Expected \d+ min|मिनट अपेक्षित/.test(card.order.etaText), false);
      assert.match(card.order.etaText, next);
      assert.equal(card.order.riderStatus, "");
      assert.equal(card.order.riderName, "");
    }
  }
});

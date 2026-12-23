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
  assert.match(guest.reply, /Track icon at the top/);
  assert.match(guest.reply, /Track tab/);
  assert.match(guest.reply, /\/track/);
  assert.match(guest.reply, /every live order/);
  assert.match(guest.reply, /No order number is needed/);
  assert.equal(/clock/i.test(guest.reply), false);

  const guestEnFromHinglishQuestion = answerChatQuestion("mera order kahan hai", { lang: "en" });
  assert.match(guestEnFromHinglishQuestion.reply, /Tap the Track icon at the top/);
  assert.match(guestEnFromHinglishQuestion.reply, /No order number is needed/);
  assert.equal(/dabao|kahan|abhi/i.test(guestEnFromHinglishQuestion.reply), false);

  const guestHi = answerChatQuestion("mera order kahan hai", { lang: "hi" });
  assert.match(guestHi.reply, /ऊपर Track आइकन दबाएँ/);
  assert.match(guestHi.reply, /ऑर्डर नंबर लिखने की ज़रूरत नहीं/);
  assert.equal(/dabao|Tap the Track/i.test(guestHi.reply), false);

  const guestHinglish = answerChatQuestion("where is my order", { lang: "hinglish" });
  assert.match(guestHinglish.reply, /Upar Track icon dabao/);
  assert.match(guestHinglish.reply, /Order number likhne ki zarurat nahi/);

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
  assert.match(live.reply, /Tap the Track tab/);
  assert.match(live.reply, /All live orders are there/);
  assert.match(live.reply, /No order number is needed/);
  assert.equal(/log ?in|logged-in/i.test(live.reply), false);
  assert.equal(live.reply.includes("CM10004"), false);

  const liveHi = answerChatQuestion("mera order kahan hai", { lang: "hi", customerId });
  assert.match(liveHi.reply, /CMCHAT1/);
  assert.match(liveHi.reply, /Track टैब दबाएँ, सारे लाइव ऑर्डर वहीं हैं/);
  assert.match(liveHi.reply, /ऑर्डर नंबर लिखने की ज़रूरत नहीं/);
  assert.equal(/लॉगिन|login|dabao/i.test(liveHi.reply), false);

  const liveHinglish = answerChatQuestion("mera order kahan hai", { lang: "hinglish", customerId });
  assert.match(liveHinglish.reply, /Track tab dabao, saare live orders wahin hain/);
  assert.match(liveHinglish.reply, /Order number likhne ki zarurat nahi/);
  assert.equal(/login ho to/i.test(liveHinglish.reply), false);
  assert.match(guestHinglish.reply, /Login nahi ho to OTP se login karo/);

  const { POST } = await import("../src/app/api/chat/route");
  for (const [lang, needle] of [
    ["en", "No order number is needed"],
    ["hi", "ऑर्डर नंबर लिखने की ज़रूरत नहीं"],
    ["hinglish", "Order number likhne ki zarurat nahi"],
  ] as const) {
    const response = await POST(
      new Request("http://127.0.0.1/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `cm_lang=${lang}` },
        body: JSON.stringify({ q: "mera order kahan hai", city: "lucknow" }),
      }),
    );
    const body = (await response.json()) as { reply: string };
    assert.match(body.reply, new RegExp(needle));
  }
});

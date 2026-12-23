import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-delivery-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
delete process.env.GEMINI_API_KEY;

const QUESTIONS = ["delivery time", "kitni der me delivery", "how long delivery", "delivery kab tak"];

test("delivery-time questions answer delivery, not a product search", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  for (const question of QUESTIONS) {
    const bare = answerChatQuestion(question, { citySlug: "lucknow", cityName: "Lucknow" });
    assert.equal(bare.products.length, 0, question);
    assert.match(bare.reply, /pincode/i, question);
    assert.equal(/20\s*km|60/.test(bare.reply), false, bare.reply);
    const timed = answerChatQuestion(question, { citySlug: "lucknow", cityName: "Lucknow", etaTiming: "45 minutes", etaPin: "226010" });
    assert.equal(timed.products.length, 0, question);
    assert.match(timed.reply, /45 minutes for 226010|226010/, question);
    assert.equal(/20\s*km|\b60\b/.test(timed.reply), false, timed.reply);
  }
  const hindi = answerChatQuestion("डिलीवरी कब तक", { cityName: "Lucknow", lang: "hi", etaTiming: "45 minutes", etaPin: "226010" });
  assert.match(hindi.reply, /पिनकोड/);
  assert.match(hindi.reply, /226010/);
  const englishDespiteHindiQuestion = answerChatQuestion("डिलीवरी कब तक", { cityName: "Lucknow", lang: "en", etaTiming: "45 minutes", etaPin: "226010" });
  assert.match(englishDespiteHindiQuestion.reply, /pincode/i);
  assert.equal(/पिनकोड/.test(englishDespiteHindiQuestion.reply), false);
  const hinglish = answerChatQuestion("delivery time", { cityName: "Lucknow", lang: "hinglish", etaTiming: "45 minutes", etaPin: "226010" });
  assert.match(hinglish.reply, /pincode par depend/);
});

test("chat routes reply in the requested language", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const { GET } = await import("../src/app/api/chat/route");
  const { handleV1 } = await import("../src/lib/v1/router");
  const web = await GET(new Request("http://127.0.0.1/api/chat?q=delivery%20time&city=lucknow", { headers: { "x-conmart-lang": "hi", cookie: "cm_pin=226010" } }));
  const webBody = (await web.json()) as { reply: string; products: unknown[] };
  assert.equal(webBody.products.length, 0);
  assert.match(webBody.reply, /पिनकोड/);
  assert.match(webBody.reply, /226010/);
  const mobile = await handleV1(
    new Request("http://127.0.0.1/api/v1/chat?q=how%20long%20delivery&city=lucknow&pincode=226010", { headers: { "x-conmart-lang": "hinglish" } }),
    ["chat"],
  );
  const mobileBody = (await mobile.json()) as { data: { reply: string; products: unknown[] } };
  assert.equal(mobileBody.data.products.length, 0);
  assert.match(mobileBody.data.reply, /pincode par depend/);
  assert.match(mobileBody.data.reply, /226010/);
});

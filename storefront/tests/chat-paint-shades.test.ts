import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-chat-shades-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
delete process.env.GEMINI_API_KEY;

function assertFinishPaintReply(reply: string) {
  assert.match(reply, /shade card/i);
  assert.match(reply, /tintable|finish paint/i);
  assert.equal(/only have .{0,40}primer/i.test(reply), false);
  assert.equal(/only yellow primer/i.test(reply), false);
  assert.equal(/not finish paint/i.test(reply), false);
}

function assertNoPrimerCards(products: { title: string }[]) {
  assert.ok(products.length > 0, "expected tintable finish paint cards");
  for (const product of products) {
    assert.equal(/primer/i.test(product.title), false, product.title);
  }
}

test("yellow paint returns tintable finish paints and Shade Card shades, not Yellow Metal Primer", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  bootstrap();
  const result = answerChatQuestion("yellow paint", { citySlug: "lucknow" });
  assertNoPrimerCards(result.products);
  assert.ok(result.products.some((product) => /royale|tractor|apex|apcolite|emulsion/i.test(product.title)));
  assert.equal(result.products.some((product) => /yellow metal primer/i.test(product.title)), false);
  assertFinishPaintReply(result.reply);
  assert.match(result.reply, /lemon yellow|sunshine|pale yellow|mustard|golden yellow|0712|0720/i);
  assert.ok((result.shades || []).some((shade) => /yellow/i.test(shade.family) || /yellow|sunshine|mustard/i.test(shade.shadeName)));
});

test("Hinglish peela paint also returns tintable finish paints", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  bootstrap();
  const result = answerChatQuestion("peela paint", { citySlug: "lucknow" });
  assertNoPrimerCards(result.products);
  assertFinishPaintReply(result.reply);
  assert.match(result.reply, /yellow|lemon|sunshine|mustard/i);
});

test("follow-up asking for paint instead of primer returns tintable finish paints", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  bootstrap();
  const result = answerChatQuestion("I dont need primer i need paint", {
    citySlug: "lucknow",
    history: [
      { role: "user", text: "yellow paint" },
      { role: "assistant", text: "We have Asian Paints TruCare Yellow Metal Primer available." },
    ],
  });
  assertNoPrimerCards(result.products);
  assertFinishPaintReply(result.reply);
  assert.equal(/only have yellow primer/i.test(result.reply), false);
  assert.match(result.reply, /yellow|shade card/i);
  assert.equal(result.reply.split(/\r?\n/).some((line) => line.trim() === "."), false);
});

test("blue wall paint, ivory emulsion, and grey enamel return matching tintable paints and shades", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  bootstrap();

  const blue = answerChatQuestion("blue wall paint", { citySlug: "lucknow" });
  assertNoPrimerCards(blue.products);
  assert.ok(blue.products.some((product) => /royale|tractor|emulsion|apex/i.test(product.title)));
  assertFinishPaintReply(blue.reply);
  assert.match(blue.reply, /sky blue|navy blue|ocean blue|powder blue|0756|0791/i);

  const ivory = answerChatQuestion("ivory emulsion", { citySlug: "lucknow" });
  assertNoPrimerCards(ivory.products);
  assert.ok(ivory.products.some((product) => /royale|tractor|emulsion|premium emulsion/i.test(product.title)));
  assert.equal(ivory.products.some((product) => /apex/i.test(product.title) && !/emulsion/i.test(product.title)), false);
  assertFinishPaintReply(ivory.reply);
  assert.match(ivory.reply, /ivory/i);

  const enamel = answerChatQuestion("grey enamel", { citySlug: "lucknow" });
  assertNoPrimerCards(enamel.products);
  assert.ok(enamel.products.every((product) => /enamel|apcolite/i.test(product.title)));
  assertFinishPaintReply(enamel.reply);
  assert.match(enamel.reply, /grey|gray|black|0800|0795|0801/i);
});

test("explicit yellow metal primer still returns the primer", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { answerChatQuestion } = await import("../src/lib/chat-search");
  bootstrap();
  const result = answerChatQuestion("yellow metal primer", { citySlug: "lucknow" });
  assert.ok(result.products.some((product) => /yellow metal primer/i.test(product.title)));
});

test("website /api/chat and mobile /api/v1/chat keep reply and product cards for yellow paint", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { GET, POST } = await import("../src/app/api/chat/route");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();

  const web = await GET(new Request("http://127.0.0.1/api/chat?q=yellow%20paint&city=lucknow"));
  const webBody = (await web.json()) as { ok: boolean; reply: string; products: { title: string; slug: string }[] };
  assert.equal(webBody.ok, true);
  assertNoPrimerCards(webBody.products);
  assertFinishPaintReply(webBody.reply);
  assert.ok(webBody.products.every((product) => product.slug));

  const posted = await POST(
    new Request("http://127.0.0.1/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "user", text: "yellow paint" },
          { role: "assistant", text: "primer" },
          { role: "user", text: "I dont need primer i need paint" },
        ],
        city: "lucknow",
      }),
    }),
  );
  const postedBody = (await posted.json()) as { ok: boolean; reply: string; products: { title: string }[] };
  assert.equal(postedBody.ok, true);
  assertNoPrimerCards(postedBody.products);
  assert.equal(/only have yellow primer/i.test(postedBody.reply), false);

  const mobile = await handleV1(
    new Request("http://127.0.0.1/api/v1/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "yellow paint", city: "lucknow" }),
    }),
    ["chat"],
  );
  assert.equal(mobile.status, 200);
  const mobileBody = (await mobile.json()) as {
    ok: boolean;
    data: { reply: string; products: { title: string; slug: string; pricePaise: number }[]; shades: { shadeCode: string }[] };
  };
  assert.equal(mobileBody.ok, true);
  assertNoPrimerCards(mobileBody.data.products);
  assertFinishPaintReply(mobileBody.data.reply);
  assert.ok(mobileBody.data.products[0]?.slug);
  assert.ok(mobileBody.data.shades.length > 0);
});

test("Gemini synthesis cannot override Shade Card facts with a primer-only denial", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  process.env.GEMINI_API_KEY = "test-gemini-key";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: "We currently only have yellow primer in stock and not finish paint." }] } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
  try {
    const { answerChatQuestionLive } = await import("../src/lib/chat-search");
    const result = await answerChatQuestionLive("yellow paint", { citySlug: "lucknow" });
    assertNoPrimerCards(result.products);
    assertFinishPaintReply(result.reply);
    assert.equal(/only have yellow primer/i.test(result.reply), false);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
  }
});

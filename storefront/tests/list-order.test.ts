import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { LIST_ORDER_IMAGE_MAX_BYTES } from "../src/lib/list-order-ocr";
import { parseAndMatchVoiceOrder } from "../src/lib/voice-order";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-list-order-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.SECRET_KEY = "test-secret";
delete process.env.GEMINI_API_KEY;

const CONTRACTOR_LIST = "char toti, paanch nal, teen bib cock, char elbow, do CPVC";
const CONTRACTOR_LIST_HI = "चार टोटी, पांच नल, तीन बिब कॉक, चार एल्बो, दो सीपीवीसी";

async function tinyJpeg(): Promise<Buffer> {
  return sharp({
    create: { width: 32, height: 32, channels: 3, background: { r: 245, g: 246, b: 244 } },
  })
    .jpeg()
    .toBuffer();
}

function jsonScan(body: unknown) {
  return new Request("http://127.0.0.1/api/v1/list-order/scan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("contractor Hinglish and Hindi paper lists parse into plumbing quantities", async () => {
  const { parseVoiceOrderText, normalizeVoiceText } = await import("../src/lib/voice-order");
  const hinglish = parseVoiceOrderText(CONTRACTOR_LIST);
  assert.equal(hinglish.length, 5);
  assert.deepEqual(
    hinglish.map((item) => item.quantity),
    [4, 5, 3, 4, 2],
  );
  assert.match(hinglish[0].cleanedQuery, /toti/);
  assert.match(hinglish[1].cleanedQuery, /nal/);
  assert.match(hinglish[2].cleanedQuery, /bib cock/);
  assert.match(hinglish[3].cleanedQuery, /elbow/);
  assert.match(hinglish[4].cleanedQuery, /cpvc/);

  const hindiNorm = normalizeVoiceText(CONTRACTOR_LIST_HI);
  assert.match(hindiNorm, /toti/);
  assert.match(hindiNorm, /nal/);
  assert.match(hindiNorm, /bib cock/);
  assert.match(hindiNorm, /elbow/);
  assert.match(hindiNorm, /cpvc/);
  const hindi = parseVoiceOrderText(CONTRACTOR_LIST_HI);
  assert.equal(hindi.length, 5);
  assert.deepEqual(
    hindi.map((item) => item.quantity),
    [4, 5, 3, 4, 2],
  );
});

test("paper-list matching finds taps, elbows, CPVC, rejects nonsense, and ranks hinges", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();

  const hinglish = parseAndMatchVoiceOrder(CONTRACTOR_LIST, "lucknow");
  assert.equal(hinglish.items.length, 5);
  assert.equal(hinglish.items[0].quantity, 4);
  assert.equal(hinglish.items[1].quantity, 5);
  assert.equal(hinglish.items[2].quantity, 3);
  assert.equal(hinglish.items[3].quantity, 4);
  assert.equal(hinglish.items[4].quantity, 2);
  for (const item of hinglish.items) {
    assert.ok(item.bestMatch, `${item.cleanedQuery} should match a catalog product`);
    assert.notEqual(item.status, "not_found");
  }
  assert.match(hinglish.items[0].bestMatch?.name || "", /bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap|wall mixer|\btap\b/i);
  assert.equal(/hand shower|health faucet|jet spray/i.test(hinglish.items[0].bestMatch?.name || ""), false);
  assert.match(hinglish.items[1].bestMatch?.name || "", /bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap|wall mixer|\btap\b/i);
  assert.match(hinglish.items[2].bestMatch?.name || "", /bib cock/i);
  assert.match(hinglish.items[3].bestMatch?.name || "", /elbow|bend/i);
  assert.match(hinglish.items[4].bestMatch?.name || "", /cpvc/i);

  const hindi = parseAndMatchVoiceOrder(CONTRACTOR_LIST_HI, "lucknow");
  assert.equal(hindi.items.length, 5);
  for (const item of hindi.items) {
    assert.ok(item.bestMatch, `${item.rawPhrase} should match`);
  }

  const nonsense = parseAndMatchVoiceOrder("xyzabc product", "lucknow");
  assert.equal(nonsense.items[0].status, "not_found");
  assert.equal(nonsense.items[0].bestMatch, null);
  assert.deepEqual(nonsense.items[0].alternatives, []);

  const kabja = parseAndMatchVoiceOrder("10 kabja", "lucknow");
  assert.equal(kabja.items[0].quantity, 10);
  assert.ok(kabja.items[0].bestMatch);
  assert.match(kabja.items[0].bestMatch?.name || "", /hinge/i);
  assert.equal(/jig|template|drill|cutter|\bbit\b/i.test(kabja.items[0].bestMatch?.name || ""), false);

  const toti = parseAndMatchVoiceOrder("2 toti", "lucknow");
  assert.equal(toti.items[0].quantity, 2);
  assert.ok(toti.items[0].bestMatch);
  assert.match(toti.items[0].bestMatch?.name || "", /bib cock|pillar cock|sink cock|angle cock|angle valve|basin tap|wall mixer|\btap\b/i);
  assert.equal(/hand shower|health faucet|jet spray/i.test(toti.items[0].bestMatch?.name || ""), false);
});

test("list-order scan validates images and never fabricates OCR text", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();
  const jpeg = await tinyJpeg();

  const missing = await handleV1(jsonScan({ city: "lucknow" }), ["list-order", "scan"]);
  assert.equal(missing.status, 400);
  const missingBody = (await missing.json()) as { ok: boolean; error: { message: string } };
  assert.equal(missingBody.ok, false);
  assert.match(missingBody.error.message, /photo|image|paper list/i);

  const badMime = await handleV1(
    jsonScan({ imageBase64: jpeg.toString("base64"), mimeType: "application/pdf", city: "lucknow" }),
    ["list-order", "scan"],
  );
  assert.equal(badMime.status, 400);
  const badMimeBody = (await badMime.json()) as { ok: boolean; error: { message: string } };
  assert.match(badMimeBody.error.message, /JPEG|PNG|WebP|HEIC|HEIF/i);

  const huge = Buffer.alloc(LIST_ORDER_IMAGE_MAX_BYTES + 1, 0xff);
  huge[0] = 0xff;
  huge[1] = 0xd8;
  huge[2] = 0xff;
  const tooBig = await handleV1(
    jsonScan({ imageBase64: huge.toString("base64"), mimeType: "image/jpeg", city: "lucknow" }),
    ["list-order", "scan"],
  );
  assert.equal(tooBig.status, 400);
  const tooBigBody = (await tooBig.json()) as { ok: boolean; error: { message: string } };
  assert.match(tooBigBody.error.message, /8 MB/);

  const missingKey = await handleV1(
    jsonScan({
      imageBase64: `data:image/jpeg;base64,${jpeg.toString("base64")}`,
      city: "lucknow",
    }),
    ["list-order", "scan"],
  );
  assert.equal(missingKey.status, 200);
  const missingKeyBody = (await missingKey.json()) as {
    ok: boolean;
    data: {
      city: string;
      ocrStatus: string;
      ocrModel: string | null;
      ocrError: string | null;
      extractedText: string;
      items: unknown[];
      summary: { totalItems: number; matchedCount: number };
    };
  };
  assert.equal(missingKeyBody.ok, true);
  assert.equal(missingKeyBody.data.city, "lucknow");
  assert.equal(missingKeyBody.data.ocrStatus, "missing_key");
  assert.equal(missingKeyBody.data.ocrModel, null);
  assert.ok(missingKeyBody.data.ocrError);
  assert.equal(missingKeyBody.data.extractedText, "");
  assert.deepEqual(missingKeyBody.data.items, []);
  assert.equal(missingKeyBody.data.summary.totalItems, 0);
  assert.equal(missingKeyBody.data.summary.matchedCount, 0);

  const form = new FormData();
  form.set("file", new File([new Uint8Array(jpeg)], "parcha.jpg", { type: "image/jpeg" }));
  form.set("city", "lucknow");
  const multipart = await handleV1(
    new Request("http://127.0.0.1/api/v1/list-order/scan", { method: "POST", body: form }),
    ["list-order", "scan"],
  );
  const multipartBody = (await multipart.json()) as { ok: boolean; data: { ocrStatus: string; extractedText: string } };
  assert.equal(multipart.status, 200);
  assert.equal(multipartBody.data.ocrStatus, "missing_key");
  assert.equal(multipartBody.data.extractedText, "");

  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: "quota" } }), {
      status: 429,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
  try {
    const quota = await handleV1(
      jsonScan({ imageBase64: jpeg.toString("base64"), mimeType: "image/jpeg", city: "lucknow" }),
      ["list-order", "scan"],
    );
    const quotaBody = (await quota.json()) as {
      ok: boolean;
      data: { ocrStatus: string; extractedText: string; items: unknown[]; ocrModel: string | null };
    };
    assert.equal(quota.status, 200);
    assert.equal(quotaBody.ok, true);
    assert.equal(quotaBody.data.ocrStatus, "quota_exceeded");
    assert.equal(quotaBody.data.ocrModel, null);
    assert.equal(quotaBody.data.extractedText, "");
    assert.deepEqual(quotaBody.data.items, []);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
  }

  process.env.GEMINI_API_KEY = "test-gemini-key";
  let calls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls += 1;
    const url = String(input);
    if (url.includes("gemini-flash-latest")) {
      return new Response("nope", { status: 404 });
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: "```\nchar toti\npaanch nal\nteen bib cock\nchar elbow\ndo CPVC\n```" }] } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const scanned = await handleV1(
      jsonScan({ imageBase64: jpeg.toString("base64"), mimeType: "image/jpeg", city: "lucknow" }),
      ["list-order", "scan"],
    );
    const scannedBody = (await scanned.json()) as {
      ok: boolean;
      data: {
        ocrStatus: string;
        ocrModel: string | null;
        extractedText: string;
        items: { quantity: number; bestMatch: { name: string } | null }[];
        summary: { totalItems: number };
      };
    };
    assert.equal(scanned.status, 200);
    assert.equal(scannedBody.data.ocrStatus, "ok");
    assert.equal(scannedBody.data.ocrModel, "gemini-3.5-flash-lite");
    assert.equal(scannedBody.data.extractedText, "char toti\npaanch nal\nteen bib cock\nchar elbow\ndo CPVC");
    assert.equal(scannedBody.data.summary.totalItems, 5);
    assert.equal(scannedBody.data.items[0].quantity, 4);
    assert.ok(scannedBody.data.items.every((item) => item.bestMatch));
    assert.ok(calls >= 2);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
  }

  const openapi = await handleV1(new Request("http://127.0.0.1/api/v1/openapi.json"), ["openapi.json"]);
  const spec = (await openapi.json()) as { paths: Record<string, unknown> };
  assert.ok(spec.paths["/list-order/scan"]);
  assert.ok(spec.paths["/voice-order/parse"]);
});

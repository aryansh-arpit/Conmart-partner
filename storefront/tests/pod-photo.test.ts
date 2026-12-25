import assert from "node:assert/strict";
import { randomFillSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import {
  POD_IMAGE_MAX_BYTES,
  POD_MAX_EDGE,
  POD_PHOTO_INVALID_MESSAGES,
  POD_PHOTO_TOO_LARGE_MESSAGES,
  preparePodPhoto,
} from "../src/lib/pod-photo";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-pod-photo-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
process.env.UPLOAD_DIR = path.join(dir, "uploads");
delete process.env.ACCEPT_ORDERS;
delete process.env.S3_BUCKET;

const ready = (async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  const db = await import("../src/lib/db/index");
  const { handleV1 } = await import("../src/lib/v1/router");
  const delivery = await import("../src/lib/delivery");
  const schema = await import("../src/lib/db/schema");
  return { sqlite: db.getSqlite(), getDb: db.getDb, nowIso: db.nowIso, handleV1, delivery, schema };
})();

async function noisyJpeg(minBytes: number, maxBytes: number): Promise<{ bytes: Buffer; width: number; height: number }> {
  const sharp = (await import("sharp")).default;
  let width = 2400;
  let height = 1800;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const raw = Buffer.allocUnsafe(width * height * 3);
    randomFillSync(raw);
    const bytes = await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
    if (bytes.length >= minBytes && bytes.length <= maxBytes) return { bytes, width, height };
    if (bytes.length < minBytes) {
      width = Math.round(width * 1.18);
      height = Math.round(height * 1.18);
    } else {
      width = Math.max(800, Math.round(width * 0.88));
      height = Math.max(600, Math.round(height * 0.88));
    }
  }
  throw new Error(`Could not build a JPEG between ${minBytes} and ${maxBytes} bytes.`);
}

async function noisyPng(minBytes: number): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  let width = 2200;
  let height = 2200;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const raw = Buffer.allocUnsafe(width * height * 3);
    randomFillSync(raw);
    const bytes = await sharp(raw, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
    if (bytes.length >= minBytes) return bytes;
    width = Math.round(width * 1.15);
    height = Math.round(height * 1.15);
  }
  throw new Error(`Could not build a PNG of at least ${minBytes} bytes.`);
}

async function riderToken(handleV1: typeof import("../src/lib/v1/router").handleV1): Promise<string> {
  const login = await handleV1(
    new Request("http://127.0.0.1/api/v1/rider/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "9000000004", pin: "2468" }),
    }),
    ["rider", "auth"],
  );
  const body = (await login.json()) as { ok: boolean; data?: { token: string }; error?: { message: string } };
  assert.equal(body.ok, true, body.error?.message);
  return body.data?.token || "";
}

async function openDrop(): Promise<{ orderId: number; otp: string; riderId: number }> {
  const { sqlite, getDb, nowIso, delivery, schema } = await ready;
  const lucknow = sqlite.prepare("SELECT id FROM cities WHERE slug = 'lucknow'").get() as { id: number };
  const rider = sqlite.prepare("SELECT id FROM riders WHERE phone = '919000000004'").get() as { id: number };
  sqlite.prepare("UPDATE riders SET online = 1, active = 1 WHERE id = ?").run(rider.id);
  const inserted = getDb().insert(schema.orders).values({
    number: `CM-POD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    publicToken: `pod-${Date.now()}-${Math.random()}`,
    cityId: lucknow.id,
    addressLine: "12 Gomti Nagar site road",
    pincode: "226010",
    paymentMethod: "cod",
    subtotalPaise: 20000,
    totalPaise: 20000,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }).run();
  const orderId = Number(inserted.lastInsertRowid);
  getDb().insert(schema.orderItems).values({ orderId, name: "Door hinge", qty: 1, unitPaise: 20000, weightGrams: 100 }).run();
  const assigned = delivery.assignRider(orderId, rider.id, "test", "manual");
  assert.equal(assigned.ok, true, assigned.ok ? "" : assigned.error);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "ACCEPTED", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "AT_WAREHOUSE", { actor: "test" }).ok, true);
  const { handoverForPickup } = await import("./handover-helper");
  await handoverForPickup(orderId, rider.id);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "PICKED_UP", { actor: "test" }).ok, true);
  assert.equal(delivery.transitionDelivery(orderId, rider.id, "OUT_FOR_DELIVERY", { actor: "test" }).ok, true);
  const { revealPodOtp } = await import("../src/lib/pod-security");
  const otp = revealPodOtp(orderId);
  return { orderId, otp, riderId: rider.id };
}

describe("rider POD photo uploads", { concurrency: false }, () => {
  test("preparePodPhoto rotates, shrinks, and rejects non-images", async () => {
    const sharp = (await import("sharp")).default;
    const raw = Buffer.allocUnsafe(2000 * 1200 * 3);
    randomFillSync(raw);
    const original = await sharp(raw, { raw: { width: 2000, height: 1200, channels: 3 } })
      .jpeg({ quality: 90 })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const prepared = await preparePodPhoto(original, "image/jpeg");
    const meta = await sharp(prepared.bytes).metadata();
    assert.equal(prepared.contentType, "image/jpeg");
    assert.ok((meta.width || 0) <= POD_MAX_EDGE);
    assert.ok((meta.height || 0) <= POD_MAX_EDGE);
    assert.equal(meta.orientation, undefined);
    assert.ok(prepared.bytes.length < original.length);
    await assert.rejects(() => preparePodPhoto(Buffer.from("%PDF-1.4 not an image"), "application/pdf"), (error: unknown) => {
      return Boolean(error && typeof error === "object" && "code" in error && error.code === "POD_PHOTO_INVALID");
    });
    const huge = Buffer.alloc(POD_IMAGE_MAX_BYTES + 1, 1);
    await assert.rejects(() => preparePodPhoto(huge, "image/jpeg"), (error: unknown) => {
      return Boolean(error && typeof error === "object" && "code" in error && error.code === "POD_PHOTO_TOO_LARGE");
    });
  });

  test("5 MB phone photo is accepted and resized", async () => {
    const { handleV1, sqlite } = await ready;
    const token = await riderToken(handleV1);
    const drop = await openDrop();
    const photo = await noisyJpeg(5 * 1024 * 1024, 8 * 1024 * 1024);
    assert.ok(photo.bytes.length >= 5 * 1024 * 1024, `photo was ${photo.bytes.length} bytes`);
    const response = await handleV1(
      new Request(`http://127.0.0.1/api/v1/rider/orders/${drop.orderId}/pod`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          otp: drop.otp,
          recipient: "Ramesh",
          note: "Left at the gate",
          photoBase64: photo.bytes.toString("base64"),
          contentType: "image/jpeg",
        }),
      }),
      ["rider", "orders", String(drop.orderId), "pod"],
    );
    const body = (await response.json()) as { ok: boolean; data?: { status: string }; error?: { code: string; message: string } };
    assert.equal(response.status, 200, body.error?.message || JSON.stringify(body));
    assert.equal(body.ok, true);
    assert.equal(body.data?.status, "DELIVERED");
    const saved = sqlite.prepare("SELECT pod_photo_url as url, delivery_status as status FROM orders WHERE id = ?").get(drop.orderId) as { url: string; status: string };
    assert.equal(saved.status, "DELIVERED");
    assert.match(saved.url, /^pod-private:/);
    const { resolvePrivatePod } = await import("../src/lib/pod-security");
    const located = resolvePrivatePod(saved.url);
    assert.ok(located);
    const stored = fs.readFileSync(located!.file);
    assert.ok(stored.length < photo.bytes.length);
    const sharp = (await import("sharp")).default;
    const meta = await sharp(stored).metadata();
    assert.ok((meta.width || 0) <= POD_MAX_EDGE);
    assert.ok((meta.height || 0) <= POD_MAX_EDGE);
    assert.equal(meta.format, "jpeg");
  });

  test("12 MB photo is rejected with POD_PHOTO_TOO_LARGE in EN, HI, and Hinglish", async () => {
    const { handleV1 } = await ready;
    const token = await riderToken(handleV1);
    const drop = await openDrop();
    const huge = await noisyPng(12 * 1024 * 1024);
    assert.ok(huge.length >= 12 * 1024 * 1024);

    const english = await handleV1(
      new Request(`http://127.0.0.1/api/v1/rider/orders/${drop.orderId}/pod`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          otp: drop.otp,
          recipient: "Ramesh",
          photoBase64: huge.toString("base64"),
          contentType: "image/png",
        }),
      }),
      ["rider", "orders", String(drop.orderId), "pod"],
    );
    const englishBody = (await english.json()) as { ok: boolean; error: { code: string; message: string; messages: { en: string; hi: string; hinglish: string } } };
    assert.equal(english.status, 413);
    assert.equal(englishBody.ok, false);
    assert.equal(englishBody.error.code, "POD_PHOTO_TOO_LARGE");
    assert.equal(englishBody.error.message, POD_PHOTO_TOO_LARGE_MESSAGES.en);
    assert.deepEqual(englishBody.error.messages, POD_PHOTO_TOO_LARGE_MESSAGES);
    assert.equal(englishBody.error.message.includes("Request is too large."), false);

    const hindi = await handleV1(
      new Request(`http://127.0.0.1/api/v1/rider/orders/${drop.orderId}/pod`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", cookie: "cm_lang=hi" },
        body: JSON.stringify({
          otp: drop.otp,
          recipient: "Ramesh",
          photoBase64: huge.toString("base64"),
          contentType: "image/png",
        }),
      }),
      ["rider", "orders", String(drop.orderId), "pod"],
    );
    const hindiBody = (await hindi.json()) as { error: { message: string } };
    assert.equal(hindi.status, 413);
    assert.equal(hindiBody.error.message, POD_PHOTO_TOO_LARGE_MESSAGES.hi);

    const hinglish = await handleV1(
      new Request(`http://127.0.0.1/api/v1/rider/orders/${drop.orderId}/pod`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "accept-language": "hinglish" },
        body: JSON.stringify({
          otp: drop.otp,
          recipient: "Ramesh",
          photoBase64: huge.toString("base64"),
          contentType: "image/png",
        }),
      }),
      ["rider", "orders", String(drop.orderId), "pod"],
    );
    const hinglishBody = (await hinglish.json()) as { error: { message: string } };
    assert.equal(hinglish.status, 413);
    assert.equal(hinglishBody.error.message, POD_PHOTO_TOO_LARGE_MESSAGES.hinglish);
  });

  test("non-image POD upload is rejected with POD_PHOTO_INVALID", async () => {
    const { handleV1 } = await ready;
    const token = await riderToken(handleV1);
    const drop = await openDrop();
    const response = await handleV1(
      new Request(`http://127.0.0.1/api/v1/rider/orders/${drop.orderId}/pod`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", cookie: "cm_lang=hi" },
        body: JSON.stringify({
          otp: drop.otp,
          recipient: "Ramesh",
          photoBase64: Buffer.from("%PDF-1.4 not a photo").toString("base64"),
          contentType: "application/pdf",
        }),
      }),
      ["rider", "orders", String(drop.orderId), "pod"],
    );
    const body = (await response.json()) as { ok: boolean; error: { code: string; message: string; messages: { en: string; hi: string; hinglish: string } } };
    assert.equal(response.status, 400);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "POD_PHOTO_INVALID");
    assert.equal(body.error.message, POD_PHOTO_INVALID_MESSAGES.hi);
    assert.deepEqual(body.error.messages, POD_PHOTO_INVALID_MESSAGES);
  });

  test("multipart 5 MB photo is accepted", async () => {
    const { handleV1, sqlite } = await ready;
    const token = await riderToken(handleV1);
    const drop = await openDrop();
    const photo = await noisyJpeg(5 * 1024 * 1024, 8 * 1024 * 1024);
    const form = new FormData();
    form.set("otp", drop.otp);
    form.set("recipient", "Ramesh");
    form.set("photo", new File([new Uint8Array(photo.bytes)], "pod.jpg", { type: "image/jpeg" }));
    const response = await handleV1(
      new Request(`http://127.0.0.1/api/v1/rider/orders/${drop.orderId}/pod`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: form,
      }),
      ["rider", "orders", String(drop.orderId), "pod"],
    );
    const body = (await response.json()) as { ok: boolean; error?: { message: string } };
    assert.equal(response.status, 200, body.error?.message || JSON.stringify(body));
    const saved = sqlite.prepare("SELECT delivery_status as status FROM orders WHERE id = ?").get(drop.orderId) as { status: string };
    assert.equal(saved.status, "DELIVERED");
  });

  test("other API routes still reject bodies over 1 MB", async () => {
    const { handleV1 } = await ready;
    const token = await riderToken(handleV1);
    const payload = JSON.stringify({ lat: 26.85, lon: 80.97, pad: "x".repeat(1_000_100) });
    assert.ok(payload.length > 1_000_000);
    const response = await handleV1(
      new Request("http://127.0.0.1/api/v1/rider/location", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: payload,
      }),
      ["rider", "location"],
    );
    const body = (await response.json()) as { ok: boolean; error: { code: string; message: string } };
    assert.equal(response.status, 413);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "payload_too_large");
    assert.equal(body.error.message, "Request is too large.");
  });
});

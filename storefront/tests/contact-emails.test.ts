import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CONMART_EMAIL_LIST, CONMART_EMAILS } from "../src/lib/contact-emails";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conmart-contact-emails-"));
process.env.DATABASE_URL = `file:${path.join(dir, "store.db")}`;
process.env.ENV = "development";
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_EMAIL = "owner@conmart.in";
process.env.SECRET_KEY = "test-secret";
process.env.OTP_DEV_MODE = "true";
delete process.env.GEMINI_API_KEY;
delete process.env.NEXT_PUBLIC_SITE_URL;
delete process.env.APP_BASE_URL;

const CONTACT_PARAGRAPHS = [
  "Call or WhatsApp the store number in the footer for delivery, billing, and account questions.",
  "For a GST invoice correction, share the order number and the GSTIN that should be on the bill.",
];
const DRAFT_LABEL = "Draft — Arpit to review";
const OTHER_SLUGS = ["privacy", "terms", "refunds", "shipping", "about"];
const EMAIL_QUESTIONS = [
  "What is Conmart's email?",
  "How do I email Conmart?",
  "Conmart ka email kya hai?",
  "Conmart ko email kaise karein?",
  "कॉनमार्ट का ईमेल क्या है?",
  "कॉनमार्ट को ईमेल कैसे करें?",
];

function mailtoHrefs(html: string): string[] {
  return [...html.matchAll(/href="(mailto:[^"]+)"/g)].map((match) => match[1]);
}

async function renderPolicy(slug: string): Promise<string> {
  const { default: PolicyPage } = await import("../src/app/(shop)/policies/[slug]/page");
  const element = await PolicyPage({ params: Promise.resolve({ slug }) });
  return renderToStaticMarkup(element);
}

test("shared Conmart emails keep support first", () => {
  assert.deepEqual([...CONMART_EMAIL_LIST], ["support@conmart.in", "info@conmart.in", "sales@conmart.in"]);
  assert.equal(CONMART_EMAILS.support, "support@conmart.in");
  const page = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/policies/[slug]/page.tsx"), "utf8");
  const block = fs.readFileSync(path.join(process.cwd(), "src/components/contact-emails.tsx"), "utf8");
  const chat = fs.readFileSync(path.join(process.cwd(), "src/lib/chat-search.ts"), "utf8");
  assert.match(page, /ContactEmailBlock/);
  assert.match(block, /CONMART_EMAILS/);
  assert.match(chat, /contact-emails/);
  assert.equal(page.includes("support@conmart.in"), false);
  assert.equal(chat.includes("support@conmart.in"), false);
});

test("contact page lists the three mailto links with support first", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  getSqlite().prepare("DELETE FROM cms_pages WHERE slug = ?").run("contact");
  const html = await renderPolicy("contact");
  assert.match(html, new RegExp(DRAFT_LABEL));
  for (const paragraph of CONTACT_PARAGRAPHS) assert.match(html, new RegExp(paragraph.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.deepEqual(mailtoHrefs(html), [
    "mailto:support@conmart.in",
    "mailto:info@conmart.in",
    "mailto:sales@conmart.in",
  ]);
  const supportAt = html.indexOf("mailto:support@conmart.in");
  const infoAt = html.indexOf("mailto:info@conmart.in");
  const salesAt = html.indexOf("mailto:sales@conmart.in");
  const h1At = html.indexOf("<h1");
  const firstParagraphAt = html.indexOf(CONTACT_PARAGRAPHS[0]);
  assert.ok(h1At >= 0 && supportAt > h1At, "email block should sit under the h1");
  assert.ok(firstParagraphAt > salesAt, "email block should sit above the existing paragraphs");
  assert.ok(supportAt < infoAt && infoAt < salesAt);
  assert.match(html, />support@conmart\.in</);
  assert.match(html, />info@conmart\.in</);
  assert.match(html, />sales@conmart\.in</);
  assert.equal(/support email|sales email|info email|for support|for sales/i.test(html), false);
});

test("contact emails still show when the page text comes from cms_pages", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { getSqlite } = await import("../src/lib/db");
  bootstrap();
  getSqlite().prepare("DELETE FROM cms_pages WHERE slug = ?").run("contact");
  getSqlite()
    .prepare("INSERT INTO cms_pages (slug, title, body, seo_title, meta_description, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run("contact", "Contact", "CMS contact paragraph one.\n\nCMS contact paragraph two.", "Contact", "Contact", "2026-12-01T00:00:00.000Z");
  const html = await renderPolicy("contact");
  assert.equal(html.includes(DRAFT_LABEL), false);
  assert.match(html, /CMS contact paragraph one/);
  assert.match(html, /CMS contact paragraph two/);
  assert.equal(html.includes(CONTACT_PARAGRAPHS[0]), false);
  assert.deepEqual(mailtoHrefs(html), [
    "mailto:support@conmart.in",
    "mailto:info@conmart.in",
    "mailto:sales@conmart.in",
  ]);
});

test("other policy pages have no email block", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  bootstrap();
  for (const slug of OTHER_SLUGS) {
    const html = await renderPolicy(slug);
    assert.equal(html.includes("data-contact-emails"), false, slug);
    assert.equal(mailtoHrefs(html).length, 0, slug);
    assert.equal(html.includes("support@conmart.in"), false, slug);
    assert.equal(html.includes("info@conmart.in"), false, slug);
    assert.equal(html.includes("sales@conmart.in"), false, slug);
  }
});

test("Ask Conmart AI answers email questions with support@ in English, Hinglish, and Hindi", async () => {
  const { bootstrap } = await import("../src/lib/bootstrap");
  const { GET, POST } = await import("../src/app/api/chat/route");
  const { handleV1 } = await import("../src/lib/v1/router");
  bootstrap();

  for (const question of EMAIL_QUESTIONS) {
    const webGet = await GET(new Request(`http://127.0.0.1/api/chat?q=${encodeURIComponent(question)}&city=lucknow`));
    const webGetBody = (await webGet.json()) as { ok: boolean; reply: string };
    assert.equal(webGetBody.ok, true, question);
    assert.match(webGetBody.reply, /support@conmart\.in/, question);
    assert.equal(webGetBody.reply.includes("info@conmart.in"), false, question);
    assert.equal(webGetBody.reply.includes("sales@conmart.in"), false, question);

    const webPost = await POST(
      new Request("http://127.0.0.1/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: question, city: "lucknow" }),
      }),
    );
    const webPostBody = (await webPost.json()) as { reply: string };
    assert.match(webPostBody.reply, /support@conmart\.in/, question);

    const mobile = await handleV1(
      new Request("http://127.0.0.1/api/v1/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: question, city: "lucknow" }),
      }),
      ["chat"],
    );
    const mobileBody = (await mobile.json()) as { ok: boolean; data: { reply: string } };
    assert.equal(mobileBody.ok, true, question);
    assert.match(mobileBody.data.reply, /support@conmart\.in/, question);
  }

  const unrelated = await GET(new Request("http://127.0.0.1/api/chat?q=modular%20kitchen&city=lucknow"));
  const unrelatedBody = (await unrelated.json()) as { reply: string };
  assert.equal(unrelatedBody.reply.includes("support@conmart.in"), false);
});

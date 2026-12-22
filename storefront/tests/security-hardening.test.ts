import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { PdpDetails } from "../src/components/pdp-details";
import { sanitizeProductHtml } from "../src/lib/sanitize-product-html";
import { clientIpFromHeaders } from "../src/lib/security";

function headers(values: Record<string, string>) {
  return {
    get(name: string) {
      return values[name.toLowerCase()] ?? null;
    },
  };
}

test("clientIp prefers nginx X-Real-IP and ignores a spoofed X-Forwarded-For", () => {
  assert.equal(
    clientIpFromHeaders(
      headers({
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.1, 203.0.113.10",
      }),
    ),
    "203.0.113.10",
  );
  assert.equal(
    clientIpFromHeaders(
      headers({
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.99",
      }),
    ),
    "203.0.113.10",
  );
  assert.notEqual(
    clientIpFromHeaders(
      headers({
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.99",
      }),
    ),
    "198.51.100.99",
  );
});

test("clientIp falls back to the rightmost forwarded hop, then local", () => {
  assert.equal(
    clientIpFromHeaders(headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.20" })),
    "203.0.113.20",
  );
  assert.equal(clientIpFromHeaders(headers({})), "local");
  assert.equal(clientIpFromHeaders(headers({ "x-real-ip": "not an ip" })), "local");
});

test("product details_html sanitizer keeps formatting and strips XSS", () => {
  const dirty = `
    <p>Safe copy</p>
    <div style="color:red"><strong>Bold</strong> <em>italic</em></div>
    <h3>Specs</h3>
    <ul><li>One</li></ul>
    <table><thead><tr><th>A</th></tr></thead><tbody><tr><td>B</td></tr></tbody></table>
    <a href="https://conmart.in/p/cement">Cement</a>
    <a href="javascript:alert(1)">bad</a>
    <a href="data:text/html,hi">data</a>
    <script>alert(1)</script>
    <iframe src="https://evil.example"></iframe>
    <object data="https://evil.example"></object>
    <embed src="https://evil.example" />
    <svg onload="alert(1)"><circle /></svg>
    <style>body{background:red}</style>
    <img src="https://evil.example/x.png" onerror="alert(1)" />
    <p onclick="alert(1)">click</p>
  `;
  const clean = sanitizeProductHtml(dirty);
  assert.match(clean, /<p>Safe copy<\/p>/);
  assert.match(clean, /<strong>Bold<\/strong>/);
  assert.match(clean, /<em>italic<\/em>/);
  assert.match(clean, /<h3>Specs<\/h3>/);
  assert.match(clean, /<ul><li>One<\/li><\/ul>/);
  assert.match(clean, /<table>/);
  assert.match(clean, /href="https:\/\/conmart.in\/p\/cement"/);
  assert.equal(clean.includes("<script"), false);
  assert.equal(clean.includes("<iframe"), false);
  assert.equal(clean.includes("<object"), false);
  assert.equal(clean.includes("<embed"), false);
  assert.equal(clean.includes("<svg"), false);
  assert.equal(clean.includes("<style"), false);
  assert.equal(clean.includes("javascript:"), false);
  assert.equal(clean.includes("data:"), false);
  assert.equal(clean.includes("onclick"), false);
  assert.equal(clean.includes("onerror"), false);
  assert.equal(clean.includes("onload"), false);
  assert.equal(clean.includes("style="), false);
  assert.equal(/<img/i.test(clean), false);

  const rendered = renderToString(
    createElement(PdpDetails, { detailsHtml: dirty, fallbackLabel: "Details" }),
  );
  assert.equal(rendered.includes("<script"), false);
  assert.equal(rendered.includes("javascript:"), false);
  assert.match(rendered, /Safe copy/);
});

test("ops login does not prefill a staff code", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/components/ops/pin-login.tsx"), "utf8");
  assert.equal(source.includes("staff[0]"), false);
  assert.match(source, /useState\(""\)/);
  assert.match(source, /placeholder=\{t\("ops_staff_code"\)\}/);
});

test("2FA setup secret is not passed in the URL", () => {
  const actions = fs.readFileSync(path.join(process.cwd(), "src/lib/actions/admin.ts"), "utf8");
  const settings = fs.readFileSync(path.join(process.cwd(), "src/app/admin/(panel)/settings/page.tsx"), "utf8");
  assert.equal(actions.includes("?totp="), false);
  assert.equal(actions.includes("settings?totp"), false);
  assert.match(actions, /redirect\("\/admin\/settings"\)/);
  assert.equal(settings.includes("totp?:"), false);
  assert.match(settings, /pendingTotpSetupKey/);
  assert.match(settings, /decryptSecret/);
});

import assert from "node:assert/strict";
import test from "node:test";
import robots from "../src/app/robots";

const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
  "Bytespider",
  "Amazonbot",
  "Meta-ExternalAgent",
];

test("robots.txt matches the live Conmart crawl rules and sitemap", () => {
  const doc = robots();
  assert.equal(doc.sitemap, "https://www.conmart.in/sitemap.xml");
  assert.ok(Array.isArray(doc.rules));
  const rules = doc.rules as { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] }[];
  const star = rules.find((rule) => rule.userAgent === "*");
  assert.ok(star);
  assert.equal(star?.allow, "/");
  assert.deepEqual(star?.disallow, ["/admin", "/ops", "/desk", "/rider", "/api", "/account", "/c/*?*"]);
  for (const agent of AI_CRAWLERS) {
    const rule = rules.find((item) => item.userAgent === agent);
    assert.ok(rule, `${agent} should be listed`);
    assert.equal(rule?.disallow, "/");
  }
});

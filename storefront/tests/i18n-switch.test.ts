import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { t } from "../src/lib/i18n";
import { displayEventNote, displayRelatedReason, displaySeededBanner, displayStatus } from "../src/lib/i18n/status";
import { formatWhen } from "../src/lib/money";
import { translateFlash } from "../src/lib/i18n/flash";
import { hooterCopy, HOOTER_TEXT } from "../src/lib/hooter-text";
import { answerChatQuestion } from "../src/lib/chat-search";

test("language switch writes the cookie and refreshes server-rendered text", () => {
  const language = fs.readFileSync(path.join(process.cwd(), "src/components/language.tsx"), "utf8");
  assert.match(language, /document\.cookie/);
  assert.match(language, /router\.refresh\(\)/);
  assert.equal(language.includes("router.push"), false);
  const checkout = fs.readFileSync(path.join(process.cwd(), "src/components/checkout-form.tsx"), "utf8");
  assert.match(checkout, /defaultValue=\{defaults\.name\}/);
  assert.match(checkout, /t\("checkout_title"\)|t\("name"\)/);
  assert.equal(checkout.includes("key={lang}"), false);
  const shop = fs.readFileSync(path.join(process.cwd(), "src/components/shop-chrome.tsx"), "utf8");
  assert.match(shop, /data-shop-menu/);
  assert.match(shop, /LanguageSwitch/);
  assert.equal(shop.includes('className="cm-page hidden max-h-64'), false);
});

test("status codes and timeline notes translate at display time", () => {
  assert.equal(displayStatus("en", "placed"), "Placed");
  assert.equal(displayStatus("hi", "placed"), "नया ऑर्डर");
  assert.equal(displayStatus("hinglish", "placed"), "Naya order");
  assert.equal(displayStatus("hi", "ASSIGNED"), t("hi", "status_assigned"));
  assert.equal(displayStatus("hi", "AT_WAREHOUSE"), t("hi", "status_at_warehouse"));
  assert.equal(displayStatus("hinglish", "OUT_FOR_DELIVERY"), t("hinglish", "status_ofd"));
  assert.equal(displayStatus("hi", "UNASSIGNED"), t("hi", "status_unassigned"));
  assert.equal(displayEventNote("hi", "Accepted at store"), t("hi", "note_accepted_store"));
  assert.equal(displayEventNote("hinglish", "No online free rider with a fitting vehicle."), t("hinglish", "note_no_free_rider"));
  assert.equal(translateFlash("hi", "No online rider matched the radius, load, and capacity rules."), t("hi", "note_no_radius_rider"));
  assert.equal(displayStatus("en", "ASSIGNED"), "Assigned");
});

test("hooter copy follows the staff language and keeps Hinglish source text", () => {
  assert.equal(Object.keys(HOOTER_TEXT).length, 27);
  assert.equal(HOOTER_TEXT.cancelled, "Order cancel ho gaya");
  assert.deepEqual(hooterCopy("hinglish"), { ...HOOTER_TEXT });
  assert.equal(hooterCopy("en").cancelled, "This order was cancelled");
  assert.equal(hooterCopy("hi").newOrder, "नया ऑर्डर आया");
  const riderJobs = fs.readFileSync(path.join(process.cwd(), "src/components/rider-jobs.tsx"), "utf8");
  assert.equal(riderJobs.includes("use client"), false);
  assert.equal(riderJobs.includes('from "@/components/language"'), false);
  assert.match(riderJobs, /hooter_cancelled/);
  const hooter = fs.readFileSync(path.join(process.cwd(), "src/components/order-hooter.tsx"), "utf8");
  assert.match(hooter, /hooterCopy/);
  assert.match(hooter, /useLang/);
});

test("language help answers in the language of the question", () => {
  const english = answerChatQuestion("How do I change the language?");
  assert.match(english.reply, /menu at the top/);
  assert.match(english.reply, /footer/);
  const hindi = answerChatQuestion("भाषा कैसे बदलें?");
  assert.match(hindi.reply, /मेनू/);
  assert.match(hindi.reply, /फ़ुटर/);
  const hinglish = answerChatQuestion("bhasha kaise badle");
  assert.match(hinglish.reply, /menu kholo/);
  assert.match(hinglish.reply, /footer/);
});

test("language pages stay private and are not given language URLs", () => {
  const proxy = fs.readFileSync(path.join(process.cwd(), "src/proxy.ts"), "utf8");
  assert.match(proxy, /Vary/);
  const layout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
  assert.match(layout, /<html lang="en"/);
});

test("display helpers translate notes, banners, and Hindi dates without changing English dates", () => {
  const iso = "2026-12-22T17:56:00.000Z";
  assert.equal(formatWhen(iso), formatWhen(iso, "en"));
  assert.equal(formatWhen(iso, "hinglish"), formatWhen(iso));
  assert.match(formatWhen(iso), /Dec/);
  assert.match(formatWhen(iso, "hi"), /दिसंबर/);
  assert.equal(formatWhen(iso, "hi").includes("Dec"), false);
  assert.equal(displayEventNote("hi", "Assigned DEMO E-rickshaw"), "DEMO E-rickshaw को असाइन किया");
  assert.equal(displayEventNote("hinglish", "Assigned DEMO E-rickshaw (offline)"), "DEMO E-rickshaw ko assign kiya (offline)");
  assert.equal(displayEventNote("hi", "POD Ramesh"), "Ramesh ने लिया");
  assert.equal(displayEventNote("hinglish", "POD Ramesh"), "Ramesh ne liya");
  assert.equal(displayEventNote("hi", "Dispatch DP-12: Raju · UP32"), "डिस्पैच DP-12: Raju · UP32");
  assert.equal(displayEventNote("en", "cod"), "COD");
  assert.equal(displayEventNote("en", "Assigned Raju"), "Assigned Raju");
  assert.equal(displayRelatedReason("hi", "More from this category"), "इस श्रेणी से और");
  assert.equal(displayRelatedReason("en", "To protect the work from damp"), "To protect the work from damp");
  assert.equal(displaySeededBanner("hi", "GST invoice on every order."), "हर ऑर्डर पर GST बिल।");
  assert.equal(displaySeededBanner("hi", "For contractors who need the bill with the material."), "उन ठेकेदारों के लिए जिन्हें माल के साथ बिल चाहिए।");
  assert.equal(displaySeededBanner("hinglish", "Plumbing, electrical, paint, tools. Check your pincode first."), "Plumbing, electrical, paint, tools. Pehle pincode check karein.");
  assert.equal(displaySeededBanner("hi", "Admin typed this"), "Admin typed this");
  assert.equal(t("hi", "cod"), "डिलीवरी पर नकद (COD)");
  assert.equal(t("hi", "delivery_badge"), "60 मिनट में डिलीवरी");
  assert.equal(t("hinglish", "help_reply_pin").includes("andaazan delivery time"), true);
  assert.equal(t("en", "delivery_in", { time: "60 minutes" }), "Delivery in 60 minutes");
  assert.equal(t("hi", "delivery_short"), "60 मिनट");
  assert.equal(t("hinglish", "delivery_short"), "60 min");
});

test("coral buttons keep at least 4.5:1 contrast", () => {
  const files = [
    "src/app/admin/(panel)/orders/[id]/page.tsx",
    "src/components/admin-import.tsx",
    "src/components/checkout-form.tsx",
  ];
  for (const file of files) {
    const text = fs.readFileSync(path.join(process.cwd(), file), "utf8");
    assert.equal(text.includes("bg-amber"), false, file);
    assert.equal(/bg-coral[^-]/.test(text), false, file);
    assert.equal(text.includes("bg-coral-dk") && text.includes("text-navy") && text.includes("bg-coral-dk") && /bg-coral-dk[^"]*text-navy/.test(text), false, file);
  }
});

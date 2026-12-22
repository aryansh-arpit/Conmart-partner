import assert from "node:assert/strict";
import test from "node:test";
import { dictionaryKeys, missingKeys, t } from "../src/lib/i18n";
import { en } from "../src/lib/i18n/en";
import { hi } from "../src/lib/i18n/hi";
import { hinglish } from "../src/lib/i18n/hinglish";
import { htmlLang, parseLang, defaultStaffLang } from "../src/lib/i18n/langs";
import { translateFlash } from "../src/lib/i18n/flash";
import { looksLikeLanguageQuestionForTest } from "../src/lib/chat-search";

test("dictionary keys match across English, Hindi and Hinglish", () => {
  const keys = dictionaryKeys();
  assert.ok(keys.length > 100);
  assert.deepEqual(missingKeys("en"), []);
  assert.deepEqual(missingKeys("hi"), []);
  assert.deepEqual(missingKeys("hinglish"), []);
  assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort());
  assert.deepEqual(Object.keys(hinglish).sort(), Object.keys(en).sort());
  for (const key of keys) {
    assert.ok(en[key].length > 0, key);
    assert.ok(hi[key].length > 0, key);
    assert.ok(hinglish[key].length > 0, key);
  }
});

test("t interpolates and html lang tags are correct", () => {
  assert.equal(t("en", "pincode_ok", { pin: "226001", city: "Lucknow", timing: "60 min" }), "We deliver to 226001, Lucknow. Aim: 60 min.");
  assert.equal(htmlLang("en"), "en");
  assert.equal(htmlLang("hi"), "hi");
  assert.equal(htmlLang("hinglish"), "hi-Latn");
  assert.equal(parseLang("hinglish", "en"), "hinglish");
  assert.equal(parseLang("nope", "en"), "en");
  assert.equal(defaultStaffLang("ops"), "hinglish");
  assert.equal(defaultStaffLang("desk"), "en");
  assert.equal(defaultStaffLang("rider"), "en");
  assert.equal(defaultStaffLang("admin"), "en");
});

test("server flash messages translate at display time", () => {
  assert.equal(translateFlash("en", "Order accepted"), "Order accepted");
  assert.equal(translateFlash("hi", "Order accepted"), "ऑर्डर स्वीकार हुआ");
  assert.equal(translateFlash("hinglish", "Order accepted"), "Order accepted");
  assert.equal(translateFlash("en", "Unknown warehouse note"), "Unknown warehouse note");
});

test("language help questions are detected", () => {
  assert.equal(looksLikeLanguageQuestionForTest("How do I change the language?"), true);
  assert.equal(looksLikeLanguageQuestionForTest("bhasha kaise badle"), true);
  assert.equal(t("hi", "status_placed"), "नया ऑर्डर");
  assert.equal(t("hinglish", "hooter_cancelled"), "Order cancel ho gaya");
  assert.equal(looksLikeLanguageQuestionForTest("भाषा कैसे बदलें"), true);
  assert.equal(looksLikeLanguageQuestionForTest("cement 50kg"), false);
});

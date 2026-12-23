import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compareLiveUrgency,
  liveOrderTitle,
  liveOrdersBarLabel,
  livePillHref,
  livePillLabel,
  mostUrgentLiveOrder,
  type LiveOrderLite,
} from "../src/lib/live-order-rank";

function order(partial: Partial<LiveOrderLite> & Pick<LiveOrderLite, "id" | "number" | "step">): LiveOrderLite {
  return {
    statusLabel: partial.statusLabel || partial.step,
    etaState: "on_time",
    etaText: "Arriving in 20 min",
    firstItemName: "Cement",
    firstItemImage: "/uploads/p.jpg",
    moreCount: 0,
    placedAt: "2026-12-23T10:00:00.000Z",
    trackPath: `/orders/${partial.id}/track`,
    ...partial,
  };
}

test("live order urgency prefers out for delivery, then overdue, then the furthest step", () => {
  const placed = order({ id: 1, number: "CM1", step: "placed", statusLabel: "Placed" });
  const packed = order({ id: 2, number: "CM2", step: "packed", statusLabel: "Packed", placedAt: "2026-12-23T11:00:00.000Z" });
  const late = order({ id: 3, number: "CM3", step: "confirmed", statusLabel: "Confirmed", etaState: "overdue" });
  const ofd = order({ id: 4, number: "CM10007", step: "out_for_delivery", statusLabel: "Packed" });
  const ranked = [placed, packed, late, ofd].sort(compareLiveUrgency);
  assert.deepEqual(ranked.map((row) => row.number), ["CM10007", "CM3", "CM2", "CM1"]);
  assert.equal(mostUrgentLiveOrder([placed, packed, late, ofd])?.number, "CM10007");
  assert.equal(mostUrgentLiveOrder([placed, packed])?.number, "CM2");
});

test("grouped bar and live pill copy stay in EN, HI, and Hinglish", () => {
  const packed = order({ id: 7, number: "CM10007", step: "packed", statusLabel: "Packed" });
  const second = order({ id: 8, number: "CM10008", step: "placed", statusLabel: "Placed" });
  const third = order({ id: 9, number: "CM10009", step: "confirmed", statusLabel: "Confirmed" });
  const cement = { ...packed, firstItemName: "UltraTech Cement" };
  assert.equal(liveOrdersBarLabel("en", [cement, second, third]), "3 live orders · UltraTech Cement · Packed");
  assert.equal(liveOrdersBarLabel("en", [cement]), "1 live order · UltraTech Cement · Packed");
  assert.equal(
    liveOrdersBarLabel("hi", [
      { ...cement, statusLabel: "पैक हुआ" },
      { ...second, statusLabel: "ऑर्डर हुआ" },
      { ...third, statusLabel: "पुष्टि हुई" },
    ]),
    "3 लाइव ऑर्डर · UltraTech Cement · पैक हुआ",
  );
  assert.equal(
    liveOrdersBarLabel("hinglish", [
      { ...cement, statusLabel: "Pack ho gaya" },
      { ...second, statusLabel: "Order ho gaya" },
    ]),
    "2 live orders · UltraTech Cement · Pack ho gaya",
  );
  assert.equal(liveOrderTitle("en", { ...cement, moreCount: 2 }), "UltraTech Cement +2 more");
  assert.equal(liveOrderTitle("hi", { ...cement, moreCount: 1 }), "UltraTech Cement +1 और");
  assert.equal(liveOrderTitle("hinglish", { ...cement, moreCount: 1 }), "UltraTech Cement +1 aur");
  assert.equal(livePillLabel("en", 1), "Live");
  assert.equal(livePillLabel("en", 2), "Live 2");
  assert.equal(livePillLabel("hi", 1), "लाइव");
  assert.equal(livePillLabel("hi", 3), "लाइव 3");
  assert.equal(livePillLabel("hinglish", 2), "Live 2");
  assert.equal(livePillHref([packed]), "/orders/7/track");
  assert.equal(livePillHref([packed, second]), "/track");
});

test("home and account use the collapsed live-orders bar, and chrome owns one shared pill poll", () => {
  const home = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/page.tsx"), "utf8");
  const account = fs.readFileSync(path.join(process.cwd(), "src/app/(shop)/account/page.tsx"), "utf8");
  const strip = fs.readFileSync(path.join(process.cwd(), "src/components/live-orders-strip.tsx"), "utf8");
  const chrome = fs.readFileSync(path.join(process.cwd(), "src/components/shop-chrome.tsx"), "utf8");
  const store = fs.readFileSync(path.join(process.cwd(), "src/lib/live-orders-store.ts"), "utf8");
  assert.match(home, /LiveOrdersStrip/);
  assert.match(account, /LiveOrdersStrip/);
  assert.match(strip, /aria-expanded=\{open\}/);
  assert.match(strip, /useState\(false\)/);
  assert.match(strip, /data-live-orders-toggle/);
  assert.match(strip, /rotate-180/);
  assert.equal(strip.includes("/api/v1/me/orders/active"), false);
  assert.match(chrome, /LiveOrderPill/);
  assert.match(store, /\/api\/v1\/me\/orders\/active/);
  assert.match(store, /pollSeconds/);
  const pill = fs.readFileSync(path.join(process.cwd(), "src/components/live-order-pill.tsx"), "utf8");
  assert.match(pill, /data-live-pill="1"/);
  assert.match(pill, /cm-live-dot/);
  assert.match(pill, /top: 0/);
  assert.match(pill, /rounded-t-md/);
  assert.equal(pill.includes("100% + 42px"), false);
  assert.equal(pill.includes("bottom: \"11px\""), false);
  assert.match(chrome, /<LiveOrderPill lang=\{lang\} loggedIn=\{loggedIn\} \/>/);
  assert.match(chrome, /relative z-20 flex w-\[76px\][\s\S]*<LiveOrderPill/);
  const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  assert.match(css, /data-live-pill="1"/);
  assert.match(css, /8rem/);
  assert.match(css, /main > div/);
});

test("collapsed live-orders markup starts closed", async () => {
  const { LiveOrdersStrip } = await import("../src/components/live-orders-strip");
  const html = renderToStaticMarkup(createElement(LiveOrdersStrip, { lang: "en", loggedIn: true }));
  assert.equal(html, "");
});

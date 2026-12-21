import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BannerCarousel } from "../src/components/banners";
import type { HomeBanner } from "../src/lib/home-feed";

function banner(overrides: Partial<HomeBanner> & Pick<HomeBanner, "id" | "title">): HomeBanner {
  return {
    subtitle: "",
    imageUrl: "",
    ctaLabel: "",
    ctaLink: "/",
    startsAt: null,
    endsAt: null,
    ...overrides,
  };
}

test("image banners without a CTA omit the caption overlay", () => {
  const html = renderToStaticMarkup(
    createElement(BannerCarousel, {
      banners: [banner({ id: 1, title: "Designed hero", subtitle: "Hidden copy", imageUrl: "/hero.jpg" })],
    }),
  );
  assert.match(html, /src="\/hero\.jpg"/);
  assert.match(html, /alt="Designed hero - Conmart site delivery in Lucknow"/);
  assert.equal(html.includes("Hidden copy"), false);
  assert.equal(html.includes("from-black/70"), false);
  assert.equal(html.includes("<p"), false);
});

test("image banners with a CTA still show the overlay", () => {
  const html = renderToStaticMarkup(
    createElement(BannerCarousel, {
      banners: [banner({ id: 2, title: "Shop cement", subtitle: "Site delivery", imageUrl: "/cement.jpg", ctaLabel: "Shop now" })],
    }),
  );
  assert.match(html, /Shop cement/);
  assert.match(html, /Site delivery/);
  assert.match(html, /Shop now/);
  assert.match(html, /from-black\/70/);
});

test("banners without an image still render title and subtitle", () => {
  const html = renderToStaticMarkup(
    createElement(BannerCarousel, {
      banners: [banner({ id: 3, title: "Gradient banner", subtitle: "No photo" })],
    }),
  );
  assert.match(html, /Gradient banner/);
  assert.match(html, /No photo/);
  assert.match(html, /from-black\/70/);
  assert.equal(html.includes("<img"), false);
});

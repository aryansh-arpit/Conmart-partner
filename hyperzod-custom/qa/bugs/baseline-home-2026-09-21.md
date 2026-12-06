# CONMART LKO homepage baseline — 2026-09-21

Viewport: 1280×800. URL: https://conmart.hyperzod.me/en

- **Homepage:** PASS with P3 known branding-image issues. Recommended products, category sections, footer, and header load; top store/profile image is a gray placeholder and footer `Site logo` is broken. Homepage console had no app errors; Rewardful warning observed.
- **Carousel/banners:** PASS with P3 edge-clipping issue. Five banner images load and the next arrow advances; the multi-card track shows partial cards at viewport edges.
- **Pincode/location:** PARTIAL/FAIL for direct valid search. Existing current address shows Lucknow 226001. Searching `226001` returns “No results found”; `000000` also correctly returns no results. The drawer is area/street search rather than a clear pincode field.

Key screenshots:
- `/workspace/qa/screenshots/2026-09-21_home_desktop.png`
- `/workspace/qa/screenshots/2026-09-21_carousel.png`
- `/workspace/qa/screenshots/2026-09-21_carousel_next.png`
- `/workspace/qa/screenshots/2026-09-21_pincode_gate.png`
- `/workspace/qa/screenshots/2026-09-21_pincode_result.png`
- `/workspace/qa/screenshots/2026-09-21_pincode_invalid.png`

See `baseline-full-2026-09-21.md` for full catalog, PDP, cart, checkout/login, admin, and image-orientation findings.

# Conmart Help chat widget (CM-CHAT v1)

**Status: built and tested headlessly only. Not applied live.**

## Files
| File | Where it goes |
|---|---|
| `chat.html` | Hyperzod **Global Custom HTML Footer**. Paste it straight after the existing `footer-full.html` content (`<script id="conmart-footer-v3">...`). It's one `<script id="conmart-chat">` tag. |
| `chat.css` | Add to the end of the **Global Custom CSS**. It starts with a blank line and `/* CM-CHAT v1 */`. |
| `chat-src/chat.js` | Readable source. Edit this, then rebuild. |
| `chat-src/build.js` | Build: `node chat-src/build.js`. It runs terser, turns `</` into `<\/`, checks the rules (ASCII only, no backticks, `<!--`, tabs or `</`) and prints the char counts. |
| `pw/chattest.js` | Playwright test at 1280 and 390 (`cd pw && node chattest.js`). |

Sizes: minified JS 3,294 chars. `chat.html` is 3,329 chars. Footer total is 6,044 + 3,329 = **9,373** (limit about 10,000).

## Contact placeholders (swap these tomorrow)
Line 3 of `chat-src/chat.js`, which is also the start of the minified code in `chat.html`:
```js
var WA="91XXXXXXXXXX", TF="1800XXXXXXX";
```
- `WA`: WhatsApp number in international format, **digits only**, with no `+`, spaces or dashes. Example: `919876543210`. The button opens `https://wa.me/<WA>?text=Hi%20Conmart%2C%20I%20need%20help` in a new tab.
- `TF`: toll-free number. Example: `18001234567`. It's used as `tel:<TF>`.
- Any value that still contains `XXXX` hides its button. If both are placeholders, the whole button row is hidden.

**Quick swap (no rebuild needed):** in `chat.html`, find and replace the literal strings `"91XXXXXXXXXX"` and `"1800XXXXXXX"`. Each appears exactly once. Keep the same length or close to it, because the footer is near its 10k limit. Or edit `chat-src/chat.js` and run `node chat-src/build.js`.

Test override (tests only; don't ship this): define `window.cmChatTest={WA:"919999999999",TF:"18001234567"}` before the script runs.

## Behaviour notes
- The bubble is `position:fixed`, bottom-right. Every 500 ms the JS measures the visible `#ProceedToCheckoutBottomFixedContainer` (desktop, 73 px tall) and the mobile fixed Checkout pill (`.merchant-page>.v-btn--fixed`, top at 112 px from the bottom). It then sets bottom = bar height + 18 px, which is 91 px on desktop and 130 px on mobile. With no cart bar the bubble sits 18 px from the bottom.
- z-index is 10000. That's above the site's sticky headers (9997 to 9999) and below the navigation drawers (19999), Vuetify dialogs (99999) and the mobile Checkout pill (99999).
- Open/closed state is kept only in memory. The node is built once (`window.cmChat` guard) and put back on `document.body` if something removes it.
- "Check my pincode" answers, then after 0.9 s closes the chat, clicks `.cm-pin-bar`/`.cm-pd-bar` if the card is collapsed, and scrolls `#conmart-pincode-checker` to the centre of the screen.
- Free-text keywords are checked in this order: cancel/radd, return/refund/wapas/vapas/kharab, track/status/kahan, pin/area, pay/cod/upi/cash/paise, bulk/contractor/quote/thok, delivery/time/kab/jaldi. Anything else gets "I'll connect you to our team" and the contact buttons pulse.

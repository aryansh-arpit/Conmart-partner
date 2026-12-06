/* Conmart storefront bundle - inline Page Builder "Custom Code" block variant (no external URLs).
 *  Shipped as block.html: CSS in @supports (global), this file (minified) in an inert <script type="text/plain" id="cm-block">,
 *  started by an <img src="data:," onerror> bootstrap that copies it into a real <script> once (window.cmBoot guard).
 *  Runs: pincode checker card + collapse, search placeholder animation, banner no-click, support chat, weather bar
 *  (+ rain header swap "Delivery in 60 minutes" -> "75-90 minutes" via html[data-cm-wx=rain] CSS, + falling rain drops #cm-rain).
 *  Plain ES5, no dependencies. Non-ASCII text is written as \u escapes on purpose. */
(function () {
'use strict';

/* ======================= CONFIG: edit here ======================= */

// Support contact numbers. Digits only. WhatsApp includes the country code (91...).
// Any value that still contains "XXXX" keeps its chat button hidden.
var SUPPORT_WHATSAPP = "91XXXXXXXXXX";
var SUPPORT_TOLLFREE = "1800XXXXXXX";

// Served cities. Adding a city = adding one entry.
//   pins:     [firstPincode, howManyConsecutive] ranges we deliver to (confirmed)
//   prefixes: pincode prefixes that "probably" belong to this city (soft yes, confirm at checkout)
//   lat/lon:  used by the weather bar
var DEFAULT_CITY = 'lucknow';
var CITIES = {
  lucknow: {
    name: 'Lucknow', store: 'CONMART LKO', hub: 'Hazratganj', radius: '20 km',
    lat: 26.85, lon: 80.95,
    pins: [[226001,31],[226101,4],[226201,3],[226301,3],[227105,1],[227107,1],[227111,1],[227115,2],[227125,1],[227305,1],[227405,1],[227809,1]],
    prefixes: ['226']
  }
  // , kanpur: { name:'Kanpur', store:'CONMART KNP', hub:'...', radius:'20 km', lat:26.45, lon:80.33, pins:[[208001,27]], prefixes:['208'] }
};

var WX_CACHE_MIN = 20;         // weather cache (sessionStorage), minutes
var WX_HOT_C = 40;             // >= this: hot message
var WX_COLD_C = 8;             // <= this: cold message
var RAIN_ETA = '75\u201390 minutes'; // replaces "60 minutes" in header text while raining

/* ================================================================ */

var W = window, D = document;
if (W.cmBundle) return; W.cmBundle = 1;
// Keep the old inline footer scripts from double-running if both are ever present.
W.cmFooterV3 = 1; W.cmChat = 1; W.cmPinDrop = 1;
// Old live footer scripts: the binder polls for #cm-pin-form and conmart-pin-drop grabs #conmart-pincode-checker
// if it contains #cm-pin-form. Our form uses a different id (cm-pin-f), so neither ever attaches to our card.
// conmart-pin-drop's injected <style> is emptied (it only re-appends when disconnected, so empty stays empty).
function killOld() {
  var o = D.getElementById('conmart-pin-drop-css'); if (o && o.textContent) o.textContent = '';
}

var PIN_KEY = 'conmart_serviceable_pincode';
var LOG = /[?&]cmdebug=1/.test(location.search) ? function () { try { console.log.apply(console, ['[cm]'].concat([].slice.call(arguments))); } catch (e) {} } : function () {};

// tiny DOM helpers (each call minifies to a 1-letter function instead of the long method name)
function sa(e, k, v) { e.setAttribute(k, v); }
function ap(p, c) { return p.appendChild(c); }
function on(e, t, f, c) { e.addEventListener(t, f, c); }
function el(tag, cls, t) { var e = D.createElement(tag); if (cls) e.className = cls; if (t) e.textContent = t; return e; }
function byId(x) { return D.getElementById(x); }
function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }
function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) {} return null; }

/* ---------- city lookup ---------- */
var PIN_INDEX = {};
Object.keys(CITIES).forEach(function (k) {
  CITIES[k].key = k;
  (CITIES[k].pins || []).forEach(function (r) { for (var n = 0; n < r[1]; n++) PIN_INDEX[r[0] + n] = k; });
});
// returns {city, sure} or null
function lookupPin(p) {
  if (!/^\d{6}$/.test(p)) return null;
  if (PIN_INDEX[p]) return { city: CITIES[PIN_INDEX[p]], sure: true };
  for (var k in CITIES) { var pr = CITIES[k].prefixes || []; for (var i = 0; i < pr.length; i++) if (p.indexOf(pr[i]) === 0) return { city: CITIES[k], sure: false }; }
  return null;
}
var lastPin = '';
function savedPin() { var p = ls(PIN_KEY) || ''; return /^\d{6}$/.test(p) ? p : lastPin; }
function currentCity() { var m = lookupPin(savedPin()); return m ? m.city : CITIES[DEFAULT_CITY]; }
function cityNames() { return Object.keys(CITIES).map(function (k) { return CITIES[k].name; }).join(' / '); }
W.cmCity = currentCity; // handy for debugging

/* ---------- CSS: copy the block's inline <style> into <head> so it survives SPA navigation away from Home ---------- */
var started = false;
function start() { if (started) return; started = true; safe(pinFeatures, 'pin'); safe(searchAnim, 'search'); safe(bannerNoClick, 'banner'); safe(chat, 'chat'); safe(weather, 'weather'); }
function safe(fn, n) { try { fn(); } catch (e) { LOG('feature failed', n, e); } }
function css() {
  if (D.getElementById('cm-css')) return;
  // by id (raw injection) or by marker (Hyperzod's CustomHTML strips style ids and re-emits one merged <style>)
  var src = D.getElementById('cm-block-css'), a = D.getElementsByTagName('style'), i;
  for (i = 0; !src && i < a.length; i++) if (a[i].textContent.indexOf('#cm-blk-css') >= 0) src = a[i];
  if (!src) return;
  var st = D.createElement('style'); st.id = 'cm-css'; st.textContent = src.textContent;
  ap(D.head || D.documentElement, st);
}
// (started at the very end of the file, after every var/const table below is initialised)

/* ================= 1. pincode card + collapse ================= */
var pinBox, pinMsg, pinInp;
function pinFeatures() {
  var box = el('div', 'cm-pin-wrap cm-pin-top'); box.id = 'conmart-pincode-checker';
  var inner = el('div', 'cm-pin-inner'), head = el('div', 'cm-pin-head'), ico = el('span', 'cm-pin-ico'); sa(ico, 'aria-hidden', 'true');
  var NS = 'http://www.w3.org/2000/svg', svg = D.createElementNS(NS, 'svg'), pa = D.createElementNS(NS, 'path');
  sa(svg, 'viewBox', '0 0 24 24'); sa(svg, 'width', '20'); sa(svg, 'height', '20');
  sa(pa, 'fill', '#fff'); sa(pa, 'd', 'M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z');
  ap(svg, pa); ap(ico, svg);
  var lab = el('div', 'cm-pin-label', 'Check availability via pincode'), sub = el('span', 'cm-pin-sub');
  ap(lab, sub); ap(head, ico); ap(head, lab);
  var f = el('form', 'cm-pin-form'); f.id = 'cm-pin-f'; f.dataset.cmBound = '1'; sa(f, 'novalidate', '');
  var inp = el('input', 'cm-pin-input'); inp.id = 'cm-pin-input'; inp.type = 'text'; sa(inp, 'inputmode', 'numeric'); inp.maxLength = 6;
  inp.placeholder = 'Enter 6-digit pincode'; sa(inp, 'aria-label', 'Pincode'); inp.autocomplete = 'postal-code';
  var sb = el('button', 'cm-pin-btn', 'Check'); sb.type = 'submit'; ap(f, inp); ap(f, sb);
  var msg = el('div', 'cm-pin-msg'); msg.id = 'cm-pin-msg'; msg.dataset.cmPd = '1'; sa(msg, 'aria-live', 'polite');
  ap(inner, head); ap(inner, f); ap(inner, msg); ap(box, inner);
  pinBox = box; pinMsg = msg; pinInp = inp;
  function subText() { var c = currentCity(); sub.textContent = 'Delivery across ' + c.name + ' City within ' + c.radius; }

  // binder
  on(f, 'submit', function (e) {
    e.preventDefault();
    var p = (inp.value || '').replace(/\D/g, '').slice(0, 6); inp.value = p;
    var m = lookupPin(p);
    if (p.length !== 6) { msg.className = 'cm-pin-msg cm-pin-bad'; msg.textContent = 'Please enter a valid 6-digit pincode.'; return; }
    if (m && m.sure) {
      msg.className = 'cm-pin-msg cm-pin-ok';
      msg.textContent = '\u2713 We deliver to ' + p + ' \u00b7 ' + m.city.name + ' \u2014 ' + m.city.store + ' (typically within ' + m.city.radius + ' / same-day where available).';
      ls(PIN_KEY, p);
    } else if (m) {
      msg.className = 'cm-pin-msg cm-pin-ok';
      msg.textContent = '\u2713 ' + p + ' looks like ' + m.city.name + ' \u2014 we likely deliver. Confirm exact address at checkout.';
    } else {
      msg.className = 'cm-pin-msg cm-pin-bad';
      msg.textContent = '\u2717 Sorry, ' + p + ' is outside our ' + cityNames() + ' service area right now.';
    }
    if (m) { lastPin = p; subText(); try { W.dispatchEvent(new CustomEvent('cm:pin', { detail: { pin: p, city: m.city.key } })); } catch (x) {} }
  });

  function place() {
    var h = byId('merchant-header-v3'), mp = h && h.closest('.merchant-page'); if (!mp) return;
    var sec = h.parentElement === mp ? h : h.parentElement; while (sec.parentElement !== mp) sec = sec.parentElement;
    var old = byId('conmart-pincode-checker'); if (old && old !== box) old.remove();
    if (box.parentElement !== mp || box.nextElementSibling !== sec) mp.insertBefore(box, sec);
  }

  // collapse / dropdown
  var bar, txt, act, chev, timer;
  function render() {
    var p = savedPin(), m = lookupPin(p), ic = bar.firstChild; txt.textContent = ''; bar.classList.toggle('cm-pd-has', !!p); ic.textContent = '';
    if (p) {
      ic.textContent = '\u2713'; ap(txt, D.createTextNode('Delivering to ')); ap(txt, el('b', '', p));
      ap(txt, el('i', '', ' \u00b7 ' + (m ? m.city.name : CITIES[DEFAULT_CITY].name))); act.textContent = 'Change';
    } else { ap(ic, svg.cloneNode(true)); txt.textContent = 'Check delivery availability'; act.textContent = 'Enter pincode'; }
  }
  function isOpen() { return box.classList.contains('cm-pd-open'); }
  function setOpen(o, focus) {
    clearTimeout(timer);
    if (o && /cm-pin-ok/.test(msg.className)) { msg.className = 'cm-pin-msg'; msg.textContent = ''; }
    if (!o) { render(); if (box.contains(D.activeElement)) inp.blur(); }
    box.classList.toggle('cm-pd-open', o); sa(bar, 'aria-expanded', o); sa(chev, 'aria-expanded', o);
    sa(chev, 'aria-label', o ? 'Collapse pincode checker' : 'Expand pincode checker');
    if (o && focus) setTimeout(function () { try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {} }, 60);
  }
  new MutationObserver(function () {
    clearTimeout(timer); if (!/cm-pin-ok/.test(msg.className) || !msg.textContent) return;
    timer = setTimeout(function () { setOpen(false); }, 2000);
  }).observe(msg, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  on(inp, 'input', function () { clearTimeout(timer); });
  bar = el('button', 'cm-pd-bar'); bar.type = 'button'; sa(bar, 'aria-controls', 'cm-pin-f');
  ap(bar, el('span', 'cm-pd-ico')); txt = el('span', 'cm-pd-txt'); act = el('span', 'cm-pd-act'); ap(bar, txt); ap(bar, act);
  chev = el('button', 'cm-pd-chev', '\u25BE'); chev.type = 'button'; sa(chev, 'aria-controls', 'cm-pin-f');
  box.insertBefore(bar, box.firstChild); ap(box, chev); box.classList.add('cm-pd'); box.dataset.cmPd = '1';
  subText(); render(); setOpen(!savedPin());
  on(box, 'click', function (e) { if (chev.contains(e.target)) { setOpen(!isOpen(), true); return; } if (!isOpen()) setOpen(true, true); });
  on(D, 'click', function (e) { if (isOpen() && box.isConnected && !box.contains(e.target)) setOpen(false); }, true);
  on(D, 'keydown', function (e) { if ((e.key === 'Escape' || e.key === 'Esc') && isOpen()) setOpen(false); });
  place(); setInterval(function () { place(); killOld(); }, 600);
}

/* ================= 2. search placeholder animation ================= */
function searchAnim() {
  if (W.__cmSearchAnim) return; W.__cmSearchAnim = 1; // old footer anim already running -> don't run a second loop
  var WORDS = ['cement', 'tiles', 'wires', 'TMT bars', 'paint', 'pipes', 'plywood', 'switches', 'sand', 'bricks'], wi = 0, wc = 0, del = false;
  function tick() {
    var w = WORDS[wi], t = 'Search for ' + w.slice(0, wc);
    D.querySelectorAll('#navSearchBar input, .web-main-search input, #MerchantStickyHeader input').forEach(function (x) { if (D.activeElement !== x && !x.value) sa(x, 'placeholder', t); });
    D.querySelectorAll('#merchant-search-box .non-multi-merchant').forEach(function (x) { sa(x, 'data-cm-hint', t); });
    var d = 90;
    if (!del) { if (wc < w.length) wc++; else { del = true; d = 1400; } }
    else { if (wc > 0) { wc--; d = 45; } else { del = false; wi = (wi + 1) % WORDS.length; d = 300; } }
    setTimeout(tick, d);
  }
  setTimeout(tick, 800);
}

/* ================= 3. banner no-click (arrows / pagination / swipe still work) ================= */
function bannerNoClick() {
  function block(e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#HomePageBanners')) return;
    if (t.closest('.slider-prev-btn, .slider-next-btn, [id^="custom-swiper-button-"], .swiper-button-prev, .swiper-button-next, .swiper-pagination')) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
  }
  ['click', 'auxclick', 'dblclick', 'keydown'].forEach(function (t) { on(W, t, block, true); });
}

/* ================= 4. support chat ================= */
var chatQ;
function chat() {
  var WA = SUPPORT_WHATSAPP, TF = SUPPORT_TOLLFREE, t = W.cmChatTest, o = 0, R, B, I;
  if (t) { WA = t.WA; TF = t.TF; } // tests only
  var c = currentCity();
  var Q = chatQ = [
    ['Delivery time', 'We deliver within 60 minutes across ' + c.name + ' City (about ' + c.radius + ' from ' + c.hub + '). Heavy or bulk orders may take longer; we\'ll call you.', /deliver|time|kab|jaldi/i],
    ['Check my pincode', 'Use the \'Check availability via pincode\' box at the top of the page.', /pin|area/i],
    ['Track my order', 'Open Profile > Orders to see live status. You also get order updates by SMS.', /track|status|kaha/i],
    ['Returns & refunds', 'Report damaged, wrong or short items within 24 hours of delivery with a photo. Opened loose materials (cement, sand, putty), cut or made-to-size items and tinted paint can\'t be returned. Refunds take 5-7 working days after pickup and check.', /return|refund|wapa|vapa|kharab/i],
    ['Payment options', 'Pay online at checkout. Cash on delivery availability is shown at checkout.', /pay|cod|upi|cash|paise/i],
    ['Cancel an order', 'You can cancel free before dispatch. Once it\'s out for delivery, please call or WhatsApp us.', /cancel|radd/i],
    ['Bulk / contractor order', 'For bulk or site orders, WhatsApp us your list and site location for a quote.', /bulk|contract|quot|thok/i]
  ];
  function real(v) { return !!v && !/XXXX/i.test(v); }
  function q(s) { return R.querySelector(s); }
  R = el('div'); R.id = 'cm-chat';
  R.innerHTML = '<button class=cf>Help</button><div class=cp role=dialog aria-label="Conmart Help"><div class=ch><b>Conmart Help</b><small>Usually replies instantly</small><button class=cx aria-label=Close></button></div><div class=cb role=log></div><form><input placeholder="Type your question..."><button aria-label=Send></button></form><div class=cw>' +
    (real(WA) ? '<a target=_blank rel=noopener href="https://wa.me/' + encodeURIComponent(WA) + '?text=Hi%20Conmart%2C%20I%20need%20help">WhatsApp us</a>' : '') +
    (real(TF) ? '<a href="tel:' + encodeURIComponent(TF) + '">Call toll-free</a>' : '') + '</div></div>';
  B = q('.cb'); I = q('input');
  function m(s, p, cl) { var e = D.createElement(p ? 'button' : 'div'); e.className = cl || 'cm'; e.textContent = s; ap(p || B, e); B.scrollTop = 1e5; return e; }
  function chips(cl) { var k = q('.cc'); if (k) k.remove(); k = m('', 0, 'cc' + cl); Q.forEach(function (z, i) { m(z[0], k, '-').onclick = function () { ans(i, z[0]); }; }); }
  function ans(i, u, s) {
    if (u) m(u, 0, 'cm cu');
    var a = s || Q[i][1];
    if (!s && i === 0 && W.cmWxState === 'rain') a = a.replace(/60 minutes/, RAIN_ETA) + ' (Baarish ki wajah se thoda extra time lag sakta hai.)';
    m(a, 0, s && 'cm ct'); m('Anything else?', 0, 'cm cs'); chips(' cz');
    if (i === 1) setTimeout(function () {
      var c2 = byId('conmart-pincode-checker'), b = c2 && c2.querySelector('.cm-pin-bar,.cm-pd-bar'); tog(0);
      if (b && !/cm-pd-open/.test(c2.className)) b.click(); if (c2) c2.scrollIntoView({ block: 'center' });
    }, 900);
  }
  function tog(v) { o = v; R.className = v ? 'co' : ''; if (v && innerWidth > 600) I.focus({ preventScroll: 1 }); }
  q('.cf').onclick = function () { tog(!o); }; q('.cx').onclick = function () { tog(0); };
  on(D, 'keydown', function (e) { if (o && /^Esc/.test(e.key)) tog(0); });
  q('form').onsubmit = function (e) {
    e.preventDefault(); var v = I.value.trim(), k = 9; if (!v) return; I.value = '';
    [5, 3, 2, 1, 4, 6, 0].some(function (i) { return Q[i][2].test(v) && (k = i, 1); });
    ans(k, v, k > 8 && 'I\'ll connect you to our team');
  };
  m('Hi! How can we help you?'); chips(''); tog(0);
  function tick() {
    var h = innerHeight, y = h; if (R.parentNode !== D.body) ap(D.body, R);
    D.querySelectorAll('#ProceedToCheckoutBottomFixedContainer,.merchant-page>.v-btn--fixed').forEach(function (n) { n = n.getBoundingClientRect(); if (n.height && n.bottom > 0 && n.top < y) y = n.top; });
    R.style.bottom = h - y + 18 + 'px';
  }
  tick(); setInterval(tick, 500);
}

/* ================= 5. weather bar (Open-Meteo, no key) ================= */
// WMO codes: 45/48 fog; 51-67 drizzle/rain/freezing; 80-82 showers; 95-99 thunderstorm
function isWet(code) { return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95; }
function isFog(code) { return code === 45 || code === 48; }
var WX_MSG = {
  // [emoji, Hinglish, English]; the bar flips between the two texts every WX_FLIP_MS (emoji prefixed at render)
  rain: ['\uD83C\uDF27\uFE0F', 'Baarish ki wajah se delivery mein 15\u201330 min extra lag sakte hain', 'Rain may delay delivery by 15\u201330 min. Thanks for your patience!'],
  hot: ['\u2600\uFE0F', 'Tez dhoop \u2013 cement, paint & chemicals safe packing mein aayenge', 'Intense heat \u2013 cement, paint & chemicals will arrive safely packed'],
  cold: ['\uD83C\uDF2B\uFE0F', 'Kohra/thand \u2013 delivery thodi late ho sakti hai', 'Fog/cold \u2013 delivery may be slightly late']
};
function reduced() { return W.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches; }
var WX_FLIP_MS = 4000;
function classify(j) {
  var c = j.current || {}, h = j.hourly || {}, code = +c.weather_code, temp = +c.temperature_2m;
  var wet = isWet(code) || (+c.precipitation || 0) >= 0.2;
  // next ~2 hours (hourly arrays start at the current hour)
  var times = h.time || [], now = Date.now();
  for (var i = 0; i < times.length && !wet; i++) {
    var hc = +(h.weather_code || [])[i], pp = +(h.precipitation_probability || [])[i] || 0, pr = +(h.precipitation || [])[i] || 0;
    if (isWet(hc) && pp >= 50 || pr >= 0.5 || pp >= 70) wet = true;
  }
  if (wet) return 'rain';
  if (temp >= WX_HOT_C) return 'hot';
  if (temp <= WX_COLD_C || isFog(code)) return 'cold';
  return 'none';
}
function weather() {
  var mq = location.search.match(/[?&]cmwx=(rain|hot|cold|none|off)\b/);
  if (mq) { if (mq[1] === 'off') ss('cmwx_force', null); else ss('cmwx_force', mq[1]); }
  var bar, state = 'none', etaNodes = [];
  W.cmWxLang = W.cmWxLang || 0; // 0 Hinglish, 1 English; lives on window, only the flip timer changes it

  function get(cb) {
    var force = ss('cmwx_force'); if (force) return cb(force, 'override');
    var city = currentCity(), key = 'cmwx_' + city.key, cached = null;
    try { cached = JSON.parse(ss(key) || 'null'); } catch (e) {}
    if (cached && Date.now() - cached.t < WX_CACHE_MIN * 60000) return cb(cached.s, 'cache');
    if (!W.fetch) return;
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + city.lat + '&longitude=' + city.lon +
      '&current=temperature_2m,precipitation,weather_code&hourly=temperature_2m,precipitation,precipitation_probability,weather_code&forecast_hours=3&timezone=auto';
    var ctl = W.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      clearTimeout(to); var s = classify(j);
      ss(key, JSON.stringify({ t: Date.now(), s: s, temp: j.current && j.current.temperature_2m, code: j.current && j.current.weather_code }));
      cb(s, 'api');
    }).catch(function () { clearTimeout(to); /* fail silently */ });
  }

  function build() {
    bar = el('div'); bar.id = 'cm-wx'; sa(bar, 'role', 'status'); sa(bar, 'aria-live', 'off'); // no re-announce on every flip
    var t = el('span', 'cm-wx-t'), x = el('button', 'cm-wx-x', '\u00D7'); x.type = 'button'; sa(x, 'aria-label', 'Dismiss');
    ap(bar, t); ap(bar, x);
    on(x, 'click', function () { ss('cmwx_x', state); hide(); });
  }
  // write the current-language message only when it differs (the 700ms tick never re-sets or resets the text)
  function txt() { var m = WX_MSG[state], t = bar && bar.firstChild, v = m && m[0] + ' ' + m[1 + W.cmWxLang]; if (t && v && t.textContent !== v) t.textContent = v; }
  function hide() { if (bar && bar.parentNode) bar.parentNode.removeChild(bar); }
  // Placement: overlay the site's own announcement strip (.v-alert at the top) so nothing moves.
  //  - fixed strip (desktop): position a fixed bar over it;  - in-flow strip (mobile, relative + overflow:hidden):
  //    put the bar inside it, absolutely filling it (scrolls with the sticky header).
  // Fallback when no strip: an in-flow bar at the very top of .merchant-page (CSS gives it order:0).
  function place() {
    if (state === 'none' || ss('cmwx_x') === state) { hide(); return; }
    if (!bar) build();
    var p = bar.parentNode, inAl = p && p.isConnected && p.classList && p.classList.contains('v-alert') && getComputedStyle(p).position !== 'fixed';
    bar.className = 'cm-wx-' + state; txt();
    if (inAl) { bar.classList.add('cm-wx-in'); return; }
    var al = null; D.querySelectorAll('.v-alert').forEach(function (a) { var r = a.getBoundingClientRect(); if (!al && r.height >= 24 && r.top <= 2 && r.top > -2) al = a; });
    bar.style.top = bar.style.left = bar.style.width = bar.style.height = '';
    if (al && getComputedStyle(al).position === 'fixed') {
      var r = al.getBoundingClientRect();
      bar.classList.add('cm-wx-ov');
      bar.style.top = r.top + 'px'; bar.style.left = r.left + 'px'; bar.style.width = r.width + 'px'; bar.style.height = r.height + 'px';
      if (bar.parentNode !== D.body) ap(D.body, bar);
    } else if (al) {
      if (getComputedStyle(al).position === 'static') al.style.position = 'relative';
      bar.classList.add('cm-wx-in'); ap(al, bar);
    } else {
      var mp = D.querySelector('.merchant-page'); if (!mp) { hide(); return; }
      bar.classList.add('cm-wx-flow');
      if (bar.parentNode !== mp || mp.firstElementChild !== bar) mp.insertBefore(bar, mp.firstElementChild);
    }
  }
  // "60 minute(s)" -> "75-90 minutes" in header text while raining (restored when not raining)
  var ETA_RE = /\b60\s*(?:-\s*)?(?:minutes?|mins?)\b/i;
  var ETA_SEL = '#AppBar, #merchant-header-v3, #MerchantStickyHeader, #mobileStickyHeader, .v-alert, header, #conmart-pincode-checker';
  function eta() {
    var rain = state === 'rain';
    etaNodes = etaNodes.filter(function (n) {
      if (!n.isConnected) return false;
      if (!rain) { if (n.nodeValue === n.__cmNew) n.nodeValue = n.__cmOrig; return false; }
      return true;
    });
    if (!rain) return;
    D.querySelectorAll(ETA_SEL).forEach(function (root) {
      var tw = D.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
      while ((n = tw.nextNode())) {
        if (n.parentNode && n.parentNode.closest && n.parentNode.closest('#cm-wx')) continue;
        if (ETA_RE.test(n.nodeValue) && n.nodeValue !== n.__cmNew) {
          n.__cmOrig = n.nodeValue; n.__cmNew = n.nodeValue.replace(ETA_RE, RAIN_ETA); n.nodeValue = n.__cmNew; etaNodes.push(n);
        }
      }
    });
  }
  function apply(s, src) {
    state = s || 'none'; W.cmWxState = state;
    sa(D.documentElement, 'data-cm-wx', state);
    LOG('weather', state, src); place(); eta(); drops();
  }
  // Full-page rain drops: rain mode + merchant home (/m) only, none with reduced motion. CSS-only animation;
  // count is re-evaluated on each tick (fewer drops under 600px), paused while the tab is hidden.
  var rn;
  function drops() {
    var n = innerWidth < 600 ? 22 : 48, on = state === 'rain' && /\/m\/?$/.test(location.pathname) &&
      !reduced();
    if (rn && (!on || rn.n !== n || !rn.isConnected)) { rn.remove(); rn = 0; }
    if (!on || rn) return;
    rn = el('div'); rn.id = 'cm-rain'; rn.n = n; sa(rn, 'aria-hidden', 'true');
    for (var i = 0, d, t; i < n; i++) {
      d = el('i'); t = .7 + Math.random() * .6;
      d.style.cssText = 'left:' + (Math.random() * 125 | 0) + '%;animation-duration:' + t.toFixed(2) + 's;animation-delay:-' + (Math.random() * t).toFixed(2) + 's';
      ap(rn, d);
    }
    ap(D.body, rn);
  }
  on(D, 'visibilitychange', function () { D.documentElement.classList.toggle('cm-hid', D.hidden); });
  function refresh() { get(apply); }
  refresh();
  setInterval(function () { place(); eta(); drops(); }, 700);
  // Hinglish <-> English flip, driven only by JS timers (no animation events). .cm-o transitions the text up + out and HOLDS it
  // hidden until the swap runs (a late timer on a busy page only lengthens the blank moment, the old text never reappears);
  // then the new-language text jumps below (.cm-i, no transition) and slides back in. Instant with reduced motion; skipped while hidden.
  // Self-rescheduling timeout (not setInterval): the next flip is timed from the previous swap, so a long main-thread task on
  // the host page can delay a flip but never bunches two flips together.
  (function flip() {
    setTimeout(function () {
      if (D.hidden || !bar || !bar.isConnected || !WX_MSG[state]) return flip();
      var t = bar.firstChild, sw = function () { W.cmWxLang = W.cmWxLang ? 0 : 1; txt(); flip(); };
      if (reduced()) return sw();
      t.classList.add('cm-o');
      setTimeout(function () { sw(); t.classList.add('cm-i'); t.classList.remove('cm-o'); void t.offsetWidth; t.classList.remove('cm-i'); }, 260);
    }, WX_FLIP_MS);
  })();
  setInterval(refresh, 5 * 60000);           // re-checks cache; refetches after WX_CACHE_MIN
  on(W, 'cm:pin', refresh);     // new city -> its own weather
  on(W, 'resize', place);
}

/* ---------- go ---------- */
safe(css, 'css'); safe(killOld, 'old'); start();

})();

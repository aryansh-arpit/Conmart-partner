/*! Conmart storefront bundle (cm.js) - https://conmart.hyperzod.me/en/m
 *  Loads cm.css next to this file, then runs: pincode checker card + collapse, search placeholder
 *  animation, banner no-click, support chat, weather bar.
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
W.cmFooterV3 = 1; W.cmChat = 1;

var PIN_KEY = 'conmart_serviceable_pincode';
var LOG = /[?&]cmdebug=1/.test(location.search) ? function () { try { console.log.apply(console, ['[cm]'].concat([].slice.call(arguments))); } catch (e) {} } : function () {};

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

/* ---------- load cm.css, then start ---------- */
var me = D.currentScript && D.currentScript.src ? D.currentScript.src : '';
if (!me) { var ss0 = D.querySelectorAll('script[src*="cm.js"],script[src*="cm.min.js"]'); if (ss0.length) me = ss0[ss0.length - 1].src; }
var cssUrl = W.cmCssUrl || (me ? me.replace(/cm(\.min)?\.js(\?.*)?$/, 'cm.css$2') : '');
var started = false;
function start() { if (started) return; started = true; safe(pinFeatures, 'pin'); safe(searchAnim, 'search'); safe(bannerNoClick, 'banner'); safe(chat, 'chat'); safe(weather, 'weather'); }
function safe(fn, n) { try { fn(); } catch (e) { LOG('feature failed', n, e); } }
if (cssUrl && !D.getElementById('cm-css')) {
  var lk = D.createElement('link'); lk.id = 'cm-css'; lk.rel = 'stylesheet'; lk.href = cssUrl;
  lk.onload = start; lk.onerror = start;
  (D.head || D.documentElement).appendChild(lk);
  setTimeout(start, 3000); // never wait forever for the CSS
} else start();

/* ================= 1. pincode card + collapse ================= */
var pinBox, pinMsg, pinInp;
function pinFeatures() {
  var box = el('div', 'cm-pin-wrap cm-pin-top'); box.id = 'conmart-pincode-checker';
  var inner = el('div', 'cm-pin-inner'), head = el('div', 'cm-pin-head'), ico = el('span', 'cm-pin-ico'); ico.setAttribute('aria-hidden', 'true');
  var NS = 'http://www.w3.org/2000/svg', svg = D.createElementNS(NS, 'svg'), pa = D.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '20'); svg.setAttribute('height', '20');
  pa.setAttribute('fill', '#fff'); pa.setAttribute('d', 'M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z');
  svg.appendChild(pa); ico.appendChild(svg);
  var lab = el('div', 'cm-pin-label', 'Check availability via pincode'), sub = el('span', 'cm-pin-sub');
  lab.appendChild(sub); head.appendChild(ico); head.appendChild(lab);
  var f = el('form', 'cm-pin-form'); f.id = 'cm-pin-form'; f.setAttribute('novalidate', '');
  var inp = el('input', 'cm-pin-input'); inp.id = 'cm-pin-input'; inp.type = 'text'; inp.setAttribute('inputmode', 'numeric'); inp.maxLength = 6;
  inp.placeholder = 'Enter 6-digit pincode'; inp.setAttribute('aria-label', 'Pincode'); inp.autocomplete = 'postal-code';
  var sb = el('button', 'cm-pin-btn', 'Check'); sb.type = 'submit'; f.appendChild(inp); f.appendChild(sb);
  var msg = el('div', 'cm-pin-msg'); msg.id = 'cm-pin-msg'; msg.setAttribute('aria-live', 'polite');
  inner.appendChild(head); inner.appendChild(f); inner.appendChild(msg); box.appendChild(inner);
  pinBox = box; pinMsg = msg; pinInp = inp;
  function subText() { var c = currentCity(); sub.textContent = 'Delivery across ' + c.name + ' City within ' + c.radius; }

  // binder
  f.addEventListener('submit', function (e) {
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
      ic.textContent = '\u2713'; txt.appendChild(D.createTextNode('Delivering to ')); txt.appendChild(el('b', '', p));
      txt.appendChild(el('i', '', ' \u00b7 ' + (m ? m.city.name : CITIES[DEFAULT_CITY].name))); act.textContent = 'Change';
    } else { ic.appendChild(svg.cloneNode(true)); txt.textContent = 'Check delivery availability'; act.textContent = 'Enter pincode'; }
  }
  function isOpen() { return box.classList.contains('cm-pd-open'); }
  function setOpen(o, focus) {
    clearTimeout(timer);
    if (o && /cm-pin-ok/.test(msg.className)) { msg.className = 'cm-pin-msg'; msg.textContent = ''; }
    if (!o) { render(); if (box.contains(D.activeElement)) inp.blur(); }
    box.classList.toggle('cm-pd-open', o); bar.setAttribute('aria-expanded', o); chev.setAttribute('aria-expanded', o);
    chev.setAttribute('aria-label', o ? 'Collapse pincode checker' : 'Expand pincode checker');
    if (o && focus) setTimeout(function () { try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {} }, 60);
  }
  new MutationObserver(function () {
    clearTimeout(timer); if (!/cm-pin-ok/.test(msg.className) || !msg.textContent) return;
    timer = setTimeout(function () { setOpen(false); }, 2000);
  }).observe(msg, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  inp.addEventListener('input', function () { clearTimeout(timer); });
  bar = el('button', 'cm-pd-bar'); bar.type = 'button'; bar.setAttribute('aria-controls', 'cm-pin-form');
  bar.appendChild(el('span', 'cm-pd-ico')); txt = el('span', 'cm-pd-txt'); act = el('span', 'cm-pd-act'); bar.appendChild(txt); bar.appendChild(act);
  chev = el('button', 'cm-pd-chev', '\u25BE'); chev.type = 'button'; chev.setAttribute('aria-controls', 'cm-pin-form');
  box.insertBefore(bar, box.firstChild); box.appendChild(chev); box.classList.add('cm-pd'); box.dataset.cmPd = '1';
  subText(); render(); setOpen(!savedPin());
  box.addEventListener('click', function (e) { if (chev.contains(e.target)) { setOpen(!isOpen(), true); return; } if (!isOpen()) setOpen(true, true); });
  D.addEventListener('click', function (e) { if (isOpen() && box.isConnected && !box.contains(e.target)) setOpen(false); }, true);
  D.addEventListener('keydown', function (e) { if ((e.key === 'Escape' || e.key === 'Esc') && isOpen()) setOpen(false); });
  place(); setInterval(place, 600);
}

/* ================= 2. search placeholder animation ================= */
function searchAnim() {
  var WORDS = ['cement', 'tiles', 'wires', 'TMT bars', 'paint', 'pipes', 'plywood', 'switches', 'sand', 'bricks'], wi = 0, wc = 0, del = false;
  function tick() {
    var w = WORDS[wi], t = 'Search for ' + w.slice(0, wc);
    D.querySelectorAll('#navSearchBar input, .web-main-search input, #MerchantStickyHeader input').forEach(function (x) { if (D.activeElement !== x && !x.value) x.setAttribute('placeholder', t); });
    D.querySelectorAll('#merchant-search-box .non-multi-merchant').forEach(function (x) { x.setAttribute('data-cm-hint', t); });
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
  ['click', 'auxclick', 'dblclick', 'keydown'].forEach(function (t) { W.addEventListener(t, block, true); });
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
  function m(s, p, cl) { var e = D.createElement(p ? 'button' : 'div'); e.className = cl || 'cm'; e.textContent = s; (p || B).appendChild(e); B.scrollTop = 1e5; return e; }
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
  D.addEventListener('keydown', function (e) { if (o && /^Esc/.test(e.key)) tog(0); });
  q('form').onsubmit = function (e) {
    e.preventDefault(); var v = I.value.trim(), k = 9; if (!v) return; I.value = '';
    [5, 3, 2, 1, 4, 6, 0].some(function (i) { return Q[i][2].test(v) && (k = i, 1); });
    ans(k, v, k > 8 && 'I\'ll connect you to our team');
  };
  m('Hi! How can we help you?'); chips(''); tog(0);
  function tick() {
    var h = innerHeight, y = h; if (R.parentNode !== D.body) D.body.appendChild(R);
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
  rain: '\uD83C\uDF27\uFE0F Baarish ki wajah se delivery mein 15\u201330 min extra lag sakte hain',
  hot: '\u2600\uFE0F Tez dhoop \u2013 cement, paint & chemicals safe packing mein aayenge',
  cold: '\uD83C\uDF2B\uFE0F Kohra/thand \u2013 delivery thodi late ho sakti hai'
};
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
    bar = el('div'); bar.id = 'cm-wx'; bar.setAttribute('role', 'status');
    var t = el('span', 'cm-wx-t'), x = el('button', 'cm-wx-x', '\u00D7'); x.type = 'button'; x.setAttribute('aria-label', 'Dismiss');
    bar.appendChild(t); bar.appendChild(x);
    x.addEventListener('click', function () { ss('cmwx_x', state); hide(); });
  }
  function hide() { if (bar && bar.parentNode) bar.parentNode.removeChild(bar); }
  // Placement: overlay the site's own fixed announcement strip (.v-alert at top:0) so nothing moves.
  // Fallback when that strip is absent: an in-flow bar at the very top of .merchant-page.
  function place() {
    if (state === 'none' || ss('cmwx_x') === state) { hide(); return; }
    if (!bar) build();
    bar.className = 'cm-wx-' + state; bar.firstChild.textContent = WX_MSG[state];
    var al = null; D.querySelectorAll('.v-alert').forEach(function (a) { var r = a.getBoundingClientRect(); if (!al && r.height >= 24 && r.top <= 2 && r.top > -2 && getComputedStyle(a).position === 'fixed') al = a; });
    if (al) {
      var r = al.getBoundingClientRect();
      bar.classList.add('cm-wx-ov');
      bar.style.top = r.top + 'px'; bar.style.left = r.left + 'px'; bar.style.width = r.width + 'px'; bar.style.height = r.height + 'px';
      if (bar.parentNode !== D.body) D.body.appendChild(bar);
    } else {
      var mp = D.querySelector('.merchant-page'); if (!mp) { hide(); return; }
      bar.classList.add('cm-wx-flow'); bar.style.top = bar.style.left = bar.style.width = bar.style.height = '';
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
    D.documentElement.setAttribute('data-cm-wx', state);
    LOG('weather', state, src); place(); eta();
  }
  function refresh() { get(apply); }
  refresh();
  setInterval(function () { place(); eta(); }, 700);
  setInterval(refresh, 5 * 60000);           // re-checks cache; refetches after WX_CACHE_MIN
  W.addEventListener('cm:pin', refresh);     // new city -> its own weather
  W.addEventListener('resize', place);
}

})();

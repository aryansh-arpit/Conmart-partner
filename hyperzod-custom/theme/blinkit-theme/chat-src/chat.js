(function(){
// ===== CONTACT PLACEHOLDERS: swap in real numbers (digits only, WA with country code 91). A value still containing XXXX hides its button. =====
var WA="91XXXXXXXXXX", TF="1800XXXXXXX";
var d=document,w=window,t=w.cmChatTest,o=0,R,B,I;
if(w.cmChat)return;w.cmChat=1;
if(t){WA=t.WA;TF=t.TF}
var Q=[
["Delivery time","We deliver within 60 minutes across Lucknow City (about 20 km from Hazratganj). Heavy or bulk orders may take longer; we'll call you.",/deliver|time|kab|jaldi/i],
["Check my pincode","Use the 'Check availability via pincode' box at the top of the page.",/pin|area/i],
["Track my order","Open Profile > Orders to see live status. You also get order updates by SMS.",/track|status|kaha/i],
["Returns & refunds","Report damaged, wrong or short items within 24 hours of delivery with a photo. Opened loose materials (cement, sand, putty), cut or made-to-size items and tinted paint can't be returned. Refunds take 5-7 working days after pickup and check.",/return|refund|wapa|vapa|kharab/i],
["Payment options","Pay online at checkout. Cash on delivery availability is shown at checkout.",/pay|cod|upi|cash|paise/i],
["Cancel an order","You can cancel free before dispatch. Once it's out for delivery, please call or WhatsApp us.",/cancel|radd/i],
["Bulk / contractor order","For bulk or site orders, WhatsApp us your list and site location for a quote.",/bulk|contract|quot|thok/i]
];
function x(v){return!/XXXX/i.test(v)}
function q(s){return R.querySelector(s)}
R=d.createElement("div");R.id="cm-chat";
R.innerHTML='<button class=cf>Help</button><div class=cp role=dialog aria-label="Conmart Help"><div class=ch><b>Conmart Help</b><small>Usually replies instantly</small><button class=cx aria-label=Close></button></div><div class=cb role=log></div><form><input placeholder="Type your question..."><button aria-label=Send></button></form><div class=cw>'+(x(WA)?'<a target=_blank href="https://wa.me/'+WA+'?text=Hi%20Conmart%2C%20I%20need%20help">WhatsApp us</a>':"")+(x(TF)?'<a href="tel:'+TF+'">Call toll-free</a>':"")+"</div></div>";
B=q(".cb");I=q("input");
function m(s,p,c){var e=d.createElement(p?"button":"div");e.className=c||"cm";e.textContent=s;(p||B).appendChild(e);B.scrollTop=1e5;return e}
function chips(c){var k=q(".cc");k&&k.remove();k=m("",0,"cc"+c);Q.forEach(function(z,i){m(z[0],k,"-").onclick=function(){a(i,z[0])}})}
function a(i,u,s){u&&m(u,0,"cm cu");m(s||Q[i][1],0,s&&"cm ct");m("Anything else?",0,"cm cs");chips(" cz");
if(i==1)setTimeout(function(){var c=d.getElementById("conmart-pincode-checker"),b=c&&c.querySelector(".cm-pin-bar,.cm-pd-bar");tog(0);b&&!/cm-pd-open/.test(c.className)&&b.click();c&&c.scrollIntoView({block:"center"})},900)}
function tog(v){o=v;R.className=v?"co":"";v&&innerWidth>600&&I.focus({preventScroll:1})}
q(".cf").onclick=function(){tog(!o)};q(".cx").onclick=function(){tog(0)};
d.addEventListener("keydown",function(e){o&&/^Esc/.test(e.key)&&tog(0)});
q("form").onsubmit=function(e){e.preventDefault();var v=I.value.trim(),k=9;if(v){I.value="";
[5,3,2,1,4,6,0].some(function(i){return Q[i][2].test(v)&&(k=i,1)});
a(k,v,k>8&&"I'll connect you to our team")}};
m("Hi! How can we help you?");chips("");tog(0);
function tick(){var h=innerHeight,y=h;R.parentNode!=d.body&&d.body.appendChild(R);
d.querySelectorAll("#ProceedToCheckoutBottomFixedContainer,.merchant-page>.v-btn--fixed").forEach(function(n){n=n.getBoundingClientRect();n.height&&n.bottom>0&&n.top<y&&(y=n.top)});
R.style.bottom=h-y+18+"px"}
tick();setInterval(tick,500)
})();

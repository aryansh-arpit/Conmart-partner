const {chromium,open}=require('./lib');const fs=require('fs');
const js=fs.readFileSync('/workspace/blinkit/pin-top.html','utf8').replace(/^\s*<script id="conmart-pin-top">/,'').replace(/<\/script>\s*$/,'');
(async()=>{const b=await chromium.launch();const {ctx,p}=await open(b,{width:1280,height:800});
await p.addScriptTag({content:js});await p.waitForTimeout(1000);
console.log(await p.evaluate(()=>{const x=document.getElementById('conmart-pincode-checker');const c=getComputedStyle(x);const mp=x.parentElement;const h=document.getElementById('merchant-header-v3');
const out={w:c.width,ml:c.marginLeft,mr:c.marginRight,disp:getComputedStyle(mp).display,fd:getComputedStyle(mp).flexDirection,ai:getComputedStyle(mp).alignItems,mpW:mp.getBoundingClientRect().width,secW:h.parentElement.getBoundingClientRect().width,hm:getComputedStyle(h).margin};
const rules=[];for(const s of document.styleSheets){try{for(const r of s.cssRules){if(r.selectorText&&x.matches(r.selectorText)&&/width/.test(r.cssText))rules.push(r.cssText.slice(0,200))}}catch(e){}}out.rules=rules;return JSON.stringify(out,null,1)}));
await b.close()})();

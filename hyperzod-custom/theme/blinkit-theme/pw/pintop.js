const {chromium,open}=require('./lib');const fs=require('fs');
const src=fs.readFileSync('/workspace/blinkit/pin-top.html','utf8');
const js=src.replace(/^\s*<script id="conmart-pin-top">/,'').replace(/<\/script>\s*$/,'');
const out='/workspace/blinkit/';
(async()=>{const b=await chromium.launch();
for(const [vp,m,name] of [[{width:1280,height:800},false,'desktop'],[{width:390,height:844},true,'mobile']]){
 const {ctx,p}=await open(b,vp,'https://conmart.hyperzod.me/en/m',m);
 console.log(name,'url',p.url());
 const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.addScriptTag({content:js}); await p.addScriptTag({content:js}); // double inject -> guard
 await p.waitForTimeout(1500);
 console.log(await p.evaluate(()=>{const x=document.getElementById('conmart-pincode-checker');const r=x.getBoundingClientRect();const h=document.getElementById('merchant-header-v3').getBoundingClientRect();const a=document.getElementById('AppBar').getBoundingClientRect();
  return JSON.stringify({count:document.querySelectorAll('#conmart-pincode-checker').length,styles:document.querySelectorAll('#conmart-pin-top-css').length,bound:document.getElementById('cm-pin-form').dataset.cmBound,box:[r.top,r.left,r.width,r.height],appbarBottom:a.bottom,hdrTop:h.top,hdrLeft:h.left,hdrW:h.width,docW:document.documentElement.scrollWidth})}));
 await p.screenshot({path:out+'pin-top-'+name+'.png'});
 // simulate Vue removal
 await p.evaluate(()=>document.getElementById('conmart-pincode-checker').remove());
 await p.waitForTimeout(1200);
 console.log('after removal count',await p.evaluate(()=>document.querySelectorAll('#conmart-pincode-checker').length));
 await p.fill('#cm-pin-input','12'); await p.click('.cm-pin-btn'); await p.waitForTimeout(300);
 console.log('bad:',await p.evaluate(()=>{const m=document.getElementById('cm-pin-msg');return m.className+' | '+m.textContent}));
 await p.fill('#cm-pin-input','560001'); await p.click('.cm-pin-btn'); await p.waitForTimeout(300);
 console.log('out:',await p.evaluate(()=>{const m=document.getElementById('cm-pin-msg');return m.className+' | '+m.textContent}));
 await p.fill('#cm-pin-input','226001'); await p.click('.cm-pin-btn'); await p.waitForTimeout(500);
 console.log('ok:',await p.evaluate(()=>{const m=document.getElementById('cm-pin-msg');return m.className+' | '+m.textContent+' | color '+getComputedStyle(m).color}));
 if(m) await p.screenshot({path:out+'pin-top-ok.png'}); else await p.screenshot({path:'/tmp/pin-top-ok-d.png'});
 console.log('errors',errs);
 await ctx.close();}
await b.close();})();

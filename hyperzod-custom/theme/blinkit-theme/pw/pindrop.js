const {chromium,open}=require('./lib');const fs=require('fs');
const src=fs.readFileSync('/workspace/blinkit/pin-drop.html','utf8');
const js=src.replace(/^\s*<script id="conmart-pin-drop">/,'').replace(/<\/script>$/,'');
const out='/workspace/blinkit/';
const st=p=>p.evaluate(()=>{const b=document.getElementById('conmart-pincode-checker');const r=b.getBoundingClientRect();const m=document.getElementById('cm-pin-msg');
 return JSON.stringify({open:b.classList.contains('cm-pd-open'),h:Math.round(r.height),w:Math.round(r.width),top:Math.round(r.top),bar:document.querySelector('.cm-pd-bar').textContent,msg:m.className+' | '+m.textContent.slice(0,60),
 nodes:document.querySelectorAll('#conmart-pincode-checker').length,bars:document.querySelectorAll('.cm-pd-bar').length,chevs:document.querySelectorAll('.cm-pd-chev').length,css:document.querySelectorAll('#conmart-pin-drop-css').length,
 docW:document.documentElement.scrollWidth,vw:innerWidth,focus:document.activeElement&&document.activeElement.id,ls:localStorage.getItem('conmart_serviceable_pincode')})});
(async()=>{const b=await chromium.launch();
for(const [vp,m,name] of [[{width:1280,height:800},false,'desktop'],[{width:390,height:844},true,'mobile']]){
 const {ctx,p}=await open(b,vp,'https://conmart.hyperzod.me/en/m',m);
 const errs=[];p.on('pageerror',e=>errs.push('pageerror '+e.message));p.on('console',c=>{if(c.type()==='error')errs.push('console '+c.text())});
 console.log('\n==',name,p.url());
 await p.evaluate(()=>localStorage.removeItem('conmart_serviceable_pincode'));
 await p.addScriptTag({content:js});await p.addScriptTag({content:js});
 await p.waitForTimeout(1200);console.log('fresh:',await st(p));
 await p.screenshot({path:out+'drop-open-'+name+'.png'});
 await p.fill('#cm-pin-input','226001');await p.press('#cm-pin-input','Enter');await p.waitForTimeout(600);
 console.log('ok+0.6s:',await st(p));await p.screenshot({path:'/tmp/drop-ok-'+name+'.png'});
 await p.waitForTimeout(1300);console.log('ok+1.9s:',await st(p));
 await p.waitForTimeout(900);console.log('ok+2.8s:',await st(p));
 await p.screenshot({path:out+'drop-collapsed-'+name+'.png'});
 // Vue re-insert simulation
 await p.evaluate(()=>document.getElementById('conmart-pincode-checker').remove());await p.waitForTimeout(1300);
 console.log('after removal:',await st(p));
 await p.click('.cm-pd-bar');await p.waitForTimeout(600);console.log('bar click:',await st(p));
 await p.fill('#cm-pin-input','560001');await p.click('.cm-pin-btn');await p.waitForTimeout(3000);console.log('560001 +3s:',await st(p));
 await p.screenshot({path:'/tmp/drop-bad-'+name+'.png'});
 await p.keyboard.press('Escape');await p.waitForTimeout(600);console.log('esc:',await st(p));
 await p.click('.cm-pd-chev');await p.waitForTimeout(600);console.log('chev:',await st(p));
 await p.mouse.click(vp.width/2,vp.height-60);await p.waitForTimeout(600);console.log('outside:',await st(p));
 await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#conmart-pincode-checker',{timeout:30000});
 await p.addScriptTag({content:js});await p.waitForTimeout(1500);console.log('reload:',await st(p));
 console.log('errors',errs);
 await ctx.close();}
await b.close();})();

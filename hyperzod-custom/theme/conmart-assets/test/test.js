// Playwright test: live page + our bundle injected via route interception.
// Footer region replaced by loader.html; jsDelivr URL served from local files; Global CSS block swapped for hyperzod-custom-css.css.
const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');const fs=require('fs');
const A='/workspace/conmart-assets/',SH=A+'shots/';
const LOADER=fs.readFileSync(A+'loader.html','utf8'),HZCSS=fs.readFileSync(A+'hyperzod-custom-css.css','utf8');
const MARK='<!-- built files will be auto injected -->';
const res=[];const check=(n,ok,info)=>{res.push((ok?'PASS ':'FAIL ')+n);console.log(ok?'PASS':'FAIL',n,info!==undefined?JSON.stringify(info).slice(0,400):'')};
let wxMode='live'; // live | fail | normal | rain
const FAKE={normal:{current:{temperature_2m:30,precipitation:0,weather_code:1},hourly:{time:['a','b','c'],precipitation:[0,0,0],precipitation_probability:[5,5,10],weather_code:[1,2,2],temperature_2m:[30,30,29]}}};
let apiCalls=0;
async function setup(ctx){
 await ctx.route(u=>/conmart\.hyperzod\.me\/en\/m(\?|$)/.test(u.href),async route=>{
  if(route.request().resourceType()!=='document')return route.continue();
  const r=await route.fetch();let h=await r.text();
  const a=h.indexOf(MARK),b=h.lastIndexOf('</body>');if(a<0||b<0)throw new Error('markers missing');
  h=h.slice(0,a+MARK.length)+LOADER+h.slice(b);
  const ci=h.indexOf('Carousel: one full-width slide');const ss=h.indexOf('>',h.lastIndexOf('<style',ci))+1;const se=h.indexOf('</style>',ci);
  if(ci<0||se<0)throw new Error('global css not found');h=h.slice(0,ss)+HZCSS+h.slice(se);
  route.fulfill({response:r,body:h,headers:{...r.headers(),'content-type':'text/html; charset=utf-8'}});
 });
 await ctx.route(/cdn\.jsdelivr\.net\/gh\/GITHUB_USER\/conmart-assets@main\/(cm\.(js|css))/,route=>{
  const f=route.request().url().match(/(cm\.(js|css))/)[1];
  route.fulfill({status:200,body:fs.readFileSync(A+f),headers:{'content-type':f.endsWith('js')?'application/javascript; charset=utf-8':'text/css; charset=utf-8','access-control-allow-origin':'*'}});
 });
 await ctx.route(/api\.open-meteo\.com/,route=>{apiCalls++;
  if(wxMode==='live')return route.continue();
  if(wxMode==='fail')return route.abort();
  route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(FAKE[wxMode]),headers:{'access-control-allow-origin':'*'}});
 });
}
const URL='https://conmart.hyperzod.me/en/m';
const pinSt=p=>p.evaluate(()=>{const b=document.getElementById('conmart-pincode-checker');if(!b)return null;const m=document.getElementById('cm-pin-msg'),bar=document.querySelector('.cm-pd-bar');
 return {open:b.classList.contains('cm-pd-open'),bar:bar&&bar.textContent,msg:m.className+' | '+m.textContent,cards:document.querySelectorAll('#conmart-pincode-checker').length,docW:document.documentElement.scrollWidth,vw:innerWidth}});
const wxSt=p=>p.evaluate(()=>{const w=document.getElementById('cm-wx');const al=[...document.querySelectorAll('.v-alert')].find(a=>getComputedStyle(a).position==='fixed');
 const r=e=>{if(!e)return null;const x=e.getBoundingClientRect();return [Math.round(x.x),Math.round(x.y),Math.round(x.width),Math.round(x.height)]};
 const t=w&&w.querySelector('.cm-wx-t');
 return {bar:!!w,cls:w&&w.className,text:w&&w.textContent,rect:r(w),alert:r(al),state:window.cmWxState,hdr:r(document.getElementById('merchant-header-v3')),
  clipped:t?t.scrollHeight>t.clientHeight+1:null,docW:document.documentElement.scrollWidth,vw:innerWidth}});
async function open(ctx,q){const p=await ctx.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));
 await p.goto(URL+(q||''),{waitUntil:'domcontentloaded',timeout:60000});
 await p.waitForSelector('#conmart-pincode-checker',{timeout:45000});await p.waitForTimeout(2500);return p}
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [vp,mob,name] of [[{width:1280,height:800},false,'desktop'],[{width:390,height:844},true,'mobile']]){
 console.log('\n=====',name);
 const mk=async(init)=>{const c=await br.newContext({viewport:vp,deviceScaleFactor:mob?2:1,isMobile:mob,hasTouch:mob});if(init)await c.addInitScript(init);await setup(c);return c};
 // ---------- A. pincode + banner + chat (placeholders) + weather override states ----------
 wxMode='normal';
 let ctx=await mk();let p=await open(ctx);let popups=0;ctx.on('page',()=>popups++);
 let s=await pinSt(p);
 check('bundle loaded once (cm.css link + 1 card)',s.cards===1&&await p.evaluate(()=>!!document.getElementById('cm-css')&&window.cmBundle===1&&document.querySelectorAll('#cm-chat').length===1),s);
 check('no saved pin -> card open',s.open,s);
 await p.screenshot({path:SH+name+'-pin-open.png'});
 await p.fill('#cm-pin-input','226001');await p.click('.cm-pin-btn');await p.waitForTimeout(600);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-result.png'});
 check('226001 shows ok result with city',s.open&&/cm-pin-ok/.test(s.msg)&&/226001 \u00b7 Lucknow/.test(s.msg),s.msg);
 await p.waitForTimeout(2600);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-collapsed.png'});
 check('collapses to "Delivering to 226001 \u00b7 Lucknow"',!s.open&&/Delivering to 226001 \u00b7 Lucknow/.test(s.bar),s.bar);
 await p.click('.cm-pd-bar');await p.waitForTimeout(700);s=await pinSt(p);check('bar click reopens',s.open,s);
 await p.fill('#cm-pin-input','560001');await p.click('.cm-pin-btn');await p.waitForTimeout(3000);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-wrong.png'});
 check('560001 stays open with "outside our Lucknow service area"',s.open&&/cm-pin-bad/.test(s.msg)&&/outside our Lucknow service area/.test(s.msg),s.msg);
 await p.fill('#cm-pin-input','226099');await p.click('.cm-pin-btn');await p.waitForTimeout(500);s=await pinSt(p);
 check('226099 (prefix) -> "looks like Lucknow"',/looks like Lucknow/.test(s.msg),s.msg);
 await p.keyboard.press('Escape');await p.waitForTimeout(400);
 await p.evaluate(()=>document.getElementById('conmart-pincode-checker').remove());await p.waitForTimeout(1400);s=await pinSt(p);
 check('card re-inserted after removal, no dups',s&&s.cards===1,s);
 // banner
 const hasB=await p.$('#HomePageBanners .swiper');
 if(!hasB)check('banner present',false);else{
  await p.evaluate(()=>{window.__vr=0;const ps=history.pushState;history.pushState=function(){window.__vr++;return ps.apply(this,arguments)};document.querySelector('#HomePageBanners').scrollIntoView({block:'center'})});await p.waitForTimeout(800);
  const u0=p.url();const box=await p.evaluate(()=>{const r=document.querySelector('#HomePageBanners .swiper').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]});
  if(mob)await p.touchscreen.tap(box[0],box[1]);else await p.mouse.click(box[0],box[1]);await p.waitForTimeout(2000);
  check('banner click blocked (no nav/new tab)',popups===0&&p.url()===u0&&await p.evaluate(()=>window.__vr)===0,{popups,url:p.url()});
  const nb=await p.$('#HomePageBanners .slider-next-btn');
  if(nb&&await nb.isVisible()){const act=()=>p.evaluate(()=>{const a=document.querySelector('#HomePageBanners .swiper-slide-active');return a?[...a.parentNode.children].indexOf(a):-1});const a0=await act();await nb.click();await p.waitForTimeout(1300);check('banner next arrow still works',await act()!==a0);}
 }
 // chat with placeholders
 let c=await p.evaluate(()=>{const cw=document.querySelector('#cm-chat .cw');return {links:cw.querySelectorAll('a').length,disp:getComputedStyle(cw).display}});
 check('placeholders -> no WA/call buttons, row hidden',c.links===0&&c.disp==='none',c);
 check('normal weather (mocked) -> no bar',!(await wxSt(p)).bar,await wxSt(p));
 check('no page errors (A)',p.errs.length===0,p.errs);
 await p.evaluate(()=>scrollTo(0,0));
 await ctx.close();

 // ---------- B. chat with fake numbers ----------
 ctx=await mk(()=>{window.cmChatTest={WA:'919999999999',TF:'18001234567'}});p=await open(ctx);
 await p.click('#cm-chat .cf');await p.waitForTimeout(500);
 c=await p.evaluate(()=>[...document.querySelectorAll('#cm-chat .cw a')].map(a=>a.getAttribute('href')));
 check('fake numbers -> WA + tel buttons',c.length===2&&/wa\.me\/919999999999/.test(c[0])&&c[1]==='tel:18001234567',c);
 await p.screenshot({path:SH+name+'-chat-open.png'});
 await ctx.close();
 ctx=await mk(()=>{window.cmChatTest={WA:'919999999999',TF:'1800XXXXXXX'}});p=await open(ctx);
 c=await p.evaluate(()=>[...document.querySelectorAll('#cm-chat .cw a')].map(a=>a.getAttribute('href')));
 check('only WA real -> only WA button',c.length===1&&/wa\.me/.test(c[0]),c);await ctx.close();

 // ---------- C. weather override states ----------
 for(const st of ['rain','hot','cold']){
  ctx=await mk();
  // fake header "60 minutes" text so the ETA swap can be verified
  await ctx.addInitScript(()=>{setInterval(()=>{const h=document.getElementById('merchant-header-v3');if(h&&!document.getElementById('fake-eta')){const s=document.createElement('div');s.id='fake-eta';s.textContent='Delivery in 60 minutes';h.appendChild(s)}},200)});
  wxMode='normal';p=await open(ctx,'?cmwx='+st);
  const w=await wxSt(p);
  check(st+': bar shown with right message',w.bar&&w.state===st&&w.cls.includes('cm-wx-'+st)&&{rain:/Baarish/,hot:/Tez dhoop/,cold:/Kohra/}[st].test(w.text),w);
  check(st+': overlays the fixed top strip exactly (no layout shift)',w.alert?JSON.stringify(w.rect)===JSON.stringify(w.alert):w.cls.includes('flow'),[w.rect,w.alert]);
  check(st+': text not clipped, no sideways scroll',!w.clipped&&w.docW<=w.vw,w);
  const eta=await p.evaluate(()=>document.getElementById('fake-eta')&&document.getElementById('fake-eta').textContent);
  check(st+': header ETA text '+(st==='rain'?'-> 75\u201390 minutes':'unchanged'),st==='rain'?eta==='Delivery in 75\u201390 minutes':eta==='Delivery in 60 minutes',eta);
  await p.screenshot({path:SH+name+'-wx-'+st+'.png'});
  if(st==='rain'){
   await p.click('#cm-chat .cf');await p.waitForTimeout(300);await p.click('#cm-chat .cc button');await p.waitForTimeout(400);
   const ans=await p.evaluate(()=>[...document.querySelectorAll('#cm-chat .cm')].map(e=>e.textContent).find(t=>/deliver within/.test(t)));
   check('rain: chat delivery answer says 75\u201390',/75\u201390 minutes/.test(ans),ans);await p.click('#cm-chat .cx');
   // override persists across SPA reload (sessionStorage), then dismiss
   await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForSelector('#conmart-pincode-checker',{timeout:45000});await p.waitForTimeout(2000);
   check('rain: override persists after reload without ?cmwx',(await wxSt(p)).state==='rain');
   await p.click('#cm-wx .cm-wx-x');await p.waitForTimeout(300);
   check('rain: X dismisses',!(await wxSt(p)).bar);
   await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#conmart-pincode-checker',{timeout:45000});await p.waitForTimeout(2000);
   check('rain: stays dismissed for the session',!(await wxSt(p)).bar);
   // switching state restores header ETA
   await p.evaluate(()=>{sessionStorage.setItem('cmwx_force','none');dispatchEvent(new Event('cm:pin'))});await p.waitForTimeout(900);
   check('rain -> none restores "60 minutes"',await p.evaluate(()=>document.getElementById('fake-eta').textContent)==='Delivery in 60 minutes');
  }
  check(st+': no page errors',p.errs.length===0,p.errs);
  await ctx.close();
 }
 // ---------- D. API failure + live API + cache ----------
 wxMode='fail';ctx=await mk();p=await open(ctx);let w=await wxSt(p);
 check('API failure -> silently no bar, no errors',!w.bar&&p.errs.length===0,{w,errs:p.errs});await ctx.close();
 wxMode='live';apiCalls=0;ctx=await mk();p=await open(ctx);w=await wxSt(p);
 const cache=await p.evaluate(()=>sessionStorage.getItem('cmwx_lucknow'));
 check('live Open-Meteo -> state computed + cached ('+w.state+')',!!w.state&&!!cache,{state:w.state,cache});
 await p.screenshot({path:SH+name+'-wx-live.png'});
 await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#conmart-pincode-checker',{timeout:45000});await p.waitForTimeout(1500);
 check('reload within 20 min uses cache (1 API call total)',apiCalls===1,apiCalls);
 await ctx.close();
}
await br.close();console.log('\nSUMMARY\n'+res.join('\n'));console.log(res.filter(r=>r.startsWith('FAIL')).length+' failed of '+res.length);})();

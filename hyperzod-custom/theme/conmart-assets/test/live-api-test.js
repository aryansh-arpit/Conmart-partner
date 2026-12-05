// Live-like test: NO injection, NO neutralising. The real page loads normally; only Hyperzod's page-builder API response is
// intercepted and the live Custom Code block's value (the string containing <script id="cm-block">) is swapped for the local
// block.html, so Hyperzod's own pb-CustomHTML renders/boots it exactly as it would after an admin save.
const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');const fs=require('fs');
const A='/workspace/conmart-assets/';const BLOCK=fs.readFileSync(A+'block.html','utf8');const URL='https://conmart.hyperzod.me/en/m';
const res=[];const check=(n,ok,info)=>{res.push((ok?'PASS ':'FAIL ')+n);console.log(ok?'PASS':'FAIL',n,info!==undefined?JSON.stringify(info).slice(0,600):'')};
const MSG={rain:['\uD83C\uDF27\uFE0F Baarish ki wajah se delivery mein 15\u201330 min extra lag sakte hain','\uD83C\uDF27\uFE0F Rain may delay delivery by 15\u201330 min. Thanks for your patience!'],
 hot:['\u2600\uFE0F Tez dhoop \u2013 cement, paint & chemicals safe packing mein aayenge','\u2600\uFE0F Intense heat \u2013 cement, paint & chemicals will arrive safely packed'],
 cold:['\uD83C\uDF2B\uFE0F Kohra/thand \u2013 delivery thodi late ho sakti hai','\uD83C\uDF2B\uFE0F Fog/cold \u2013 delivery may be slightly late']};
async function open(ctx,q){let swapped=0;
 await ctx.route('https://api.hyperzod.app/public/v1/page-builder/client/page/merchant*',async route=>{const r=await route.fetch();const j=await r.json();
  const walk=o=>{if(Array.isArray(o))o.forEach((v,i)=>{if(typeof v==='string'&&v.includes('id="cm-block"')){o[i]=BLOCK;swapped++}else walk(v)});else if(o&&typeof o==='object')for(const k in o){if(typeof o[k]==='string'&&o[k].includes('id="cm-block"')){o[k]=BLOCK;swapped++}else walk(o[k])}};
  walk(j);await route.fulfill({response:r,json:j})});
 // bar log from document start (before the block boots), so the very first state is captured even on the slow desktop page
 await ctx.addInitScript(()=>{window.__wxlog=[];window.__wxsw=[];let t0=null,last=null;new MutationObserver(()=>{const t=document.querySelector('#cm-wx .cm-wx-t');if(!t)return;if(t0===null)t0=performance.now();if(last!==null&&t.textContent!==last)window.__wxsw.push(Math.round(performance.now()-t0));last=t.textContent}).observe(document,{childList:true,subtree:true,characterData:true});setInterval(()=>{const w=document.getElementById('cm-wx'),t=w&&w.querySelector('.cm-wx-t');if(!t)return;if(t0===null)t0=performance.now();
  window.__wxlog.push({ms:Math.round(performance.now()-t0),text:t.textContent,cls:w.className+' / '+t.className,lang:window.cmWxLang,h:Math.round(w.getBoundingClientRect().height),op:getComputedStyle(t).opacity})},250)});
 const p=await ctx.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push('pageerror: '+e.message));
 p.on('console',m=>{if(m.type()!=='error')return;const t=m.text();if(/status of 403/.test(t)&&/sentry\.io/.test((m.location()||{}).url||''))return;p.errs.push('console: '+t)});
 await p.goto(URL+(q||''),{waitUntil:'domcontentloaded',timeout:60000});await p.waitForSelector('#HomePageBanners',{timeout:45000});p.swapped=()=>swapped;return p}
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [vp,mob,name] of [[{width:390,height:844},true,'mobile'],[{width:1280,height:800},false,'desktop']]){
 console.log('\n=====',name);
 for(const st of ['rain','hot','cold']){
  const ctx=await br.newContext({viewport:vp,deviceScaleFactor:mob?2:1,isMobile:mob,hasTouch:mob});const p=await open(ctx,'?cmwx='+st);
  await p.waitForSelector('#cm-wx',{timeout:30000});
  const boot=await p.evaluate(()=>({runs:document.querySelectorAll('#cm-block-run').length,newJs:(document.getElementById('cm-block-run')||{textContent:''}).textContent.includes('Rain may delay'),blocks:document.querySelectorAll('script#cm-block').length,bundle:window.cmBundle}));
  check(st+': Hyperzod rendered+booted the NEW block (API swapped, 1 run)',p.swapped()===1&&boot.runs===1&&boot.newJs&&boot.blocks===1,Object.assign(boot,{swapped:p.swapped()}));
  // sampled in-page from the moment the bar first exists, every 250ms for 12s (page.evaluate round-trips are slow on the busy desktop page)
  // window: 12s on mobile; 14s on desktop, where the host page's own ~3s main-thread freeze right after load delays the first flip
  const WIN=mob?12000:14000;
  await p.waitForFunction(w=>window.__wxlog.length&&window.__wxlog[window.__wxlog.length-1].ms>=w,WIN,{timeout:30000,polling:500});
  const log=await p.evaluate(w=>window.__wxlog.filter(l=>l.ms<=w),WIN);
  if(mob&&st==='rain'){await p.waitForFunction(en=>{const t=document.querySelector('#cm-wx .cm-wx-t');return t&&t.textContent===en&&!/cm-[oi]/.test(t.className)&&getComputedStyle(t).opacity==='1'},MSG.rain[1],{timeout:9000});await p.waitForTimeout(300);await p.screenshot({path:A+'shots/wx-flip-en-live.png'})}
  if(mob&&st==='rain')fs.writeFileSync(A+'test/live-api-bar-log.txt',log.map(l=>JSON.stringify(l)).join('\n'));
  const texts=[];log.forEach(l=>{if(l&&texts[texts.length-1]!==l.text)texts.push(l.text)});
  check(st+': over '+WIN/1000+'s text goes Hinglish -> English -> Hinglish (...)',texts.length>=3&&texts.every((t,i)=>t===MSG[st][i%2]),texts.map(t=>t.slice(0,28)));
  const sw=await p.evaluate(w=>window.__wxsw.filter(x=>x<=w),WIN); // exact swap times (MutationObserver), immune to sampler delays from long tasks
  const gap=Math.max(...log.map((l,i)=>i?l.ms-log[i-1].ms:0));check(st+': swaps ~every 4s',sw.length>=2&&sw.slice(1).every((x,i)=>Math.abs(x-sw[i]-4000)<900),{swapsMs:sw,maxSamplerGapMs:gap});
  check(st+': bar height constant, fade class seen',new Set(log.filter(Boolean).map(l=>l.h)).size===1&&log.some(l=>l&&/cm-o/.test(l.cls)),[...new Set(log.filter(Boolean).map(l=>l.h))]);
  if(st==='rain'){const x=await p.evaluate(()=>({hdr:getComputedStyle(document.getElementById('CurrentLocationBtn'),'::before').content,drops:document.querySelectorAll('#cm-rain i').length,card:!!document.getElementById('conmart-pincode-checker')}));
   check('rain: header 75\u201390, drops, pincode card present',/75\u201390/.test(x.hdr)&&x.drops>0&&x.card,x)}
  await p.click('#cm-wx .cm-wx-x');await p.waitForTimeout(4500);check(st+': dismiss works and stays dismissed',await p.evaluate(()=>!document.getElementById('cm-wx')));
  check(st+': no console/page errors',p.errs.length===0,p.errs);await ctx.close();
 }
}
await br.close();console.log('\nSUMMARY\n'+res.join('\n'));console.log(res.filter(r=>r.startsWith('FAIL')).length+' failed of '+res.length);})();

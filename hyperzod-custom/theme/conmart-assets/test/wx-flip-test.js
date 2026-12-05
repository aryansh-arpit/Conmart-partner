// Playwright test of block.html v2 (inert JS + <img onerror> bootstrap) against the REAL live page, no request
// interception. Every injection goes through the exact Hyperzod pb-CustomHTML mount() pipeline (live/pbc.js):
// DOMParser -> <style>s extracted + scopeCSS('.CustomHTML--<id>') -> parseLinks -> body.innerHTML (+marker div)
// -> Vue innerHTML binding on <div class="color-scheme-exempt CustomHTML--<id>"><div innerHTML>.
const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');const fs=require('fs');
const A='/workspace/conmart-assets/',SH=A+'shots/wx-flip-';const BLOCK=fs.readFileSync(A+'block.html','utf8');
const JS=fs.readFileSync(A+'block/cm-block.min.js','utf8').trim();
const URL='https://conmart.hyperzod.me/en/m';
const res=[];const check=(n,ok,info)=>{res.push((ok?'PASS ':'FAIL ')+n);console.log(ok?'PASS':'FAIL',n,info!==undefined?JSON.stringify(info).slice(0,400):'')};
// The live Merchant page already carries a (previous) block.html in a CustomHTML block. Stop it booting (cmBoot=1 before any page
// script) and empty its container after load, so every check below exercises THIS block.html, as if it replaced the live one in admin.
const NEUTRALISE=()=>{window.cmBoot=1};
async function open(ctx,q){await ctx.addInitScript(NEUTRALISE);const p=await ctx.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push('pageerror: '+e.message));p.sentry403=0;p.on('response',r=>{if(r.status()===403&&/ingest\.[a-z.]*sentry\.io/.test(r.url()))p.sentry403++});
 p.on('console',m=>{if(m.type()!=='error')return;const t=m.text();
  // Hyperzod's own Sentry beacon (o1008315.ingest.us.sentry.io) returns 403 on SPA route changes, with or without the block
  if(/^Failed to load resource: the server responded with a status of 403/.test(t)&&/sentry\.io/.test((m.location()||{}).url||''))return;p.errs.push('console: '+t+' @'+((m.location()||{}).url||''))});
 await p.goto(URL+(q||''),{waitUntil:'domcontentloaded',timeout:60000});await p.waitForSelector('#HomePageBanners',{timeout:45000});await p.waitForTimeout(2500);
 p.liveBlock=await p.evaluate(()=>{let n=0;document.querySelectorAll('[class*=CustomHTML--]').forEach(c=>{if(c.querySelector('script#cm-block')){c.firstElementChild.innerHTML='';n++}});delete window.cmBoot;return {cleared:n,bundle:!!window.cmBundle,card:!!document.getElementById('conmart-pincode-checker')}});return p}
// exact pb-CustomHTML mount()
const hzMount=(p,html,id)=>p.evaluate(([t,id])=>{
 const scopeSingle=(e,t2)=>{if(!e)return'';if(e.startsWith(t2))return e;if(e.startsWith('&'))return t2+e.slice(1);const r=[':scope',':host',':root'].find(a=>e.startsWith(a));return r?t2+e.slice(r.length):['#ProductCategories'].find(a=>e===a||e.startsWith(a+' ')||e.startsWith(a+'.')||e.startsWith(a+':')||e.startsWith(a+'['))?t2+e:t2+' '+e};
 const scopeList=(e,t2)=>String(e||'').split(',').map(s=>scopeSingle(s.trim(),t2)).filter(Boolean).join(', ');
 const scopeCSS=(e,t2)=>{const s=document.createElement('style');s.textContent=e;document.head.appendChild(s);const out=[],n=s.sheet.cssRules;for(const l of n){if(l.type===1)out.push(scopeList(l.selectorText,t2)+' { '+l.style.cssText+' }');else if(l.type===4){const u=[];for(const g of l.cssRules)u.push(g.type===1?scopeList(g.selectorText,t2)+' { '+g.style.cssText+' }':g.cssText);out.push('@media '+l.media.mediaText+' { '+u.join(' ')+' }')}else out.push(l.cssText)}document.head.removeChild(s);return out.join(' ')};
 const e=new DOMParser().parseFromString('<body>'+t+'</body>','text/html');let css='';e.querySelectorAll('style').forEach(n=>{css+=n.textContent;n.remove()});
 const o='.CustomHTML--'+id;const st=e.createElement('style');st.textContent=scopeCSS(css,o);e.body&&e.body.appendChild(st);
 const host=location.host;e.querySelectorAll('a').forEach(a=>{const h=new URL(a.href).host;if(h===host){const r=a.href.replace('https://'+h,'');a.setAttribute('href','javascript:void(0)');a.setAttribute('onclick','window.HYPVUEAPP.$router.push(`'+r+'`);')}});
 let html=e.body.innerHTML;html+='<div id="custom-html-8b2q470a-6142-46a9-a542-a19t8d3f4322"></div>';
 const root=document.createElement('div');root.className='color-scheme-exempt CustomHTML--'+id;const inner=document.createElement('div');root.appendChild(inner);
 const after=document.querySelector('.merchant-page>[class*=CustomHTML--]:not(.CustomHTML--'+id+')')||document.getElementById('HomePageBanners');
 after.parentNode.insertBefore(root,after.nextSibling);inner.innerHTML=html; // = Vue innerHTML patch
 const imgAtMount=inner.querySelectorAll('img[onerror]').length;
 const m=document.getElementById('custom-html-8b2q470a-6142-46a9-a542-a19t8d3f4322');if(m)m.remove();
 return {imgAtMount,serializedHasOnerror:/<img[^>]+onerror="try\{if\(!window\.cmBoot\)/.test(html),scriptTypeKept:/<script id="cm-block" type="text\/plain">/.test(html),scoped:st.textContent.slice(0,60)};
},[html,id]);
// ---------- weather bar Hinglish <-> English flip ----------
const MSG={rain:['\uD83C\uDF27\uFE0F Baarish ki wajah se delivery mein 15\u201330 min extra lag sakte hain','\uD83C\uDF27\uFE0F Rain may delay delivery by 15\u201330 min. Thanks for your patience!'],
 hot:['\u2600\uFE0F Tez dhoop \u2013 cement, paint & chemicals safe packing mein aayenge','\u2600\uFE0F Intense heat \u2013 cement, paint & chemicals will arrive safely packed'],
 cold:['\uD83C\uDF2B\uFE0F Kohra/thand \u2013 delivery thodi late ho sakti hai','\uD83C\uDF2B\uFE0F Fog/cold \u2013 delivery may be slightly late']};
const snap=p=>p.evaluate(()=>{const w=document.getElementById('cm-wx');if(!w||!w.isConnected)return null;const t=w.querySelector('.cm-wx-t'),r=w.getBoundingClientRect(),tr=t.getBoundingClientRect(),cs=getComputedStyle(t);
 const lh=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.25;
 return {text:t.textContent,h:Math.round(r.height),top:Math.round(r.top),flip:t.classList.contains('cm-o'),anim:cs.animationName,trunc:t.scrollHeight>t.clientHeight+1,lines:Math.round(t.scrollHeight/lh),inBar:tr.top>=r.top-1&&tr.bottom<=r.bottom+1&&tr.left>=r.left-1&&tr.right<=r.right+1,docW:document.documentElement.scrollWidth,vw:innerWidth}});
async function sample(p,ms){const out=[];const t0=Date.now();while(Date.now()-t0<ms){const s=await p.evaluate(()=>{const w=document.getElementById('cm-wx');if(!w)return null;const t=w.querySelector('.cm-wx-t');return {text:t.textContent,h:Math.round(w.getBoundingClientRect().height),flip:t.classList.contains('cm-o'),anim:getComputedStyle(t).animationName,tr:getComputedStyle(t).transition}});out.push(s);await p.waitForTimeout(100)}return out}
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [vp,mob,name] of [[{width:1280,height:800},false,'desktop'],[{width:390,height:844},true,'mobile']]){
 console.log('\n=====',name);const mk=o=>br.newContext(Object.assign({viewport:vp,deviceScaleFactor:mob?2:1,isMobile:mob,hasTouch:mob},o||{}));
 for(const st of ['rain','hot','cold']){
  const vid=mob&&st==='rain';let ctx=await mk(vid?{recordVideo:{dir:'/tmp/wxvid',size:vp}}:{});const t0=Date.now();let p=await open(ctx,'?cmwx='+st);await hzMount(p,BLOCK,'sim');
  await p.waitForFunction(()=>document.getElementById('cm-wx'));const vStart=(Date.now()-t0)/1000;await p.waitForTimeout(300);
  const hi=await snap(p);if(mob&&st==='rain')await p.screenshot({path:SH+'hi.png'});
  const seq=await sample(p,10500);const texts=[];seq.forEach(s=>{if(s&&texts[texts.length-1]!==s.text)texts.push(s.text)});
  const exp=texts.map((t,i)=>MSG[st][i%2]);
  check(st+': alternates Hinglish/English over ~10s ('+texts.length+' states)',texts.length>=3&&texts.every((t,i)=>t===exp[i]),texts.map(t=>t.slice(0,30)));
  const hs=[...new Set(seq.filter(Boolean).map(s=>s.h))];
  check(st+': flip transition used (.cm-o seen), bar height constant during flips',seq.some(s=>s&&s.flip)&&hs.length===1,{heights:hs,flips:seq.filter(s=>s&&s.flip).length});
  // English state snapshot (wait for a non-flipping English moment)
  await p.waitForFunction(en=>{const t=document.querySelector('#cm-wx .cm-wx-t');return t&&t.textContent===en&&!/cm-[oi]/.test(t.className)&&getComputedStyle(t).transform==='none'&&getComputedStyle(t).opacity==='1'},MSG[st][1],{timeout:9000});
  const en=await snap(p);if(mob&&st==='rain')await p.screenshot({path:SH+'en.png'});
  check(st+': both texts fit (<=2 lines, not clamped, inside bar, same height, no sideways scroll)',[hi,en].every(s=>s&&!s.trunc&&s.lines<=2&&s.inBar&&s.docW<=s.vw)&&hi.h===en.h,{hi:hi&&{h:hi.h,lines:hi.lines,trunc:hi.trunc,inBar:hi.inBar},en:en&&{h:en.h,lines:en.lines,trunc:en.trunc,inBar:en.inBar}});
  if(st==='rain'){const x=await p.evaluate(()=>({hdr:getComputedStyle(document.getElementById('CurrentLocationBtn'),'::before').content,rain:!!document.getElementById('cm-rain')}));
   check('rain: header still 75\u201390 minutes + drops present',/75\u201390 minutes/.test(x.hdr)&&x.rain,x)}
  if(vid){await p.waitForTimeout(500)}
  // hidden tab -> no flips
  // (place() rewrites the same text every 700ms, so watch for a *different* text or a .cm-o flip, not raw mutations)
  const hid=await p.evaluate(async()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});const t=document.querySelector('#cm-wx .cm-wx-t'),a=t.textContent;let ch=0;
   for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,100));if(t.textContent!==a||t.classList.contains('cm-o'))ch++}Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});return {ch,same:t.textContent===a}});
  check(st+': tab hidden -> no flips for 5s',hid.ch===0&&hid.same,hid);
  // dismiss
  await p.click('#cm-wx .cm-wx-x');await p.waitForTimeout(4600);
  check(st+': dismiss button removes bar and it stays gone',await p.evaluate(()=>!document.getElementById('cm-wx')));
  check(st+': no console/page errors',p.errs.length===0,p.errs);
  const v=vid&&p.video();await ctx.close();if(v){fs.copyFileSync(await v.path(),'/tmp/wxflip.webm');fs.writeFileSync('/tmp/wxflip.start',String(vStart))}
 }
 // reduced motion: still swaps, no animation
 let ctx=await mk({reducedMotion:'reduce'});let p=await open(ctx,'?cmwx=rain');await hzMount(p,BLOCK,'sim');await p.waitForFunction(()=>document.getElementById('cm-wx'));
 const seq=await sample(p,9000);const texts=[];seq.forEach(s=>{if(s&&texts[texts.length-1]!==s.text)texts.push(s.text)});
 check('reduced motion: text still swaps, never animates (no .cm-o, transition none)',texts.length>=2&&texts[0]===MSG.rain[0]&&texts[1]===MSG.rain[1]&&!seq.some(s=>s&&(s.flip||s.tr!=='none 0s ease 0s'&&s.tr!=='all 0s ease 0s'&&s.tr!=='none')),{n:texts.length,flips:seq.filter(s=>s&&s.flip).length});
 check('reduced motion: no errors',p.errs.length===0,p.errs);await ctx.close();
}
await br.close();console.log('\nSUMMARY\n'+res.join('\n'));console.log(res.filter(r=>r.startsWith('FAIL')).length+' failed of '+res.length);})();

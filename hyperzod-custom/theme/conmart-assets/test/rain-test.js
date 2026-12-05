// Playwright test of block.html v2 (inert JS + <img onerror> bootstrap) against the REAL live page, no request
// interception. Every injection goes through the exact Hyperzod pb-CustomHTML mount() pipeline (live/pbc.js):
// DOMParser -> <style>s extracted + scopeCSS('.CustomHTML--<id>') -> parseLinks -> body.innerHTML (+marker div)
// -> Vue innerHTML binding on <div class="color-scheme-exempt CustomHTML--<id>"><div innerHTML>.
const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');const fs=require('fs');
const A='/workspace/conmart-assets/',SH=A+'shots/rain-drops-';const BLOCK=fs.readFileSync(A+'block.html','utf8');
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
// ---------- rain drops (#cm-rain) ----------
const rainSt=p=>p.evaluate(async()=>{const r=document.getElementById('cm-rain');if(!r)return {on:false,state:window.cmWxState};const cs=getComputedStyle(r),d=r.querySelectorAll('i');
 const tr=()=>[...d].slice(0,6).map(x=>getComputedStyle(x).transform).join('|');const t1=tr();await new Promise(z=>setTimeout(z,250));const t2=tr();
 const an=d[0].getAnimations();const card=document.getElementById('conmart-pincode-checker'),cr=card&&card.getBoundingClientRect();
 const hitCard=card?card.contains(document.elementFromPoint(cr.left+cr.width/2,Math.max(cr.top+10,Math.min(cr.bottom-10,innerHeight/2)))):null;
 const f=document.querySelector('#cm-chat .cf'),fr=f&&f.getBoundingClientRect(),hitChat=f?f.contains(document.elementFromPoint(fr.left+fr.width/2,fr.top+fr.height/2)):null;
 return {on:true,state:window.cmWxState,n:d.length,parent:r.parentNode===document.body,pos:cs.position,pe:cs.pointerEvents,z:cs.zIndex,rect:[r.offsetWidth,r.offsetHeight],vw:innerWidth,vh:innerHeight,
  cardZ:card&&getComputedStyle(card).zIndex,moving:t1!==t2,anim:an.length&&an[0].animationName+' '+an[0].playState,durs:[...new Set([...d].map(x=>x.style.animationDuration))].length,lefts:[...new Set([...d].map(x=>x.style.left))].length,hitCard,hitChat,docW:document.documentElement.scrollWidth}});
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [vp,mob,name,want] of [[{width:1280,height:800},false,'desktop',48],[{width:390,height:844},true,'mobile',22]]){
 console.log('\n=====',name);const mk=o=>br.newContext(Object.assign({viewport:vp,deviceScaleFactor:mob?2:1,isMobile:mob,hasTouch:mob},o||{}));
 // rain
 let ctx=await mk(mob?{recordVideo:{dir:'/tmp/rainvid',size:vp}}:{});let p=await open(ctx,'?cmwx=rain');const e0=p.errs.length;await hzMount(p,BLOCK,'sim');await p.waitForTimeout(2000);
 let r=await rainSt(p);
 check('rain: overlay present, fixed full-viewport, pointer-events none, z 1500 on body',r.on&&r.parent&&r.pos==='fixed'&&r.pe==='none'&&r.z==='1500'&&r.rect[0]===r.vw&&r.rect[1]===r.vh,r);
 check('rain: '+want+' drops with random left/duration',r.n===want&&r.durs>5&&r.lefts>5,{n:r.n,durs:r.durs,lefts:r.lefts});
 check('rain: drops animate (cmrain running, transform changes)',r.moving&&r.anim==='cmrain running',{moving:r.moving,anim:r.anim});
 check('rain: pincode card (z '+r.cardZ+') and chat launcher above drops (hit-test)',r.hitCard===true&&r.hitChat===true&&r.cardZ==='1501',r);
 check('rain: no sideways scroll',r.docW<=r.vw,r);
 await p.screenshot({path:SH+name+'.png'});
 if(mob){await p.waitForTimeout(4500);}
 await p.fill('#cm-pin-input','226001');await p.click('.cm-pin-btn');await p.waitForTimeout(600);
 check('rain: pincode check click works',await p.evaluate(()=>/We deliver to 226001/.test(document.getElementById('cm-pin-msg').textContent)));
 await p.click('#cm-chat .cf');await p.waitForTimeout(500);const co=await p.evaluate(()=>document.getElementById('cm-chat').className==='co');await p.click('#cm-chat .cx');await p.waitForTimeout(300);
 check('rain: chat opens/closes by click',co&&await p.evaluate(()=>document.getElementById('cm-chat').className!=='co'));
 // hidden tab -> paused
 const ps=await p.evaluate(async()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));const a=getComputedStyle(document.querySelector('#cm-rain i')).animationPlayState;
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));return [a,getComputedStyle(document.querySelector('#cm-rain i')).animationPlayState]});
 check('tab hidden -> paused, visible -> running',ps[0]==='paused'&&ps[1]==='running',ps);
 // leave homepage -> removed; back -> returns
 await p.evaluate(()=>window.HYPVUEAPP.$router.push('/en/search'));await p.waitForTimeout(2000);const away=await p.evaluate(()=>({path:location.pathname,rain:!!document.getElementById('cm-rain')}));
 await p.evaluate(()=>window.HYPVUEAPP.$router.push('/en/m'));await p.waitForSelector('#HomePageBanners',{timeout:30000});await p.waitForTimeout(1500);const back=await p.evaluate(()=>!!document.getElementById('cm-rain'));
 check('off the homepage (/en/search) -> no drops; back on /en/m -> drops again',away.path==='/en/search'&&!away.rain&&back,{away,back});
 // rain stops -> removed
 await p.evaluate(()=>{sessionStorage.setItem('cmwx_force','none');dispatchEvent(new CustomEvent('cm:pin'))});await p.waitForTimeout(1200);r=await rainSt(p);
 check('rain -> none: drops removed',!r.on&&r.state==='none',r);
 check('rain: no errors',p.errs.length===e0,p.errs);
 const vid=mob&&p.video();await ctx.close();if(vid)fs.copyFileSync(await vid.path(),'/tmp/rain-mobile.webm');
 // no drops: normal (live weather), hot, none, cold
 for(const q of ['','?cmwx=hot','?cmwx=none','?cmwx=cold']){ctx=await mk();p=await open(ctx,q);await hzMount(p,BLOCK,'sim');await p.waitForTimeout(q?2000:6000);r=await rainSt(p);
  check('page '+(q||'(normal, live weather='+r.state+')')+': '+(r.state==='rain'?'drops (really raining)':'no drops'),r.state==='rain'?r.on:!r.on,{state:r.state,on:r.on});await ctx.close()}
 // reduced motion
 ctx=await mk({reducedMotion:'reduce'});p=await open(ctx,'?cmwx=rain');await hzMount(p,BLOCK,'sim');await p.waitForTimeout(2000);r=await rainSt(p);
 check('prefers-reduced-motion + rain: no drops (bar still shown)',!r.on&&r.state==='rain'&&await p.evaluate(()=>!!document.getElementById('cm-wx')),r);await ctx.close();
}
await br.close();console.log('\nSUMMARY\n'+res.join('\n'));console.log(res.filter(r=>r.startsWith('FAIL')).length+' failed of '+res.length);})();

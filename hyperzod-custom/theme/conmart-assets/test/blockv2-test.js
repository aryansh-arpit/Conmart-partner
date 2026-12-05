// Playwright test of block.html v2 (inert JS + <img onerror> bootstrap) against the REAL live page, no request
// interception. Every injection goes through the exact Hyperzod pb-CustomHTML mount() pipeline (live/pbc.js):
// DOMParser -> <style>s extracted + scopeCSS('.CustomHTML--<id>') -> parseLinks -> body.innerHTML (+marker div)
// -> Vue innerHTML binding on <div class="color-scheme-exempt CustomHTML--<id>"><div innerHTML>.
const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');const fs=require('fs');
const A='/workspace/conmart-assets/',SH=A+'shots/blockv2-';const BLOCK=fs.readFileSync(A+'block.html','utf8');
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
const pinSt=p=>p.evaluate(()=>{const b=document.getElementById('conmart-pincode-checker');if(!b)return null;const m=document.getElementById('cm-pin-msg'),bar=b.querySelector('.cm-pd-bar');
 return {open:b.classList.contains('cm-pd-open'),bar:bar&&bar.textContent,msg:m.className+' | '+m.textContent,cards:document.querySelectorAll('#conmart-pincode-checker').length,bars:b.querySelectorAll('.cm-pd-bar').length,chevs:b.querySelectorAll('.cm-pd-chev').length,docW:document.documentElement.scrollWidth,vw:innerWidth}});
const wxSt=p=>p.evaluate(()=>{const w=document.getElementById('cm-wx');const r=e=>{if(!e)return null;const x=e.getBoundingClientRect();return [Math.round(x.x),Math.round(x.y),Math.round(x.width),Math.round(x.height)]};
 const lb=document.getElementById('CurrentLocationBtn'),ma=document.getElementById('MerchantAddress');
 const hit=w&&(()=>{const x=w.getBoundingClientRect();const e=document.elementFromPoint(x.left+x.width/3,x.top+x.height/2);return !!e&&w.contains(e)&&x.top>=-1&&x.top<=2&&x.height>=24})();
 return {bar:!!w&&w.isConnected,visibleAtTop:hit,cls:w&&w.className,text:w&&w.textContent,rect:r(w),state:window.cmWxState,docW:document.documentElement.scrollWidth,vw:innerWidth,
  header:lb?getComputedStyle(lb,'::before').content:null,headerRect:r(lb),badge:ma?getComputedStyle(ma,'::before').content:null}});
const bootSt=p=>p.evaluate(()=>({boot:window.cmBoot,bundle:window.cmBundle,runs:document.querySelectorAll('#cm-block-run').length,imgsLeft:document.querySelectorAll('[class*=CustomHTML--] img[onerror]').length,cards:document.querySelectorAll('#conmart-pincode-checker').length,chats:document.querySelectorAll('#cm-chat').length,css:document.querySelectorAll('#cm-css').length}));
const hscroll=async p=>{let worst=0;for(const y of [0,1500,4000,9000,99999]){const d=await p.evaluate(y=>{scrollTo(0,y);return document.documentElement.scrollWidth-innerWidth},y);await p.waitForTimeout(150);worst=Math.max(worst,d)}await p.evaluate(()=>scrollTo(0,0));return worst};
const H60='"Delivery in 60 minutes"',H75='"Delivery in 75\u201390 minutes"';
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [vp,mob,name] of [[{width:1280,height:800},false,'desktop'],[{width:390,height:844},true,'mobile']]){
 console.log('\n=====',name);
 const mk=async()=>br.newContext({viewport:vp,deviceScaleFactor:mob?2:1,isMobile:mob,hasTouch:mob});
 let ctx=await mk();let p=await open(ctx);let popups=0;ctx.on('page',()=>popups++);
 const pre=await p.evaluate(()=>({cmPinDrop:window.cmPinDrop,searchAnim:window.__cmSearchAnim,card:!!document.getElementById('conmart-pincode-checker'),bundle:window.cmBundle}));
 check('baseline: live block neutralised -> no card, no bundle before mount',!pre.card&&!pre.bundle,Object.assign(pre,{live:p.liveBlock}));
 const baseErrs=p.errs.length;
 const m1=await hzMount(p,BLOCK,'sim1');
 check('sim: serialized HTML keeps type="text/plain" script + <img onerror> attribute',m1.imgAtMount===1&&m1.serializedHasOnerror&&m1.scriptTypeKept,m1);
 await p.waitForTimeout(1500);
 const tc=await p.evaluate(()=>{const s=document.querySelector('.CustomHTML--sim1 script#cm-block');return s&&{text:s.textContent,type:s.type}});
 check('sim: stored JS textContent byte-identical after DOMParser+innerHTML (has < > & " \')',!!tc&&tc.text===JS&&/</.test(JS)&&/>/.test(JS)&&/&/.test(JS)&&/"/.test(JS)&&/'/.test(JS),tc&&{len:tc.text.length,expect:JS.length,type:tc.type});
 let b=await bootSt(p);
 check('bootstrap ran once: cmBoot=1, bundle=1, 1 #cm-block-run in head, img removed itself',b.boot===1&&b.bundle===1&&b.runs===1&&b.imgsLeft===0&&await p.evaluate(()=>document.getElementById('cm-block-run').parentNode===document.head),b);
 let s=await pinSt(p);
 check('exactly one pin card (1 bar, 1 chevron), 1 chat, 1 #cm-css',s&&s.cards===1&&s.bars===1&&s.chevs===1&&b.chats===1&&b.css===1,s);
 const neut=await p.evaluate(()=>({pdcss:(document.getElementById('conmart-pin-drop-css')||{textContent:''}).textContent.length,formId:document.querySelector('#conmart-pincode-checker form').id,oldForm:!!document.getElementById('cm-pin-form'),cssInHead:document.getElementById('cm-css').parentNode===document.head,
  cssGlobal:(()=>{const d=document.createElement('div');d.id='cm-chat';document.body.appendChild(d);const v=getComputedStyle(d).position;d.remove();return v})()}));
 check('old pin-drop neutralised, CSS copied to <head>, @supports CSS global',neut.pdcss===0&&neut.formId==='cm-pin-f'&&!neut.oldForm&&neut.cssInHead,neut);
 check('card before header section in .merchant-page, styled',await p.evaluate(()=>{const b=document.getElementById('conmart-pincode-checker');return b.parentNode.classList.contains('merchant-page')&&getComputedStyle(b).borderRadius==='14px'}));
 check('no saved pin -> card open',s.open,s);
 await p.screenshot({path:SH+name+'-pin-open.png'});
 await p.fill('#cm-pin-input','226001');await p.click('.cm-pin-btn');await p.waitForTimeout(600);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-result.png'});
 check('226001 -> ok result',s.open&&/cm-pin-ok/.test(s.msg)&&/We deliver to 226001 \u00b7 Lucknow/.test(s.msg),s.msg);
 await p.waitForTimeout(2600);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-collapsed.png'});
 check('collapses to "Delivering to 226001 \u00b7 Lucknow" + Change',!s.open&&/Delivering to 226001 \u00b7 Lucknow/.test(s.bar)&&/Change$/.test(s.bar),s.bar);
 await p.click('.cm-pd-bar');await p.waitForTimeout(700);s=await pinSt(p);check('bar click reopens',s.open,s);
 await p.fill('#cm-pin-input','560001');await p.click('.cm-pin-btn');await p.waitForTimeout(3000);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-wrong.png'});
 check('560001 stays open with error',s.open&&/cm-pin-bad/.test(s.msg)&&/outside our Lucknow service area/.test(s.msg),s.msg);
 await p.mouse.click(5,vp.height-5);await p.waitForTimeout(600);s=await pinSt(p);check('outside click collapses',!s.open,s);
 // Vue re-render of the same block (compAttributes watcher) -> new img fires again -> guard
 const m2=await hzMount(p,BLOCK,'sim2');await p.waitForTimeout(1500);b=await bootSt(p);
 check('2nd mount: img fired+removed, guard -> still 1 run / 1 card / 1 chat / 1 #cm-css',m2.imgAtMount===1&&b.imgsLeft===0&&b.runs===1&&b.cards===1&&b.chats===1&&b.css===1,b);
 // search animation
 const rev=await p.evaluate(()=>new Promise(r=>{const el=document.querySelector('#navSearchBar input, .web-main-search input, #MerchantStickyHeader input, #merchant-search-box .non-multi-merchant');if(!el)return r(null);
  const g=()=>(el.getAttribute('placeholder')||el.getAttribute('data-cm-hint')||'').length;let last=g(),dir=0,revs=0,n=0;const iv=setInterval(()=>{const v=g();if(v!==last){const d=v>last?1:-1;if(dir&&d!==dir)revs++;dir=d;last=v}if(++n>150){clearInterval(iv);r(revs)}},20)}));
 check('search placeholder animated by a single loop',rev!==null&&rev<=4,{reversals_in_3s:rev});
 // banner
 const hasB=await p.$('#HomePageBanners .swiper');
 if(!hasB)check('banner present',false);else{
  await p.evaluate(()=>{window.__vr=0;const ps=history.pushState;history.pushState=function(){window.__vr++;return ps.apply(this,arguments)};document.querySelector('#HomePageBanners').scrollIntoView({block:'center'})});await p.waitForTimeout(800);
  const u0=p.url();const box=await p.evaluate(()=>{const r=document.querySelector('#HomePageBanners .swiper').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]});
  if(mob)await p.touchscreen.tap(box[0],box[1]);else await p.mouse.click(box[0],box[1]);await p.waitForTimeout(2000);
  check('banner click blocked (no nav/new tab)',popups===0&&p.url()===u0&&await p.evaluate(()=>window.__vr)===0,{popups,url:p.url()});
  await p.evaluate(()=>{history.pushState=History.prototype.pushState;scrollTo(0,0)});
 }
 // chat
 let c=await p.evaluate(()=>{const cw=document.querySelector('#cm-chat .cw');return {links:cw.querySelectorAll('a').length,disp:getComputedStyle(cw).display,launcher:getComputedStyle(document.querySelector('#cm-chat .cf')).display}});
 check('chat: placeholder numbers -> no WA/call buttons, row hidden, launcher visible',c.links===0&&c.disp==='none'&&c.launcher!=='none',c);
 await p.click('#cm-chat .cf');await p.waitForTimeout(500);check('chat opens',await p.evaluate(()=>document.getElementById('cm-chat').className==='co'));
 await p.screenshot({path:SH+name+'-chat-open.png'});await p.click('#cm-chat .cx');await p.waitForTimeout(300);
 const hs=await hscroll(p);check('no horizontal scroll ('+vp.width+')',hs<=0,{overflowPx:hs});
 // SPA navigation away and back to Home (router), then Hyperzod remounts the block on the new Home render
 await p.evaluate(()=>window.HYPVUEAPP.$router.push('/en/search'));await p.waitForTimeout(2500);
 const away=await p.evaluate(()=>({path:location.pathname,home:!!document.getElementById('HomePageBanners'),chat:!!document.getElementById('cm-chat'),css:!!document.getElementById('cm-css')}));
 await p.evaluate(()=>window.HYPVUEAPP.$router.push('/en/m'));await p.waitForSelector('#HomePageBanners',{timeout:30000});await p.waitForTimeout(1500);
 const gone=await p.evaluate(()=>document.querySelectorAll('.CustomHTML--sim1,.CustomHTML--sim2').length);
 const m3=await hzMount(p,BLOCK,'sim3');await p.waitForTimeout(1500);b=await bootSt(p);s=await pinSt(p);
 check('SPA away+back: onerror fired on remount (img gone), guard -> 1 run, card re-placed once, chat+CSS persisted',away.path==='/en/search'&&!away.home&&gone===0&&m3.imgAtMount===1&&away.chat&&away.css&&b.imgsLeft===0&&b.runs===1&&b.bundle===1&&s&&s.cards===1&&b.chats===1&&b.css===1&&await p.evaluate(()=>document.getElementById('conmart-pincode-checker').parentNode.classList.contains('merchant-page')),{away,gone,m3,b,s});
 const errs=p.errs.slice(baseErrs);check('no console errors / page errors',errs.length===0,{errs,baseline:p.errs.slice(0,baseErrs)});
 await ctx.close();
 // weather + header swap
 for(const st of ['rain','hot','cold','none']){
  ctx=await mk();p=await open(ctx,'?cmwx='+st);const h0=(await wxSt(p)).header;await hzMount(p,BLOCK,'sim');await p.waitForTimeout(2000);const w=await wxSt(p);
  const msgOk=st==='none'?!w.bar:w.bar&&w.visibleAtTop&&w.cls.includes('cm-wx-'+st)&&{rain:/Baarish/,hot:/Tez dhoop/,cold:/Kohra/}[st].test(w.text);
  check(st+': bar '+(st==='none'?'hidden':'visible at top with right message')+', no sideways scroll',w.state===st&&msgOk&&w.docW<=w.vw,w);
  check(st+': header "'+(st==='rain'?'Delivery in 75\u201390 minutes':'Delivery in 60 minutes')+'"'+(st==='rain'?' (+ badge 75\u201390 min)':''),h0===H60&&(st==='rain'?w.header===H75&&/75\u201390 min delivery/.test(w.badge):w.header===H60&&/"60-min delivery"/.test(w.badge)),{before:h0,after:w.header,badge:w.badge,rect:w.headerRect});
  await p.screenshot({path:SH+name+'-wx-'+st+'.png'});
  if(st==='rain'){ // chat answer + restore when rain stops
   const ans=await p.evaluate(async()=>{document.querySelector('#cm-chat .cf').click();await new Promise(r=>setTimeout(r,300));document.querySelector('#cm-chat .cc button').click();await new Promise(r=>setTimeout(r,300));const t=[...document.querySelectorAll('#cm-chat .cb .cm')].map(x=>x.textContent).join(' | ');document.querySelector('#cm-chat .cx').click();return t});
   check('rain: chat delivery answer says 75\u201390 minutes',/75\u201390 minutes/.test(ans),ans.slice(0,200));
   await p.evaluate(()=>{sessionStorage.setItem('cmwx_force','none');dispatchEvent(new CustomEvent('cm:pin'))});await p.waitForTimeout(1200);const w2=await wxSt(p);
   check('rain -> not raining: bar removed, header restored to 60 minutes',w2.state==='none'&&!w2.bar&&w2.header===H60&&/"60-min delivery"/.test(w2.badge),w2);
  }
  check(st+': no errors',p.errs.length===0,p.errs);await ctx.close();
 }
 ctx=await mk();p=await open(ctx);await hzMount(p,BLOCK,'sim');await p.waitForTimeout(6000);let w=await wxSt(p);
 const cache=await p.evaluate(()=>sessionStorage.getItem('cmwx_lucknow'));
 check('no override -> real Open-Meteo weather ('+w.state+'), bar only if not "none", header matches',!!cache&&(w.state==='none'?!w.bar:w.bar)&&w.header===(w.state==='rain'?H75:H60),{w,cache});
 await p.screenshot({path:SH+name+'-wx-live.png'});check('live weather: no errors',p.errs.length===0,p.errs);await ctx.close();
}
await br.close();console.log('\nSUMMARY\n'+res.join('\n'));console.log(res.filter(r=>r.startsWith('FAIL')).length+' failed of '+res.length);})();

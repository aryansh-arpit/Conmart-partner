// Playwright test of block.html against the REAL live page (no request interception at all).
// Mode "exec": block injected as a page section right after #HomePageBanners, <script> executed (best case).
// Mode "hz-sim": replicates Hyperzod pb-CustomHTML mount() exactly (DOMParser -> styles extracted+scoped -> innerHTML).
const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');const fs=require('fs');
const A='/workspace/conmart-assets/',SH=A+'shots/block-';const BLOCK=fs.readFileSync(A+'block.html','utf8');
const URL='https://conmart.hyperzod.me/en/m';
const res=[];const check=(n,ok,info)=>{res.push((ok?'PASS ':'FAIL ')+n);console.log(ok?'PASS':'FAIL',n,info!==undefined?JSON.stringify(info).slice(0,300):'')};
async function open(ctx,q){const p=await ctx.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push('pageerror: '+e.message));p.on('console',m=>{if(m.type()==='error')p.errs.push('console: '+m.text())});
 await p.goto(URL+(q||''),{waitUntil:'domcontentloaded',timeout:60000});await p.waitForSelector('#HomePageBanners',{timeout:45000});await p.waitForTimeout(2500);return p}
const inject=(p,html)=>p.evaluate(html=>{const b=document.getElementById('HomePageBanners');const sec=document.createElement('div');sec.className='cm-sim-section CustomHTML--sim';
 const tmp=document.createElement('div');tmp.innerHTML=html;[...tmp.childNodes].forEach(n=>{if(n.tagName==='SCRIPT'){const s=document.createElement('script');s.id=n.id;s.textContent=n.textContent;sec.appendChild(s)}else sec.appendChild(n)});
 b.parentNode.insertBefore(sec,b.nextSibling);document.body.offsetWidth; b.parentNode.insertBefore(sec,b.nextSibling);},html);
// NB: the section is inserted, then scripts run on insertion (appendChild into a detached div doesn't execute; insertion into document does).
const inject2=(p,html)=>p.evaluate(html=>{const b=document.getElementById('HomePageBanners');const sec=document.createElement('div');sec.className='cm-sim-section CustomHTML--sim';
 b.parentNode.insertBefore(sec,b.nextSibling);const tmp=document.createElement('div');tmp.innerHTML=html;
 [...tmp.childNodes].forEach(n=>{if(n.tagName==='SCRIPT'){const s=document.createElement('script');s.id=n.id;s.textContent=n.textContent;sec.appendChild(s)}else sec.appendChild(n)})},html);
const pinSt=p=>p.evaluate(()=>{const b=document.getElementById('conmart-pincode-checker');if(!b)return null;const m=document.getElementById('cm-pin-msg'),bar=b.querySelector('.cm-pd-bar');
 return {open:b.classList.contains('cm-pd-open'),bar:bar&&bar.textContent,msg:m.className+' | '+m.textContent,cards:document.querySelectorAll('#conmart-pincode-checker').length,bars:b.querySelectorAll('.cm-pd-bar').length,chevs:b.querySelectorAll('.cm-pd-chev').length,docW:document.documentElement.scrollWidth,vw:innerWidth}});
const wxSt=p=>p.evaluate(()=>{const w=document.getElementById('cm-wx');const r=e=>{if(!e)return null;const x=e.getBoundingClientRect();return [Math.round(x.x),Math.round(x.y),Math.round(x.width),Math.round(x.height)]};
 return {bar:!!w&&w.isConnected,cls:w&&w.className,text:w&&w.textContent,rect:r(w),state:window.cmWxState,docW:document.documentElement.scrollWidth,vw:innerWidth}});
const hscroll=async p=>{let worst=0;for(const y of [0,1500,4000,9000,99999]){const d=await p.evaluate(y=>{scrollTo(0,y);return document.documentElement.scrollWidth-innerWidth},y);await p.waitForTimeout(150);worst=Math.max(worst,d)}await p.evaluate(()=>scrollTo(0,0));return worst};
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [vp,mob,name] of [[{width:1280,height:800},false,'desktop'],[{width:390,height:844},true,'mobile']]){
 console.log('\n=====',name);
 const mk=async()=>br.newContext({viewport:vp,deviceScaleFactor:mob?2:1,isMobile:mob,hasTouch:mob});
 let ctx=await mk();let p=await open(ctx);let popups=0;ctx.on('page',()=>popups++);
 const pre=await p.evaluate(()=>({cmPinDrop:window.cmPinDrop,searchAnim:window.__cmSearchAnim,card:!!document.getElementById('conmart-pincode-checker'),pdcss:(document.getElementById('conmart-pin-drop-css')||{}).textContent?.length||0,bundle:window.cmBundle}));
 check('live page has OLD footer scripts running, no card, no bundle (baseline)',pre.cmPinDrop===1&&pre.searchAnim===1&&!pre.card&&!pre.bundle&&pre.pdcss>0,pre);
 const baseErrs=p.errs.length;
 await inject2(p,BLOCK);await p.waitForTimeout(1500);
 let s=await pinSt(p);
 check('exactly one pin card (1 bar, 1 chevron), bundle ran once',s&&s.cards===1&&s.bars===1&&s.chevs===1&&await p.evaluate(()=>window.cmBundle===1&&document.querySelectorAll('#cm-chat').length===1&&document.querySelectorAll('#cm-css').length===1),s);
 const neut=await p.evaluate(()=>({pdcss:document.getElementById('conmart-pin-drop-css').textContent.length,formId:document.querySelector('#conmart-pincode-checker form').id,oldForm:!!document.getElementById('cm-pin-form'),cssInHead:document.getElementById('cm-css').parentNode===document.head}));
 check('old pin-drop CSS neutralised, old binder/pin-drop cannot attach (no #cm-pin-form), CSS copied to <head>',neut.pdcss===0&&neut.formId==='cm-pin-f'&&!neut.oldForm&&neut.cssInHead,neut);
 check('card sits before header section inside .merchant-page, styled',await p.evaluate(()=>{const b=document.getElementById('conmart-pincode-checker');return b.parentNode.classList.contains('merchant-page')&&getComputedStyle(b).borderRadius==='14px'}));
 check('no saved pin -> card open',s.open,s);
 await p.screenshot({path:SH+name+'-pin-open.png'});
 await p.fill('#cm-pin-input','226001');await p.click('.cm-pin-btn');await p.waitForTimeout(600);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-result.png'});
 check('226001 -> our ok result (not old binder text)',s.open&&/cm-pin-ok/.test(s.msg)&&/We deliver to 226001 \u00b7 Lucknow/.test(s.msg),s.msg);
 await p.waitForTimeout(2600);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-collapsed.png'});
 check('collapses to "Delivering to 226001 \u00b7 Lucknow" + Change',!s.open&&/Delivering to 226001 \u00b7 Lucknow/.test(s.bar)&&/Change$/.test(s.bar),s.bar);
 await p.click('.cm-pd-bar');await p.waitForTimeout(700);s=await pinSt(p);check('bar click reopens',s.open,s);
 await p.fill('#cm-pin-input','560001');await p.click('.cm-pin-btn');await p.waitForTimeout(3000);s=await pinSt(p);
 await p.screenshot({path:SH+name+'-pin-wrong.png'});
 check('560001 stays open with error',s.open&&/cm-pin-bad/.test(s.msg)&&/outside our Lucknow service area/.test(s.msg),s.msg);
 await p.mouse.click(5,vp.height-5);await p.waitForTimeout(600);s=await pinSt(p);
 check('outside click collapses (old pin-drop document listener stays inert)',!s.open,s);
 // double run guard: inject the block a 2nd time
 await inject2(p,BLOCK);await p.waitForTimeout(1500);
 check('2nd injection -> still 1 card / 1 chat / 1 #cm-css',await p.evaluate(()=>[document.querySelectorAll('#conmart-pincode-checker').length,document.querySelectorAll('#cm-chat').length,document.querySelectorAll('#cm-css').length,document.querySelectorAll('#cm-wx').length<=1].join()==='1,1,1,true'));
 // search animation: only one loop (few direction reversals)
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
  const nb=await p.$('#HomePageBanners .slider-next-btn');
  if(nb&&await nb.isVisible()){const act=()=>p.evaluate(()=>{const a=document.querySelector('#HomePageBanners .swiper-slide-active');return a?[...a.parentNode.children].indexOf(a):-1});const a0=await act();await nb.click();await p.waitForTimeout(1300);check('banner next arrow still works',await act()!==a0);}
  else check('banner next arrow visible',false,'not visible at this viewport');
  await p.evaluate(()=>scrollTo(0,0));
 }
 // chat
 let c=await p.evaluate(()=>{const cw=document.querySelector('#cm-chat .cw');return {links:cw.querySelectorAll('a').length,disp:getComputedStyle(cw).display,launcher:getComputedStyle(document.querySelector('#cm-chat .cf')).display}});
 check('chat: placeholder numbers -> no WA/call buttons, row hidden, launcher visible',c.links===0&&c.disp==='none'&&c.launcher!=='none',c);
 await p.click('#cm-chat .cf');await p.waitForTimeout(500);
 check('chat opens',await p.evaluate(()=>document.getElementById('cm-chat').className==='co'));
 await p.screenshot({path:SH+name+'-chat-open.png'});
 await p.click('#cm-chat .cx');await p.waitForTimeout(300);
 const hs=await hscroll(p);check('no horizontal scroll ('+vp.width+')',hs<=0,{overflowPx:hs});
 const errs=p.errs.slice(baseErrs);check('no console errors / page errors after injection',errs.length===0,{errs,baseline:p.errs.slice(0,baseErrs)});
 await ctx.close();
 // weather
 for(const st of ['rain','hot','cold']){
  ctx=await mk();p=await open(ctx,'?cmwx='+st);await inject2(p,BLOCK);await p.waitForTimeout(2000);const w=await wxSt(p);
  check(st+': bar shown with right message, no sideways scroll',w.bar&&w.state===st&&w.cls.includes('cm-wx-'+st)&&{rain:/Baarish/,hot:/Tez dhoop/,cold:/Kohra/}[st].test(w.text)&&w.docW<=w.vw,w);
  await p.screenshot({path:SH+name+'-wx-'+st+'.png'});check(st+': no errors',p.errs.length===0,p.errs);await ctx.close();
 }
 ctx=await mk();p=await open(ctx);await inject2(p,BLOCK);await p.waitForTimeout(6000);let w=await wxSt(p);
 const cache=await p.evaluate(()=>sessionStorage.getItem('cmwx_lucknow'));
 check('no override -> real Open-Meteo weather ('+w.state+'), bar only if not "none"',!!cache&&(w.state==='none'?!w.bar:w.bar),{w,cache});
 await p.screenshot({path:SH+name+'-wx-live.png'});check('live weather: no errors',p.errs.length===0,p.errs);await ctx.close();
}
// ---------- Hyperzod CustomHTML simulation (exact mount() pipeline from pb-CustomHTML-CIleTJgs.js) ----------
{console.log('\n===== hz-sim');const ctx=await br.newContext({viewport:{width:1280,height:800}});const p=await open(ctx,'?cmwx=rain');
 const r=await p.evaluate(t=>{
  const scopeSingle=(e,t2)=>{if(!e)return'';if(e.startsWith(t2))return e;if(e.startsWith('&'))return t2+e.slice(1);const r=[':scope',':host',':root'].find(a=>e.startsWith(a));return r?t2+e.slice(r.length):['#ProductCategories'].find(a=>e===a||e.startsWith(a+' ')||e.startsWith(a+'.')||e.startsWith(a+':')||e.startsWith(a+'['))?t2+e:t2+' '+e};
  const scopeList=(e,t2)=>String(e||'').split(',').map(s=>scopeSingle(s.trim(),t2)).filter(Boolean).join(', ');
  const scopeCSS=(e,t2)=>{const s=document.createElement('style');s.textContent=e;document.head.appendChild(s);const out=[],n=s.sheet.cssRules;for(const l of n){if(l.type===1)out.push(scopeList(l.selectorText,t2)+' { '+l.style.cssText+' }');else if(l.type===4){const u=[];for(const g of l.cssRules)u.push(g.type===1?scopeList(g.selectorText,t2)+' { '+g.style.cssText+' }':g.cssText);out.push('@media '+l.media.mediaText+' { '+u.join(' ')+' }')}else out.push(l.cssText)}document.head.removeChild(s);return out.join(' ')};
  const e=new DOMParser().parseFromString('<body>'+t+'</body>','text/html');let css='';e.querySelectorAll('style').forEach(n=>{css+=n.textContent;n.remove()});
  const st=e.createElement('style');st.textContent=scopeCSS(css,'.CustomHTML--sim');e.body.appendChild(st);
  const b=document.getElementById('HomePageBanners');const sec=document.createElement('div');sec.className='color-scheme-exempt CustomHTML--sim';const inner=document.createElement('div');sec.appendChild(inner);
  b.parentNode.insertBefore(sec,b.nextSibling);inner.innerHTML=e.body.innerHTML;
  return {scopedHead:st.textContent.slice(0,120)};
 },BLOCK);
 await p.waitForTimeout(3000);
 const q=await p.evaluate(()=>({bundleRan:!!window.cmBundle,card:!!document.getElementById('conmart-pincode-checker'),scriptInDom:!!document.querySelector('.CustomHTML--sim script'),
  cssGlobal:(()=>{const d=document.createElement('div');d.id='cm-chat';document.body.appendChild(d);const v=getComputedStyle(d).position;d.remove();return v})()}));
 console.log(r,q);
 check('hz-sim: <script> inside Custom Code block does NOT execute (Hyperzod renders via innerHTML)',!q.bundleRan&&!q.card&&q.scriptInDom,q);
 check('hz-sim: @supports-wrapped CSS escapes Hyperzod scoping (applies globally)',q.cssGlobal==='fixed',q);
 await p.screenshot({path:SH+'hz-sim.png'});await ctx.close();}
await br.close();console.log('\nSUMMARY\n'+res.join('\n'));console.log(res.filter(r=>r.startsWith('FAIL')).length+' failed of '+res.length);})();

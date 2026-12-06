const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [w,h,mob] of [[1280,800,false],[390,844,true]]){
const ctx=await br.newContext({viewport:{width:w,height:h},isMobile:mob,hasTouch:mob});const p=await ctx.newPage();
await p.goto('https://conmart.hyperzod.me/en/m',{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForSelector('#merchant-header-v3',{timeout:40000}).catch(()=>console.log('no hdr'));await p.waitForTimeout(2500);
const r=await p.evaluate(()=>{const al=document.querySelector('.v-alert');const q=s=>{const e=document.querySelector(s);return e?e.innerText.replace(/\s+/g,' ').slice(0,200):null};
const hits=[];const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=tw.nextNode()){if(/minute|mins?\b/i.test(n.nodeValue)){const b=n.parentElement.getBoundingClientRect();if(b.width>0&&b.top<1400)hits.push([n.nodeValue.trim().slice(0,60),Math.round(b.top),n.parentElement.tagName+'.'+String(n.parentElement.className).slice(0,50)])}}
return {alert:al&&[al.innerText.slice(0,150),al.getBoundingClientRect().height,getComputedStyle(al).display],appbar:q('#AppBar'),hdr:q('#merchant-header-v3'),hits,main:(()=>{const m=document.querySelector('main,.v-main');return m&&[m.tagName,m.className.slice(0,60),getComputedStyle(m).paddingTop]})()}});
console.log(w,JSON.stringify(r,null,1));await ctx.close()}
await br.close()})();

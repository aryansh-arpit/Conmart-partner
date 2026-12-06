const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');
(async()=>{const br=await chromium.launch({channel:'chrome'});
for(const [w,h,mob] of [[1280,800,false],[390,844,true]]){
const ctx=await br.newContext({viewport:{width:w,height:h},isMobile:mob,hasTouch:mob});const p=await ctx.newPage();
await p.goto('https://conmart.hyperzod.me/en/m',{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForSelector('#conmart-pincode-checker',{timeout:40000}).catch(()=>console.log('no card'));await p.waitForTimeout(3000);
const r=await p.evaluate(()=>{const out=[];const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=tw.nextNode()){if(/\b60\s*min/i.test(n.nodeValue)){let e=n.parentElement,path=[];for(let i=0;i<6&&e;i++){path.push(e.tagName+(e.id?'#'+e.id:'')+(e.className&&typeof e.className=='string'?'.'+e.className.trim().split(/\s+/).slice(0,3).join('.'):''));e=e.parentElement}const b=n.parentElement.getBoundingClientRect();out.push([n.nodeValue.trim().slice(0,80),Math.round(b.top),b.width>0,path.join(' < ')])}}
const mp=document.querySelector('.merchant-page');const kids=mp?[...mp.children].map(c=>c.tagName+'#'+c.id+'.'+String(c.className).slice(0,50)+' top='+Math.round(c.getBoundingClientRect().top)+' pos='+getComputedStyle(c).position):[];
const bodyKids=[...document.body.children].map(c=>c.tagName+'#'+c.id+'.'+String(c.className).slice(0,40));
const fixed=[...document.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e);return (s.position=='fixed'||s.position=='sticky')&&e.getBoundingClientRect().height>0}).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,50)+' '+getComputedStyle(e).position+' top='+Math.round(e.getBoundingClientRect().top)+' h='+Math.round(e.getBoundingClientRect().height)+' z='+getComputedStyle(e).zIndex);
return {out,kids,bodyKids,fixed,app:document.querySelector('#app')&&[...document.querySelector('#app').children].map(c=>c.tagName+'#'+c.id+'.'+String(c.className).slice(0,60))}});
console.log(w,JSON.stringify(r,null,1));await ctx.close()}
await br.close()})();

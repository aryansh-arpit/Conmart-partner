const {chromium,open}=require('./lib');
(async()=>{const b=await chromium.launch();
for(const [vp,m] of [[{width:1280,height:800},false],[{width:390,height:844},true]]){
 const {ctx,p}=await open(b,vp,undefined,m);
 console.log(p.url());
 console.log(await p.evaluate(()=>{const o={};const h=document.querySelector('#merchant-header-v3');o.hdr=!!h;
  if(h){let e=h,ch=[];while(e&&e!==document.body){ch.push(e.tagName+'#'+e.id+'.'+(e.className+'').slice(0,60));e=e.parentElement}o.chain=ch;
   o.sibs=[...h.parentElement.children].map(c=>c.tagName+'#'+c.id+'.'+(c.className+'').slice(0,50)+' order='+getComputedStyle(c).order+' h='+c.offsetHeight);}
  const a=document.querySelector('#AppBar');if(a){const r=a.getBoundingClientRect();o.appbar=[r.top,r.height,getComputedStyle(a).position];}
  const n=[...document.querySelectorAll('body *')].filter(e=>e.children.length<3&&/Check availability via pincode/.test(e.textContent)).slice(0,3).map(e=>{const r=e.getBoundingClientRect();return e.tagName+'#'+e.id+'.'+e.className+' '+r.top+' '+r.height});o.notice=n;
  o.pinScripts=[...document.scripts].filter(s=>/cm-pin-form/.test(s.textContent)).length;
  o.existing=!!document.getElementById('conmart-pincode-checker');
  return JSON.stringify(o,null,1)}));
 await p.screenshot({path:'/tmp/probe-'+vp.width+'.png'});
 await ctx.close();}
await b.close();})();

// Checks every CSS icon (data-URI SVGs, incl. the :root var-shared ones) still resolves + decodes, and the WhatsApp/call
// buttons get their icons once real links exist (simulated by adding the <a>s the chat builds for real numbers).
const fs=require('fs');let src=fs.readFileSync(__dirname+'/live-api-test.js','utf8');src=src.slice(0,src.indexOf('(async()=>{const br'));
src+=`(async()=>{const br=await chromium.launch({channel:'chrome'});const ctx=await br.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
const p=await open(ctx,'?cmwx=rain');await p.waitForSelector('#cm-chat .cf');await p.click('#cm-chat .cf');await p.waitForTimeout(600);
const r=await p.evaluate(async()=>{const cw=document.querySelector('#cm-chat .cw');cw.innerHTML='<a href="https://wa.me/911234567890">WhatsApp us</a><a href="tel:18001234567">Call</a>';
 const items=[['.cf','::before'],['.cx',null],['.cw a[href^="https://wa.me"]','::before'],['.cw a[href^="tel:"]','::before'],['form button',null]];const out={};
 for(const [sel,ps] of items){const e=document.querySelector('#cm-chat '+sel);const bi=e?getComputedStyle(e,ps).backgroundImage:'(no el)';const m=bi.match(/^url\\("(.*)"\\)$/s);
  let ok=false,w=0;if(m){const im=new Image();ok=await new Promise(r=>{im.onload=()=>r(true);im.onerror=()=>r(false);im.src=m[1]});w=im.naturalWidth}
  out[sel]={ok,w,start:bi.slice(0,60)}}
 out.colors={cf:getComputedStyle(document.querySelector('#cm-chat .cf')).boxShadow.slice(0,60),cxBg:getComputedStyle(document.querySelector('#cm-chat .cx')).backgroundColor,wa:getComputedStyle(document.querySelector('#cm-chat .cw a')).backgroundColor,waDisp:getComputedStyle(cw).display};return out});
console.log(JSON.stringify(r,null,1));await p.screenshot({path:'/workspace/conmart-assets/shots/chat-icons-probe.png'});console.log('errs',p.errs);await br.close()})();`;eval(src);

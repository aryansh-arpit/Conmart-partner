import { writeFileSync, existsSync } from 'node:fs';
const BASE='https://www.conmart.in';
const sm = await (await fetch(BASE+'/sitemap.xml')).text();
const paths=[...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1].replace(BASE,'')).filter(l=>l.startsWith('/p/'));
let next=0, ok=0;
async function w(){ while(next<paths.length){ const p=paths[next++]; const f='pages/'+p.slice(3)+'.html'; if(existsSync(f)) {ok++; continue;}
 for(let i=0;i<4;i++){ try{ const r=await fetch(BASE+p,{headers:{'user-agent':'ConmartMobileSnapshot/1.0'}}); if(r.ok){ writeFileSync(f, await r.text()); ok++; break;} }catch{} await new Promise(r=>setTimeout(r,600*(i+1))); } } }
await Promise.all(Array.from({length:4},w));
console.log('paths',paths.length,'saved',ok);

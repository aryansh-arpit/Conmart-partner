#!/bin/sh
# Rebuild /workspace/conmart-assets/block.html from block/cm-block.js + ../cm.css
# Output = <style>@supports{...}</style> + inert <script type="text/plain" id="cm-block">JS</script> + <img onerror> bootstrap.
set -e; cd "$(dirname "$0")"
# quote_style=1: single-quoted strings -> ~650 fewer \" escapes when Hyperzod stores the block as JSON
terser cm-block.js -c passes=2 -m --comments false -f ascii_only=true,quote_style=1 -o cm-block.min.js
node -e "
const C=require('/workspace/blinkit/pw/node_modules/clean-css');const fs=require('fs');
const o=new C({level:2}).minify(fs.readFileSync('../cm.css','utf8'));if(o.errors.length)throw o.errors;
// @supports wrapper: Hyperzod's CustomHTML scoper prefixes every plain/@media selector with .CustomHTML--<id>,
// but copies other at-rules verbatim -> wrapped CSS stays global. #cm-blk-css is the marker cm-block.js looks for.
// Post-minify compaction (visual no-ops): rgba() -> #rrggbbaa; raw < > inside SVG data URIs (only # and % need escaping);
// repeated url(...) / cubic-bezier values -> :root custom properties.
let st=o.styles.replace(/rgba\((\d+),(\d+),(\d+),(\.\d+|0|1)\)/g,(m,r,g,b,a)=>'#'+[r,g,b,Math.round(a*255)].map(n=>(+n).toString(16).padStart(2,'0')).join(''));
st=st.replace(/url\(\"data:image\/svg\+xml,[^\"]*\"\)/g,u=>u.replace(/%3C/g,'<').replace(/%3E/g,'>'));
const rep={};(st.match(/url\(\"[^\"]*\"\)|cubic-bezier\([^)]*\)/g)||[]).forEach(v=>rep[v]=(rep[v]||0)+1);
let vars='',vi=0;for(const v in rep){const n='--c'+(vi).toString(36);if(rep[v]*(v.length-n.length-5)-(v.length+n.length+2)<=0)continue;vi++;vars+=n+':'+v+';';st=st.split(v).join('var('+n+')')}
const css='@supports (display:block){#cm-blk-css{--cm:1}'+(vars?':root{'+vars.slice(0,-1)+'}':'')+st+'}';
fs.writeFileSync('cm.min.css',css);
const js=fs.readFileSync('cm-block.min.js','utf8').trim();
if(/<\/script/i.test(js)||/<\/style/i.test(css)||/<\/script/i.test(css)||/<!--/.test(js)||/<script/i.test(js))throw 'bad sequence';
if(/[^\x00-\x7F]/.test(js+css))throw 'non-ascii';
// Hyperzod renders the block with Vue innerHTML, so <script> never runs. The JS sits in an inert text/plain script
// (raw text survives DOMParser -> body.innerHTML -> innerHTML untouched); a broken data: image fires onerror once per
// mount, which copies that text into a real <script> in <head>. window.cmBoot = run-once guard across SPA remounts.
const boot=\"try{if(!window.cmBoot){var c=document.getElementById('cm-block');if(c){window.cmBoot=1;var s=document.createElement('script');s.id='cm-block-run';s.textContent=c.textContent;document.head.appendChild(s)}}}catch(e){}this.remove()\";
fs.writeFileSync('../block.html','<style id=\"cm-block-css\">'+css+'</style><script id=\"cm-block\" type=\"text/plain\">'+js+'</script><img src=\"data:,\" alt=\"\" width=\"1\" height=\"1\" style=\"display:none\" onerror=\"'+boot+'\">');
"
wc -c cm-block.min.js cm.min.css ../block.html; printf 'gzip: '; gzip -9c ../block.html | wc -c

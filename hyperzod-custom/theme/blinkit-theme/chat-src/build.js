const {minify}=require('/workspace/blinkit/pw/node_modules/terser');const fs=require('fs');
(async()=>{const src=fs.readFileSync(__dirname+'/chat.js','utf8');
const r=await minify(src,{compress:{passes:5,unsafe:true,unsafe_arrows:false},mangle:{toplevel:true},format:{ascii_only:true,comments:false,inline_script:true}});
let c=r.code.split('</').join('<\\/');const bad=[];if(/[^\x20-\x7e]/.test(c))bad.push('non-ascii/control');if(c.includes('</'))bad.push('</');if(c.includes('`'))bad.push('backtick');if(c.includes('<!--'))bad.push('<!--');if(c.includes('\t'))bad.push('tab');
if(!c.includes('"91XXXXXXXXXX"')||!c.includes('"1800XXXXXXX"'))bad.push('placeholders mangled');
const html='<script id="conmart-chat">'+c+'</script>';fs.writeFileSync('/workspace/blinkit/chat.html',html);
console.log('minified JS chars:',c.length,'| chat.html chars:',html.length,'| footer total:',6044+html.length,bad.length?'PROBLEMS '+bad:'checks ok');})();

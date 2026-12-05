const fs=require('fs');const top=fs.readFileSync('../pin-top.html','utf8'),drop=fs.readFileSync('../pin-drop.html','utf8');
function grab(src,pre){const m=src.match(/st\.textContent = ([\s\S]*?);\n/);return m[1];}
const E='cubic-bezier(.2,.8,.2,1)',B='#conmart-pincode-checker.cm-pin-top.cm-pd';
const a=eval(grab(top)),b=eval(grab(drop));
fs.writeFileSync('../footer-css-move.css','\n/* CM-PIN-CSS v3 */\n'+a+'\n'+b+'\n');

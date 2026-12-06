(function(){
if(window.cmFooterV3)return;window.cmFooterV3=1;
var D=document,K='conmart_serviceable_pincode';
function el(tag,cls,t){var e=D.createElement(tag);if(cls)e.className=cls;if(t)e.textContent=t;return e}
function byId(x){return D.getElementById(x)}
/* ---- binder ---- */
var S={},R=[[226001,31],[226101,4],[226201,3],[226301,3],[227105,1],[227107,1],[227111,1],[227115,2],[227125,1],[227305,1],[227405,1],[227809,1]];
R.forEach(function(r){for(var n=0;n<r[1];n++)S[r[0]+n]=1});
function bind(){var i=inp,m=msg;if(f.dataset.cmBound)return;f.dataset.cmBound='1';
f.addEventListener('submit',function(e){e.preventDefault();var p=(i.value||'').replace(/\D/g,'').slice(0,6);i.value=p;
if(p.length!==6){m.className='cm-pin-msg cm-pin-bad';m.textContent='Please enter a valid 6-digit pincode.'}
else if(S[p]){m.className='cm-pin-msg cm-pin-ok';m.textContent='\u2713 We deliver to '+p+' \u2014 CONMART LKO (Lucknow, typically within 20 km / same-day where available).';try{localStorage.setItem(K,p)}catch(e){}}
else if(/^226/.test(p)){m.className='cm-pin-msg cm-pin-ok';m.textContent='\u2713 '+p+' looks like Lucknow \u2014 we likely deliver. Confirm exact address at checkout.'}
else{m.className='cm-pin-msg cm-pin-bad';m.textContent='\u2717 Sorry, '+p+' is outside our Lucknow service area right now.'}})}
/* ---- search anim ---- */
var sa=el('style');sa.textContent='#merchant-search-box .non-multi-merchant[data-cm-hint]::before{content:attr(data-cm-hint) !important;}';D.head.appendChild(sa);
var W=['cement','tiles','wires','TMT bars','paint','pipes','plywood','switches','sand','bricks'],wi=0,wc=0,del=false;
function tick(){var w=W[wi],t='Search for '+w.slice(0,wc);
D.querySelectorAll('#navSearchBar input, .web-main-search input, #MerchantStickyHeader input').forEach(function(x){if(D.activeElement!==x&&!x.value)x.setAttribute('placeholder',t)});
D.querySelectorAll('#merchant-search-box .non-multi-merchant').forEach(function(x){x.setAttribute('data-cm-hint',t)});
var d=90;if(!del){if(wc<w.length)wc++;else{del=true;d=1400}}else{if(wc>0){wc--;d=45}else{del=false;wi=(wi+1)%W.length;d=300}}setTimeout(tick,d)}
setTimeout(tick,800);
/* ---- banner no-click ---- */
function block(e){var t=e.target;if(!t||!t.closest)return;if(!t.closest('#HomePageBanners'))return;
if(t.closest('.slider-prev-btn, .slider-next-btn, [id^="custom-swiper-button-"], .swiper-button-prev, .swiper-button-next, .swiper-pagination'))return;
if(e.type==='keydown'&&e.key!=='Enter'&&e.key!==' ')return;e.preventDefault();e.stopImmediatePropagation();e.stopPropagation()}
['click','auxclick','dblclick','keydown'].forEach(function(t){window.addEventListener(t,block,true)});
/* ---- pin-top ---- */
var box=el('div','cm-pin-wrap cm-pin-top');box.id='conmart-pincode-checker';
var inner=el('div','cm-pin-inner'),head=el('div','cm-pin-head'),ico=el('span','cm-pin-ico');ico.setAttribute('aria-hidden','true');
var NS='http://www.w3.org/2000/svg',svg=D.createElementNS(NS,'svg'),pa=D.createElementNS(NS,'path');
svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','20');svg.setAttribute('height','20');
pa.setAttribute('fill','#fff');pa.setAttribute('d','M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z');
svg.appendChild(pa);ico.appendChild(svg);
var lab=el('div','cm-pin-label','Check availability via pincode');lab.appendChild(el('span','cm-pin-sub','Delivery across Lucknow City within 20 km'));
head.appendChild(ico);head.appendChild(lab);
var f=el('form','cm-pin-form');f.id='cm-pin-form';f.setAttribute('novalidate','');
var inp=el('input','cm-pin-input');inp.id='cm-pin-input';inp.type='text';inp.setAttribute('inputmode','numeric');inp.maxLength=6;inp.placeholder='Enter 6-digit pincode';inp.setAttribute('aria-label','Pincode');inp.autocomplete='postal-code';
var sb=el('button','cm-pin-btn','Check');sb.type='submit';f.appendChild(inp);f.appendChild(sb);
var msg=el('div','cm-pin-msg');msg.id='cm-pin-msg';msg.setAttribute('aria-live','polite');
inner.appendChild(head);inner.appendChild(f);inner.appendChild(msg);box.appendChild(inner);
function place(){var h=byId('merchant-header-v3'),mp=h&&h.closest('.merchant-page');if(!mp)return;
var sec=h.parentElement===mp?h:h.parentElement;while(sec.parentElement!==mp)sec=sec.parentElement;
var old=byId('conmart-pincode-checker');if(old&&old!==box)old.remove();
if(box.parentElement!==mp||box.nextElementSibling!==sec)mp.insertBefore(box,sec)}
/* ---- pin-drop ---- */
var bar,txt,act,chev,last='',timer;
function saved(){var p='';try{p=localStorage.getItem(K)||''}catch(e){}return /^\d{6}$/.test(p)?p:last}
function render(){var p=saved(),ic=bar.firstChild;txt.textContent='';bar.classList.toggle('cm-pd-has',!!p);ic.textContent='';
if(p){ic.textContent='\u2713';txt.appendChild(D.createTextNode('Delivering to '));txt.appendChild(el('b','',p));txt.appendChild(el('i','',' \u00b7 Lucknow'));act.textContent='Change'}
else{ic.appendChild(svg.cloneNode(true));txt.textContent='Check delivery availability';act.textContent='Enter pincode'}}
function isOpen(){return box.classList.contains('cm-pd-open')}
function setOpen(o,focus){clearTimeout(timer);
if(o&&/cm-pin-ok/.test(msg.className)){msg.className='cm-pin-msg';msg.textContent=''}
if(!o){render();if(box.contains(D.activeElement))inp.blur()}
box.classList.toggle('cm-pd-open',o);bar.setAttribute('aria-expanded',o);chev.setAttribute('aria-expanded',o);chev.setAttribute('aria-label',o?'Collapse pincode checker':'Expand pincode checker');
if(o&&focus)setTimeout(function(){try{inp.focus({preventScroll:true});inp.select()}catch(e){}},60)}
new MutationObserver(function(){clearTimeout(timer);if(!/cm-pin-ok/.test(msg.className)||!msg.textContent)return;
var v=(inp.value||'').replace(/\D/g,'');if(v.length===6)last=v;timer=setTimeout(function(){setOpen(false)},2000)})
.observe(msg,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['class']});
inp.addEventListener('input',function(){clearTimeout(timer)});
bar=el('button','cm-pd-bar');bar.type='button';bar.setAttribute('aria-controls','cm-pin-form');
bar.appendChild(el('span','cm-pd-ico'));txt=el('span','cm-pd-txt');act=el('span','cm-pd-act');bar.appendChild(txt);bar.appendChild(act);
chev=el('button','cm-pd-chev','\u25BE');chev.type='button';chev.setAttribute('aria-controls','cm-pin-form');
box.insertBefore(bar,box.firstChild);box.appendChild(chev);box.classList.add('cm-pd');box.dataset.cmPd='1';
render();setOpen(!saved());
box.addEventListener('click',function(e){if(chev.contains(e.target)){setOpen(!isOpen(),true);return}if(!isOpen())setOpen(true,true)});
D.addEventListener('click',function(e){if(isOpen()&&box.isConnected&&!box.contains(e.target))setOpen(false)},true);
D.addEventListener('keydown',function(e){if((e.key==='Escape'||e.key==='Esc')&&isOpen())setOpen(false)});
place();setInterval(place,600);bind();
})();

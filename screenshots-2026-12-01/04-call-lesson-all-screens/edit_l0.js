// Lesson 1 ("How your loan works") edits: card 1 prompt, GCash / PDAX question, PDAX variants of cards 2 and 3.
// Usage: node edit_l0.js in.html out.html
const fs = require('fs');
let s = fs.readFileSync(process.argv[2], 'utf8');
const once = (from, to, label) => {
   const n = s.split(from).length - 1;
   if (n !== 1) throw new Error(`${label}: expected 1 match, got ${n}`);
   s = s.replace(from, () => to);
};
const lines = () => s.split('\n');

// ---------- card 1: explain, then the action (before-drag box only) ----------
once(
   'Drag the coin into your Moodeng app</div></div><div class="after">',
   'Drag the coin in to see how</div></div><div class="after">',
   'c1 big line'
);
// small line goes in front of the big line, inside .before of card 1
{
   const L = lines();
   const i = L.findIndex((l) => l.includes('Drag the coin in to see how</div></div><div class="after">'));
   const k = L[i].indexOf('<div class="before">') + '<div class="before">'.length;
   L[i] = L[i].slice(0, k) + '<div class="lede">Moodeng sends your loan into your Moodeng app.</div>' + L[i].slice(k);
   s = L.join('\n');
}

// ---------- card 2: PDAX copies of the prompt, the after text and the flow row ----------
once(
   'Drag the coin into GCrypto</div></div>',
   'Drag the coin into GCrypto</div>' +
      '<div data-ramp="pdax" style="font-size: 22px; font-weight: 800; line-height: 27px; letter-spacing: -0.01em; color: #6b55f7">' +
      '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6b55f7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -4px; margin-right: 6px"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11"></path><path d="M12 10.5V9a1.5 1.5 0 0 1 3 0v2"></path><path d="M15 11v-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L4 15.5a1.5 1.5 0 0 1 2.4-1.8L9 16"></path></svg>' +
      'Drag the coin into PDAX</div></div>',
   'c2 before'
);
{
   // mark the GCash prompt (the div just before our PDAX copy)
   const tag = '<div style="font-size: 22px; font-weight: 800; line-height: 27px; letter-spacing: -0.01em; color: #6b55f7">';
   const at = s.indexOf('Drag the coin into GCrypto</div>');
   const st = s.lastIndexOf(tag, at);
   s = s.slice(0, st) + tag.replace('<div ', '<div data-ramp="gcash" ') + s.slice(st + tag.length);
}
once(
   '<div style="font-size: 22px; font-weight: 800; line-height: 27px; letter-spacing: -0.01em">So you change it to pesos</div>\n<div style="margin-top: 2px; font-size: 15px; color: #7b6b8c">In GCrypto, inside GCash. The extra taps keep Moodeng free.</div>',
   '<div data-ramp="gcash" style="font-size: 22px; font-weight: 800; line-height: 27px; letter-spacing: -0.01em">So you change it to pesos</div>\n<div data-ramp="gcash" style="margin-top: 2px; font-size: 15px; color: #7b6b8c">In GCrypto, inside GCash. The extra taps keep Moodeng free.</div>' +
      '<div data-ramp="pdax" style="font-size: 22px; font-weight: 800; line-height: 27px; letter-spacing: -0.01em">So you send it to PDAX</div>\n<div data-ramp="pdax" style="margin-top: 2px; font-size: 15px; color: #7b6b8c">It turns into pesos there by itself. Then cash out to GCash or your bank.</div>',
   'c2 after'
);

const ROW_OPEN = '<div style="flex: 1; min-height: 0; padding: 18px 20px 0"><div style="display: flex; align-items: flex-start; justify-content: space-between">';
const ROW_GC = ROW_OPEN.replace('<div style="display: flex;', '<div data-ramp="gcash" style="display: flex;');
const LOGO = (src) => `<img src="${src}" alt="" style="width: 46px; height: 46px; border-radius: 14px; object-fit: cover">`;
const LABEL = (t) => `<span style="font-size: 13px; font-weight: 700; color: #3b2f4a; text-align: center; line-height: 16px">${t}</span>`;
const BADGE =
   '<span style="position: absolute; right: -6px; bottom: -6px; width: 22px; height: 22px; border-radius: 999px; background: #2F7BF6; color: #FFFFFF; font-size: 12px; font-weight: 800; display: grid; place-items: center; border: 2px solid #FFFFFF">$</span>';
const BANK =
   '<span style="width: 46px; height: 46px; border-radius: 14px; background: #eefbf2; display: grid; place-items: center"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2f7a3a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10l9-6 9 6"></path><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"></path><path d="M3 20h18"></path></svg></span>';

// the flow rows: [line index, row html]
const rowOf = (marker) => {
   const L = lines();
   const i = L.findIndex((l) => l.startsWith(ROW_OPEN) && l.includes(marker));
   if (i < 0) throw new Error('row not found: ' + marker);
   return i;
};
{
   const i = rowOf('Tap Sell');
   const L = lines();
   const gc = L[i];
   const inner = gc.slice(ROW_OPEN.length, gc.length - '</div></div>'.length);
   let px = inner;
   const mid = `<span style="position: relative; width: 46px; height: 46px">${LOGO('/bank-logos/gcash.webp')}${BADGE}</span>${LABEL('GCrypto in GCash')}`;
   if (!px.includes(mid)) throw new Error('c2 mid node');
   px = px.replace(mid, LOGO('/bank-logos/pdax.webp') + LABEL('PDAX'));
   px = px.replace('>Tap Sell<', '>Tap Cash out<');
   const last = LOGO('/bank-logos/gcash.webp') + LABEL('GCash');
   if (!px.endsWith(last + '</div>')) throw new Error('c2 last node');
   px = px.slice(0, px.length - (last + '</div>').length) + BANK + LABEL('GCash / bank') + '</div>';
   L[i] = ROW_GC + inner + '</div>' + '<div data-ramp="pdax" style="display: flex; align-items: flex-start; justify-content: space-between">' + px + '</div></div>';
   s = L.join('\n');
}

// ---------- card 3: PDAX → Buy USDC → USDC in PDAX → Send it back → Moodeng ----------
{
   const i = rowOf('Send it back');
   const L = lines();
   const gc = L[i];
   const inner = gc.slice(ROW_OPEN.length, gc.length - '</div></div>'.length);
   let px = inner;
   const first = LOGO('/bank-logos/gcash.webp') + LABEL('GCash');
   const mid = `<span style="position: relative; width: 46px; height: 46px">${LOGO('/bank-logos/gcash.webp')}${BADGE}</span>${LABEL('GCrypto in GCash')}`;
   if (!px.includes(first) || !px.includes(mid)) throw new Error('c3 nodes');
   px = px.replace(first, LOGO('/bank-logos/pdax.webp') + LABEL('PDAX'));
   px = px.replace(mid, `<span style="position: relative; width: 46px; height: 46px">${LOGO('/bank-logos/pdax.webp')}${BADGE}</span>${LABEL('USDC in PDAX')}`);
   L[i] = ROW_GC + inner + '</div>' + '<div data-ramp="pdax" style="display: flex; align-items: flex-start; justify-content: space-between">' + px + '</div></div>';
   s = L.join('\n');
}

// ---------- "← Back" on card 2 (to the question) ----------
{
   const L = lines();
   const i = L.findIndex((l) => l.startsWith('<div class="foot"') && l.includes('Next: pay it back'));
   if (i < 0) throw new Error('c2 foot');
   L[i] = L[i].replace(/<\/div>$/, '<button type="button" class="rq-chg" data-nav="ramp"><span aria-hidden="true">← </span>Back</button></div>');
   s = L.join('\n');
}

// ---------- the question screen, between card 1 and card 2 ----------
const PH =
   '<div class="ph" style="width: 370px; height: 700px; box-sizing: border-box; background: #FFFFFF; border-radius: 28px; border: 1px solid #E3DAF0; display: flex; flex-direction: column; overflow: hidden; font-family: \'SF Pro Display\', -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; color: #3b2f4a">';
const Q =
   `<section class="qstep" id="ramp">${PH}` +
   '<div style="background: #E5D9FD; padding: 16px 20px 10px"><div class="stepno">How your loan works</div></div>' +
   '<div class="rq">' +
   '<div class="rq-hero"><img src="/hippos/connect/hello.png" alt=""><div class="rq-bub"><h2 id="rq-h">Where will you change it to pesos?</h2></div></div>' +
   '<div class="rq-tiles" role="group" aria-labelledby="rq-h">' +
   '<button type="button" class="rq-t" data-c="gcash"><img src="/bank-logos/gcash.webp" alt=""><span>GCash</span></button>' +
   '<button type="button" class="rq-t" data-c="pdax"><img src="/bank-logos/pdax.webp" alt=""><span>PDAX</span></button>' +
   '</div>' +
   '<button type="button" class="rq-ns" data-c="not_sure">Not sure</button>' +
   '<div class="rq-ok" id="rq-ok" role="status" hidden><p class="rq-gc">Great! You\'ll cash out with GCrypto — it\'s inside your GCash app.</p><p class="rq-px">Great! You\'ll cash out with PDAX.</p>' +
   '<button type="button" class="rq-next" id="rq-next">Next<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -4px; margin-left: 8px"><path d="M4 12h15"></path><path d="M13 6l6 6-6 6"></path></svg></button></div>' +
   '</div>' +
   '<div class="foot" style="padding: 8px 20px 22px"><button type="button" class="rq-chg" id="rq-back"><span aria-hidden="true">← </span>Back</button></div>' +
   '</div></section>';
once('</div></section><section class="step" data-i="2">', '</div></section>' + Q + '<section class="step" data-i="2">', 'question screen');

// ---------- CSS ----------
const CSS = `
.lede{font-size:14px;line-height:19px;color:#7b6b8c;margin-bottom:2px}
body:not(.pdax) [data-ramp=pdax],body.pdax [data-ramp=gcash]{display:none !important}
.qstep{display:none}.qstep.on{display:block}
.rq{flex:1;display:flex;flex-direction:column;gap:14px;padding:6px 20px 0}
.rq-hero{display:flex;align-items:flex-end;gap:4px}
.rq-hero img{width:84px;height:96px;object-fit:contain;flex-shrink:0}
.rq-bub{position:relative;flex:1;margin-bottom:14px;background:#fff;border:2px solid #e5ddf0;border-radius:18px;box-shadow:0 3px 0 #e5ddf0;padding:12px 14px}
.rq-bub::before{content:"";position:absolute;left:-9px;bottom:16px;width:16px;height:16px;box-sizing:border-box;transform:rotate(45deg);background:#fff;border-left:2px solid #e5ddf0;border-bottom:2px solid #e5ddf0}
.rq-bub h2{position:relative;margin:0;font-size:20px;line-height:24px;font-weight:800;letter-spacing:-.01em;color:#6b55f7}
.rq-tiles{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.rq-t{min-height:132px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;border:2px solid #e5ddf0;border-bottom-width:5px;border-radius:20px;background:#fff;color:#3b2f4a;font-family:inherit;font-size:18px;font-weight:800;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.rq-t img{width:64px;height:64px;border-radius:16px;object-fit:cover;pointer-events:none}
.rq-t:active{transform:translateY(2px)}
.rq-t.pick{border-color:#6b55f7;background:#f3ecff;box-shadow:0 0 0 4px rgba(107,85,247,.18)}
.rq-ns{align-self:center;min-height:44px;padding:0 14px;border:0;background:none;color:#594d65;font-family:inherit;font-size:15px;font-weight:700;text-decoration:underline;text-underline-offset:3px}
.rq-ok{border:2px solid #4aa256;border-radius:18px;background:#eefbf2;padding:12px 14px;text-align:center;animation:show .3s both;cursor:pointer}
.rq-ok p{margin:0 0 10px;font-size:16px;line-height:21px;font-weight:700;color:#2f7a3a}
.rq-ok:not(.px) .rq-px,.rq-ok.px .rq-gc{display:none}
.rq-next{min-height:48px;width:100%;border:0;border-radius:14px;background:#6b55f7;color:#fff;font-family:inherit;font-size:16px;font-weight:700;box-shadow:0 4px 0 #4a35c9}
.rq-chg{display:block;margin:4px auto 0;min-height:40px;padding:0 12px;border:0;background:none;color:#594d65;font-family:inherit;font-size:14px;font-weight:700}
.qstep .foot{min-height:0}
@media (prefers-reduced-motion: reduce){.rq-ok{animation:none}}
@media (max-width:360px){.step div[style*="padding: 18px 20px 0"]{padding-left:12px !important;padding-right:12px !important}.step div[style*="width: 76px"]{width:64px !important}.step div[style*="flex: 1; display: flex; flex-direction: column"]{min-width:0}.step div[style*="flex: 1; display: flex; flex-direction: column"]>span{white-space:normal !important;text-align:center;font-size:11px !important;line-height:13px}}
`;
once('.go:checked ~ .foot .skip{display:none}\n</style>', '.go:checked ~ .foot .skip{display:none}' + CSS + '</style>', 'css');

// ---------- script: navigation through the question ----------
once(
   "steps.forEach((s,i)=>s.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>show(i+1))));",
   "steps.forEach((s,i)=>s.querySelectorAll('button').forEach(b=>{if(b.dataset.nav==='ramp'){b.addEventListener('click',()=>showQ());return;}b.addEventListener('click',()=>i===0?showQ():show(i+1));}));",
   'nav loop'
);
const JS = `
/* ---- GCash or PDAX (lesson state only; nothing is saved) ---- */
const rq=document.getElementById('ramp'),rqOk=document.getElementById('rq-ok');let RAMP='gcash',rqTimer=0,rqGone=false;
const RM=()=>window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function setRamp(r){RAMP=r==='pdax'?'pdax':'gcash';document.body.classList.toggle('pdax',RAMP==='pdax');
 document.querySelectorAll('.c2 img,.c3 img').forEach(im=>{const o=im.dataset.o||(im.dataset.o=im.getAttribute('src'));if(!/img\\/s[23][ab]\\.jpg$/.test(o))return;im.setAttribute('src',RAMP==='pdax'?o.replace('.jpg','-pdax.jpg'):o);});
 document.querySelectorAll('.c2 span,.c3 span').forEach(sp=>{const o=sp.dataset.o||(sp.textContent.trim()==='GCrypto'?(sp.dataset.o='GCrypto'):'');if(o)sp.textContent=RAMP==='pdax'?'PDAX':'GCrypto';});}
function showQ(){clearTimeout(rqTimer);rqGone=false;rqOk.hidden=true;rq.querySelectorAll('.rq-t').forEach(t=>t.classList.remove('pick'));steps.forEach(s=>s.classList.remove('on'));end.classList.remove('on');rq.classList.add('on');window.scrollTo(0,0);}
function leaveQ(){if(rqGone)return;rqGone=true;clearTimeout(rqTimer);show(1);}
const showBase=show;show=function(n){rq.classList.remove('on');showBase(n);};
rq.querySelectorAll('.rq-t').forEach(t=>t.addEventListener('click',()=>{const c=t.dataset.c;setRamp(c);track('lesson_ramp_choice',{choice:c});
 rq.querySelectorAll('.rq-t').forEach(x=>x.classList.toggle('pick',x===t));rqOk.classList.toggle('px',c==='pdax');rqOk.hidden=false;rqGone=false;clearTimeout(rqTimer);
 if(navigator.vibrate)navigator.vibrate(18);pop();if(!RM())rqTimer=setTimeout(leaveQ,1200);}));
rq.querySelector('.rq-ns').addEventListener('click',()=>{setRamp('gcash');track('lesson_ramp_choice',{choice:'not_sure'});rqGone=false;leaveQ();});
rqOk.addEventListener('click',leaveQ);
document.getElementById('rq-back').addEventListener('click',()=>{clearTimeout(rqTimer);show(0);});
`;
once("track('loan_lesson_started',{});setup();", "track('loan_lesson_started',{});setup();" + JS, 'js');
once(
   "document.getElementById('again').addEventListener('click',()=>{document.querySelectorAll('.go').forEach(c=>c.checked=false);setup();show(0);});",
   "document.getElementById('again').addEventListener('click',()=>{document.querySelectorAll('.go').forEach(c=>c.checked=false);setup();setRamp('gcash');show(0);});",
   'again'
);

// ---------- explainer sheets for the PDAX pictures ----------
once(
   " 'GCash':['/bank-logos/gcash.webp','GCash','Your pesos land in your GCash balance.','Spend them or cash out, the way you always do.']};",
   " 'GCash':['/bank-logos/gcash.webp','GCash','Your pesos land in your GCash balance.','Spend them or cash out, the way you always do.'],\n" +
      " 'PDAX':['/bank-logos/pdax.webp','PDAX','An app for pesos and USDC. Send your USDC there and it turns into pesos.','When you send, pick the coin called USDCBASE.'],\n" +
      " 'USDC in PDAX':['/bank-logos/pdax.webp','USDC in PDAX','Buy USDC with your pesos in PDAX.','Then send it back. Pick the coin called USDCBASE.'],\n" +
      " 'GCash / bank':['/bank-logos/gcash.webp','GCash or your bank','Cash out from PDAX to GCash or your bank.','Spend your pesos the way you always do.']};",
   'info'
);

// ---------- Filipino (NEEDS A NATIVE CHECK: every entry added here) ----------
const TL_ADD = {
   'Moodeng sends your loan into your Moodeng app.': 'Ipinapadala ni Moodeng ang loan mo sa Moodeng app mo.',
   'Drag the coin in to see how': 'I-drag ang coin para makita kung paano',
   'Where will you change it to pesos?': 'Saan mo ito gagawing piso?',
   'Not sure': 'Hindi sigurado',
   "Great! You'll cash out with GCrypto — it's inside your GCash app.": 'Ayos! Sa GCrypto ka magka-cash out — nasa loob ito ng GCash app mo.',
   "Great! You'll cash out with PDAX.": 'Ayos! Sa PDAX ka magka-cash out.',
   'Next': 'Sunod',
   'Drag the coin into PDAX': 'I-drag ang coin sa PDAX',
   'So you send it to PDAX': 'Kaya ipapadala mo ito sa PDAX',
   'It turns into pesos there by itself. Then cash out to GCash or your bank.': 'Kusa itong nagiging piso doon. Tapos i-cash out sa GCash o bank mo.',
   'GCash / bank': 'GCash / bank',
   'USDC in PDAX': 'USDC sa PDAX',
   'An app for pesos and USDC. Send your USDC there and it turns into pesos.': 'App para sa piso at USDC. Ipadala doon ang USDC mo at magiging piso ito.',
   'When you send, pick the coin called USDCBASE.': 'Pagpapadala, piliin ang coin na USDCBASE.',
   'Buy USDC with your pesos in PDAX.': 'Bumili ng USDC gamit ang piso mo sa PDAX.',
   'Then send it back. Pick the coin called USDCBASE.': 'Tapos ibalik ito. Piliin ang coin na USDCBASE.',
   'GCash or your bank': 'GCash o bank mo',
   'Cash out from PDAX to GCash or your bank.': 'Mag-cash out mula PDAX papunta sa GCash o bank mo.',
   'Spend your pesos the way you always do.': 'Gastusin ang piso mo gaya ng dati.'
};
{
   const L = lines();
   const i = L.findIndex((l) => l.startsWith('const TL={'));
   const add = Object.entries(TL_ADD).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',');
   L[i] = L[i].replace(/\};$/, `,/* NEEDS A NATIVE CHECK (call lesson, 2026-12-01): */${add}};`);
   if (L[i] === lines()[i]) throw new Error('TL');
   s = L.join('\n');
}
fs.writeFileSync(process.argv[3], s);
console.log('ok', s.length);

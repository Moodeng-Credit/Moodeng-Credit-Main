// Lesson 2 ("When to pay"): the slider follows the new ladder (supabase/migrations/20261129100000_ladder_five_groups.sql
// "THE TIER RULE" + 20261201180000_grace_half_step.sql). Usage: node edit_l1.js in.html out.html
const fs = require('fs');
let s = fs.readFileSync(process.argv[2], 'utf8');
const between = (a, b, to, label) => {
   const i = s.indexOf(a);
   const j = s.indexOf(b, i + a.length);
   if (i < 0 || j < 0 || s.indexOf(a, i + 1) >= 0) throw new Error('between: ' + label);
   s = s.slice(0, i) + to + s.slice(j);
};
const once = (from, to, label) => {
   const n = s.split(from).length - 1;
   if (n !== 1) throw new Error(`${label}: expected 1, got ${n}`);
   s = s.replace(from, () => to);
};

// ---------- markup ----------
between(
   '<div class="wrap"><div class="ph" id="ph">',
   '<script>',
   `<div class="wrap"><div class="ph" id="ph">
<div class="top"><div class="kick">When to pay</div>
<div class="hero"><img id="hip" src="/hippos/connect/hello.png" alt=""><div class="bub" id="bub"><h1 id="t">Drag Moodeng to see what each day gives you</h1><p id="s">Your loan is 30 days.</p></div></div></div>
<div class="body">
<div class="res z0" id="res"><div class="d" id="rd">Pay on day 1 · Nov 21</div><div class="v" id="rv">Thanks for paying early!</div><div class="w" id="rw">Paying early is OK! Your limit can grow from day 7.</div></div>
<div class="road" id="road"><span class="yay" id="yay">Best days!</span>
<div class="bar"><span class="z0" id="b0"></span><span class="z1" id="b1"></span><span class="z2" id="b2"></span><span class="z3" id="b3"></span></div>
<div class="ticks"><span class="tk" data-d="1">Day 1</span><span class="tk" data-d="7">Day 7</span><span class="tk" data-d="15">Day 15</span><span class="tk" data-d="30">Day 30</span></div>
<div class="tok idle" id="tok" role="slider" aria-label="Day you pay" aria-valuemin="1" aria-valuemax="32" aria-valuenow="1" tabindex="0"><img src="/hippos/connect/hello.png" alt=""></div>
<svg class="hand" viewBox="0 0 24 24" fill="#FFFFFF" stroke="#3b2f4a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11V9a1.5 1.5 0 0 1 3 0v2v-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L4 15.5a1.5 1.5 0 0 1 2.4-1.8L9 16z"/></svg>
</div>
<div class="legend lg-grow"><span><i class="z0"></i>Early</span><span><i class="z1"></i>Some growth</span><span><i class="z2"></i>Biggest growth</span><span><i class="z3"></i>2 days late = half</span></div><div class="legend lg-flat"><span><i class="z1"></i>On time</span><span><i class="z3"></i>Late</span></div>
</div>
<div class="ft"><button type="button" class="set" id="set">Pay on this day</button><button type="button" class="fin" id="fin">Got it</button><a class="again" href="#" id="again">Try again</a></div>
</div></div>
`,
   'markup'
);

// ---------- css ----------
once(
   '@media (prefers-reduced-motion: reduce){.tok.idle,.hand,.res.bad{animation:none}.won .yay{animation:none;opacity:1}}',
   '@media (prefers-reduced-motion: reduce){.tok.idle,.hand,.res.bad{animation:none}.won .yay{animation:none;opacity:1}}\n' +
      '.body{gap:30px}\n' +
      '.res.z0{background:#f6f5f9}.res.z1{background:#f3ecff;border-color:#cdbffb}.res.z1 .v{color:#5a3fe0}\n' +
      '.res.z2{background:linear-gradient(180deg,#fff1c2,#fffaf0);border-color:#f2a516}.res.z2 .v{color:#9a5b00}\n' +
      '.res.z3{background:#fff1f1;border-color:#f5c2c2}.res.z3 .v{color:#b42318}\n' +
      '.bar span.z0,.legend i.z0{background:#e7e2ee}.bar span.z1,.legend i.z1{background:#cdbffb}.bar span.z2,.legend i.z2{background:linear-gradient(180deg,#ffe27a,#ffbe1a)}.bar span.z3,.legend i.z3{background:#f5c2c2}\n' +
      '.bar span{flex:none}\n' +
      '.legend.lg-flat{display:none}.flat .legend.lg-grow{display:none}.flat .legend.lg-flat{display:flex}.flat .tk[data-d="7"]{display:none}\n' +
      '.ticks .tk{position:absolute;transform:translateX(-50%);white-space:nowrap}\n' +
      '.legend{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:-14px;font-size:12px;font-weight:700;color:#594d65}\n' +
      '.legend span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.legend i{width:12px;height:12px;border-radius:4px;display:inline-block}',
   'css'
);

// ---------- words (Filipino NEEDS A NATIVE CHECK: every entry added here) ----------
const TL_ADD = {
   'Drag Moodeng to see what each day gives you': 'I-drag si Moodeng para makita ang makukuha mo bawat araw',
   'Thanks for paying early!': 'Salamat sa maagang bayad!',
   'Paying early is OK! Your limit can grow from day 7.': 'OK lang magbayad nang maaga! Pwedeng lumaki ang limit mo simula araw 7.',
   'Your limit can grow': 'Pwedeng lumaki ang limit mo',
   'You get a limit spin: a chance at a raise. The gold days give the most.': 'May limit spin ka: tsansang tumaas ang limit. Pinakamalaki sa gold na araw.',
   'Your limit grows the most': 'Pinakamalaki ang paglaki ng limit mo',
   'Pay on time in the gold part for your full raise.': 'Magbayad on time sa gold na bahagi para sa buong pagtaas.',
   'Half the raise': 'Kalahati ng pagtaas',
   'A little late: your limit grows half as much. More than 2 days late: no raise.': 'Medyo late: kalahati lang ang paglaki ng limit mo. Lampas 2 araw na late: walang pagtaas.',
   'Early': 'Maaga',
   'Some growth': 'May paglaki',
   'Biggest growth': 'Pinakamalaking paglaki',
   '2 days late = half': '2 araw late = kalahati',
   'Day 7': 'Araw 7',
   'Try to pay on time. Slide back to day 30 or before.': 'Subukang magbayad on time. I-slide pabalik sa araw 30 o bago.',
   "That's when your limit grows the most.": 'Dyan pinakamalaki ang paglaki ng limit mo.',
   'Paying early is OK too. The gold days grow it the most.': 'OK din magbayad nang maaga. Pinakamalaki ang paglaki sa gold na araw.',
   // the on-time-only version (call_lesson_context grows = false)
   'Drag Moodeng to the day you would pay': 'I-drag si Moodeng sa araw na magbabayad ka',
   'On time': 'On time',
   'Late': 'Late',
   'Pay by day 30. Paying on time keeps your Moodeng loans open.': 'Magbayad bago o sa araw 30. Kapag on time ka, bukas pa rin ang Moodeng loans mo.',
   'Late: no new Moodeng loans until you pay.': 'Late: walang bagong Moodeng loan hangga\'t hindi ka nagbabayad.',
   'Paying on time keeps your Moodeng loans open.': 'Kapag on time ka, bukas pa rin ang Moodeng loans mo.'
};
{
   const L = s.split('\n');
   const i = L.findIndex((l) => l.startsWith('const TL={'));
   const add = Object.entries(TL_ADD).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',');
   L[i] = L[i].replace(/\};$/, `,/* NEEDS A NATIVE CHECK (call lesson, 2026-12-01): */${add}};`);
   s = L.join('\n');
}
once(
   "const TLR=[",
   "const TLR=[[/^Best: pay (.+)$/,m=>'Pinakamaganda: magbayad '+m[1]],[/^Pay (\\d) days? late · (.+)$/,m=>'Bayad nang '+m[1]+' araw na late · '+m[2]],[/^Your limit grows the most, up to (.+)$/,m=>'Pinakamalaki ang paglaki ng limit mo, hanggang '+m[1]],[/^Pay by (.+)$/,m=>'Magbayad bago o sa '+m[1]],",
   'TLR'
);

// ---------- logic ----------
between(
   "const $=id=>document.getElementById(id)",
   '</script>',
   `const $=id=>document.getElementById(id),ph=$('ph'),road=$('road'),tok=$('tok'),res=$('res');
// The loan starts today (the viewer's own clock): day 1 is tomorrow.
const START=new Date();START.setHours(0,0,0,0);let day=1,won=false;
// The growth rule (ladder gate open): repaid under 7 days after funding -> no raise; 7 days or more but before the
// loan's second half -> one limit spin; second half and on time -> the full step; late but within 48 hours of the
// due day -> half the step; later -> nothing. Days 31-32 are the late tail.
const LOW=(window.MOODENG_LOAN&&'lowIncome' in window.MOODENG_LOAN)?!!window.MOODENG_LOAN.lowIncome:false;
const SPIN_FROM=7,BEST_FROM=15,LAST=30,MAX=32;
const NEXT=(window.MOODENG_LOAN&&typeof window.MOODENG_LOAN.nextLimit==='string'&&window.MOODENG_LOAN.nextLimit)||'';
// grows false (call_lesson_context: their limit does not grow): no growth zones, only on time vs late.
// Late (after the due day) = the app keeps them on the pay-back screen, no new loans, until they pay.
const GROWS=!(window.MOODENG_LOAN&&window.MOODENG_LOAN.grows===false);
const zone=d=>GROWS?(d<SPIN_FROM?0:d<BEST_FROM?1:d<=LAST?2:3):(d<=LAST?1:3);
const Z=[{v:'Thanks for paying early!',w:'Paying early is OK! Your limit can grow from day 7.'},
 {v:'Your limit can grow',w:'You get a limit spin: a chance at a raise. The gold days give the most.'},
 {v:NEXT?'Your limit grows the most, up to '+NEXT:'Your limit grows the most',w:'Pay on time in the gold part for your full raise.'},
 {v:'Half the raise',w:'A little late: your limit grows half as much. More than 2 days late: no raise.'}];
if(!GROWS){Z[1]={v:'On time',w:'Pay by day 30. Paying on time keeps your Moodeng loans open.'};Z[3]={v:'Late',w:'Late: no new Moodeng loans until you pay.'};}
const frac=d=>(d-1)/(MAX-1),unfrac=f=>1+f*(MAX-1);
const fmt=d=>{const x=new Date(START);x.setDate(x.getDate()+d);return x.toLocaleDateString('en-US',{month:'short',day:'numeric'});};
// "Dec 16–31" (one month) or "Dec 16 – Jan 1"; the app's own number wins when it sends one.
const span=(a,b)=>{const x=fmt(a),y=fmt(b);return x.split(' ')[0]===y.split(' ')[0]?x+'–'+y.split(' ')[1]:x+' – '+y;};
const PAY_DAYS=(window.MOODENG_LOAN&&typeof window.MOODENG_LOAN.payDays==='string'&&window.MOODENG_LOAN.payDays)||span(BEST_FROM,LAST);
function layout(){const w=road.clientWidth-58;const at=d=>29+frac(d)*w;
 const edges=(GROWS?[1,SPIN_FROM,BEST_FROM,LAST+1,MAX+1]:[1,1,LAST+1,LAST+1,MAX+1]).map(d=>Math.min(1,frac(d-.5)));edges[0]=0;edges[1]=GROWS?edges[1]:0;edges[4]=1;
 [0,1,2,3].forEach(i=>{$('b'+i).style.width=((edges[i+1]-edges[i])*100)+'%';});
 document.querySelectorAll('.tk').forEach(t=>{t.style.left=at(+t.dataset.d)+'px';});paint();}
function paint(){const w=road.clientWidth-58,x=29+frac(day)*w;tok.style.left=x+'px';tok.setAttribute('aria-valuenow',day);const z=zone(day);
 $('rd').textContent=(z===3?'Pay '+(day-LAST)+' day'+(day-LAST>1?'s':'')+' late':'Pay on day '+day)+' · '+fmt(day);$('rv').textContent=Z[z].v;$('rw').textContent=Z[z].w;
 res.className='res z'+z;road.classList.toggle('gold',GROWS&&z===2);}
function setDay(d){d=Math.max(1,Math.min(MAX,Math.round(d)));if(d!==day){const was=zone(day);day=d;paint();if(!won&&zone(day)!==was)track('pay_lesson_zone',{day,zone:GROWS?['early','spin','best','late_half'][zone(day)]:(zone(day)===3?'late':'on_time'),grows:GROWS});}}
function fromX(cx){const b=road.getBoundingClientRect();return unfrac(Math.max(0,Math.min(1,(cx-b.left-29)/(b.width-58))));}
let on=false;
const mv=e=>{if(!on||won)return;setDay(fromX(e.clientX));};
const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);on=false;};
function start(e){if(won)return;e.preventDefault();on=true;ph.classList.add('moved');tok.classList.remove('idle');setDay(fromX(e.clientX));window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);}
tok.addEventListener('pointerdown',start);road.addEventListener('pointerdown',start);
tok.addEventListener('keydown',e=>{if(won)return;if(e.key==='ArrowRight'||e.key==='ArrowUp'){ph.classList.add('moved');setDay(day+1);}if(e.key==='ArrowLeft'||e.key==='ArrowDown'){ph.classList.add('moved');setDay(day-1);}});
$('set').addEventListener('click',()=>{if(won)return;const z=zone(day);
 if(z<3){won=true;ph.classList.add('won');$('bub').classList.add('done');if(GROWS){$('t').textContent='Best: pay '+PAY_DAYS;$('s').textContent=z===2?"That's when your limit grows the most.":'Paying early is OK too. The gold days grow it the most.';}else{$('t').textContent='Pay by '+fmt(LAST);$('s').textContent='Paying on time keeps your Moodeng loans open.';}$('hip').src='/hippos/connect/approved.png';pop('win');if(navigator.vibrate)navigator.vibrate([18,40,18]);track('pay_lesson_done',{day,zone:GROWS?['early','spin','best'][z]:'on_time',grows:GROWS,version:LOW?'spin':'half'});}
 else{res.classList.remove('bad');void res.offsetWidth;res.classList.add('bad');$('rw').textContent='Try to pay on time. Slide back to day 30 or before.';pop('bad');if(navigator.vibrate)navigator.vibrate(60);track('pay_lesson_wrong_day',{day});}});
$('again').addEventListener('click',e=>{e.preventDefault();location.reload();});
if(!GROWS){ph.classList.add('flat');$('t').textContent='Drag Moodeng to the day you would pay';$('yay').textContent='';}
window.addEventListener('resize',layout);track('pay_lesson_started',{grows:GROWS});layout();
`,
   'logic'
);
// The gold "Best days!" pop shows while Moodeng sits on the gold days.
once('.won .yay{animation:yay .5s cubic-bezier(.3,1.5,.6,1) both}', '.won .yay,.gold .yay{animation:yay .5s cubic-bezier(.3,1.5,.6,1) both}', 'yay');
fs.writeFileSync(process.argv[3], s);
console.log('ok', s.length);

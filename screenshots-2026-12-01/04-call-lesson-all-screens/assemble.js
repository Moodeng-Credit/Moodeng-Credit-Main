// node assemble.js orig.html l0.html l1.html l2.html out.html
const fs = require('fs');
const [orig, l0, l1, l2, out] = process.argv.slice(2);
const s = fs.readFileSync(orig, 'utf8');
const L = s.split('\n');
const i = L.findIndex((l) => l.startsWith('const LESSONS='));
const arr = [l0, l1, l2].map((f) => fs.readFileSync(f, 'utf8'));
L[i] = 'const LESSONS=' + JSON.stringify(arr).replace(/<\/(script)/gi, '<\\/$1') + ';';
const back = JSON.parse(L[i].slice('const LESSONS='.length, -1));
if (back.some((h, k) => h !== arr[k])) throw new Error('roundtrip');
let o = L.join('\n');
const rep = (a, b) => {
   if (o.split(a).length !== 2) throw new Error('wrapper: ' + a.slice(0, 60));
   o = o.replace(a, () => b);
};
// the app's language (?l=tl); the "your call booking opens here" note only in the admin preview
rep(
   "let lang='en',low=false,at=-1,finished=false;",
   "let lang=new URLSearchParams(location.search).get('l')==='tl'?'tl':'en',low=false,at=-1,finished=false,preview=false;"
);
rep("$('note').hidden=false;fr.srcdoc=''", "$('note').hidden=!preview;fr.srcdoc=''");
rep("e.data.preview===true)$('pv').hidden=false;", "e.data.preview===true){preview=true;$('pv').hidden=false;}");
// the step trail fits a 320px phone
rep('.ln{flex:1;height:2px;background:var(--line);min-width:8px}', '.ln{flex:1;height:2px;background:var(--line);min-width:8px}\n@media (max-width:360px){.trail{gap:4px;padding:8px 10px}.st{font-size:11px;gap:4px}.st i{width:20px;height:20px;font-size:11px}.ln{min-width:4px}}');
// The app's "does their limit grow?" (?g=0 = no): "When to pay" then teaches on time vs late only.
rep(
   "fr.srcdoc=LESSONS[i].replace('__CFG__',JSON.stringify(i===1?{lowIncome:low}:{}))",
   "fr.srcdoc=LESSONS[i].replace('__CFG__',JSON.stringify(i===1?(new URLSearchParams(location.search).get('g')==='0'?{lowIncome:low,grows:false}:{lowIncome:low}):{}))"
);
// The language button inside the card, as far from its right edge as the heading is from the left.
rep('#sl{display:none}', '#sl{display:none}\n#sl{right:max(16px, env(safe-area-inset-right, 0px), calc((100vw - 370px) / 2 + 16px))}');
fs.writeFileSync(out, o);
const chk = JSON.parse(o.split('\n').find((l) => l.startsWith('const LESSONS=')).slice(14, -1));
console.log('ok', o.length, chk.map((x) => x.length), chk[2] === arr[2]);

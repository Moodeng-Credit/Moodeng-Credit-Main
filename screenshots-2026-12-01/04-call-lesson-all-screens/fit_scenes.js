// Phones narrower than the 370px stage (a 320px phone): scale each 310px-tall .scene down to fit instead of
// cropping it (its art, labels, drop rings and drag maths are all in 370px coordinates), and read pointer positions
// back in those coordinates. Usage: node fit_scenes.js in.html out.html <l0|l2>
const fs = require('fs');
const [inp, out, which] = process.argv.slice(2);
let s = fs.readFileSync(inp, 'utf8');
const once = (a, b, label) => {
   if (s.split(a).length !== 2) throw new Error(label);
   s = s.replace(a, () => b);
};
if (which === 'l0') {
   once(
      'const pos=e=>{const r=scene.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top];};',
      'const pos=e=>{const r=scene.getBoundingClientRect(),k=r.width/(scene.offsetWidth||r.width);return[(e.clientX-r.left)/k,(e.clientY-r.top)/k];};',
      'l0 pos'
   );
} else {
   once(
      'const pos=e=>{const b=sc.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top];};',
      'const pos=e=>{const b=sc.getBoundingClientRect(),k=b.width/(sc.offsetWidth||b.width);return[(e.clientX-b.left)/k,(e.clientY-b.top)/k];};',
      'l2 pos'
   );
}
const FIT =
   '\n/* ---- narrow phones: scale the 370px stage, never crop it ---- */\n' +
   "(function(){const W=370,HT=310;function fit(){const k=Math.min(1,(document.documentElement.clientWidth||innerWidth)/W);document.querySelectorAll('.scene').forEach(sc=>{if(k<1){sc.style.width=W+'px';sc.style.flexShrink='0';sc.style.transformOrigin='0 0';sc.style.transform='scale('+k+')';sc.style.marginBottom=(-HT*(1-k))+'px';}else{sc.style.width='';sc.style.flexShrink='';sc.style.transformOrigin='';sc.style.transform='';sc.style.marginBottom='';}});}fit();window.addEventListener('resize',fit);})();\n";
// at the end of the lesson's main script (before the host's small join script)
const marker = '\n</script><script>(function(){const go=';
const marker2 = '\n</script>\n<script>(function(){const go=';
if (s.split(marker).length === 2) s = s.replace(marker, () => FIT + marker.slice(1));
else if (s.split(marker2).length === 2) s = s.replace(marker2, () => FIT + marker2.slice(1));
else throw new Error('script end');
fs.writeFileSync(out, s);
console.log('ok', which, s.length);

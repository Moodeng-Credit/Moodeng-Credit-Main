// The Taglish / English button sits inside the 370px card, as far from its right edge as the heading is from the
// left (wider screens centre the card, so the viewport edge is not the card's edge). node lang_btn.js in out <px>
const fs = require('fs');
const [inp, out, px] = process.argv.slice(2);
let s = fs.readFileSync(inp, 'utf8');
const i = s.indexOf('</style>');
if (i < 0) throw new Error('no style');
const css = `\n#lang{right:max(${px}px, env(safe-area-inset-right, 0px), calc((100vw - 370px) / 2 + ${px}px))}\n`;
s = s.slice(0, i) + css + s.slice(i);
fs.writeFileSync(out, s);
console.log('ok', out.split('/').pop(), s.length);

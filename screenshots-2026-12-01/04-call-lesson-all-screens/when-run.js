// Silent Playwright: "When to pay" in both modes (grows true / false, ?g=0), today's dates, the Taglish button inside
// the card on every screen it shows, and the "While you wait" hub tile. node when-run.js (cwd = the worktree)
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium, webkit } = require(path.join(process.cwd(), 'node_modules/playwright'));
const H = path.join(__dirname, 'app-harness');
const PUB = path.join(process.cwd(), 'public');
const OUT = path.join(__dirname, 'when');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
   const u = decodeURIComponent(req.url.split('?')[0]);
   const inDist = path.join(H, 'dist', u === '/' ? 'index.html' : u);
   const f = fs.existsSync(inDist) && fs.statSync(inDist).isFile() ? inDist : path.join(PUB, u);
   fs.readFile(f, (e, d) => {
      if (e) return res.writeHead(404), res.end();
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      res.end(d);
   });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const BANNED = /\b(wallet|tiers?|score|bets?|gambl\w*|jackpot|cashback|win money|cash prize|groups?)\b/i;

async function run(bt, name, vp, dpr) {
   const port = srv.address().port;
   const browser = await bt.launch({ headless: true, args: bt === chromium ? ['--mute-audio'] : [] });
   const tag = `${name}-${vp.width}x${vp.height}`;
   const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dpr, hasTouch: true, isMobile: bt === chromium });
   await ctx.addInitScript(() => {
      const N = function () {
         return { createOscillator: () => ({ connect() {}, start() {}, stop() {}, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }), createGain: () => ({ connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }), resume() {}, state: 'running', currentTime: 0, destination: {} };
      };
      window.AudioContext = N;
      window.webkitAudioContext = N;
   });
   await ctx.route('**/*', (r) => (r.request().url().startsWith(`http://127.0.0.1:${port}/`) ? r.continue() : r.abort()));
   const shot = (page, label) => page.screenshot({ path: path.join(OUT, `${tag}-${label}.png`) });
   // the language button inside the card: right gap = the heading's left gap (16 / 20px), never past the card
   const btnInside = async (frame, cardSel, btnSel, gap, where) => {
      const r = await frame.evaluate(
         ([c, b]) => {
            const card = document.querySelector(c), btn = document.querySelector(b);
            if (!card || !btn) return null;
            const cr = card.getBoundingClientRect(), br = btn.getBoundingClientRect();
            return { cardRight: cr.right, btnRight: br.right, btnLeft: br.left, cardLeft: cr.left };
         },
         [cardSel, btnSel]
      );
      if (!r) return problems.push(`${tag} ${where}: no card / button`);
      const g = r.cardRight - r.btnRight;
      if (g < gap - 1 || g > gap + 1) problems.push(`${tag} ${where}: button gap ${g.toFixed(1)}px (want ${gap})`);
   };
   for (const grows of [true, false]) {
      const page = await ctx.newPage();
      page.on('pageerror', (e) => problems.push(`${tag}: pageerror ${e.message}`));
      const cdp = bt === chromium ? await ctx.newCDPSession(page) : null;
      await page.goto(`http://127.0.0.1:${port}/lessons/before-your-call.html?v=h${grows ? '' : '&g=0'}`);
      await page.waitForSelector('#go');
      await btnInside(page.mainFrame(), '.card', '#sl', 16, 'intro');
      if (grows) await shot(page, 'intro');
      await page.click('#go');
      const B = () => page.frames().find((f) => f !== page.mainFrame());
      await B().waitForSelector('.step.on .c1');
      await sleep(300);
      if (grows) {
         await btnInside(B(), '.step.on .ph', '#lang', 20, 'lesson 1');
         await shot(page, 'lesson1-card1');
      }
      await B().evaluate(() => parent.postMessage({ join: 'next', lang: 'en' }, '*'));
      await B().waitForSelector('#road');
      await sleep(500);
      const mode = grows ? 'grows' : 'flat';
      await btnInside(B(), '#ph', '#lang', 16, `when ${mode}`);
      const sw = await B().evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      if (!sw) problems.push(`${tag} ${mode}: sideways scroll`);
      const ta = await B().evaluate(() => getComputedStyle(document.getElementById('road')).touchAction);
      if (ta !== 'none') problems.push(`${tag} ${mode}: road touch-action ${ta}`);
      const legends = await B().evaluate(() => [...document.querySelectorAll('.legend')].filter((l) => getComputedStyle(l).display !== 'none').map((l) => l.className));
      if (legends.length !== 1 || !legends[0].includes(grows ? 'lg-grow' : 'lg-flat')) problems.push(`${tag} ${mode}: legends shown ${legends}`);
      await shot(page, `when-${mode}-start`);
      const days = grows ? [5, 12, 20, 31] : [12, 31];
      for (const d of days) {
         const b = await (await B().$('#road')).boundingBox();
         const t = await (await B().$('#tok')).boundingBox();
         const from = [t.x + t.width / 2, t.y + t.height / 2], to = [b.x + 29 + ((d - 1) / 31) * (b.width - 58), from[1]];
         if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
            for (let i = 1; i <= 12; i++) {
               await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + ((to[0] - from[0]) * i) / 12, y: from[1] }] });
               await sleep(16);
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
         } else {
            await page.mouse.move(from[0], from[1]);
            await page.mouse.down();
            await page.mouse.move(to[0], to[1], { steps: 12 });
            await page.mouse.up();
         }
         await sleep(300);
         const got = await B().evaluate(() => ({ rd: document.getElementById('rd').textContent, rv: document.getElementById('rv').textContent, rw: document.getElementById('rw').textContent, day: +document.getElementById('tok').getAttribute('aria-valuenow'), text: document.body.innerText }));
         if (got.day !== d) problems.push(`${tag} ${mode}: dragged to ${got.day}, wanted ${d}`);
         const x = new Date();
         x.setHours(0, 0, 0, 0);
         x.setDate(x.getDate() + d);
         const want = x.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
         if (!got.rd.endsWith(want)) problems.push(`${tag} ${mode}: date "${got.rd}" should end with ${want}`);
         if (BANNED.test(got.text)) problems.push(`${tag} ${mode}: banned word in "${got.text.match(BANNED)[0]}"`);
         if (!grows && /grow|raise|spin/i.test(got.rv + ' ' + got.rw)) problems.push(`${tag} flat: growth promised: ${got.rv} / ${got.rw}`);
         await shot(page, `when-${mode}-day${d}`);
      }
      {
         const b = await (await B().$('#road')).boundingBox();
         const t = await (await B().$('#tok')).boundingBox();
         await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
         await page.mouse.down();
         await page.mouse.move(b.x + 29 + (19 / 31) * (b.width - 58), t.y + t.height / 2, { steps: 8 });
         await page.mouse.up();
      }
      await (await B().$('#set')).click();
      await sleep(700);
      const done = await B().evaluate(() => [document.getElementById('t').textContent, document.getElementById('s').textContent]);
      if (!grows && /grow|raise/i.test(done.join(' '))) problems.push(`${tag} flat: done screen promises growth: ${done}`);
      if (/Dec 5–20/.test(done[0]) && new Date().getMonth() !== 10) problems.push(`${tag} ${mode}: old fixed dates on done: ${done[0]}`);
      await shot(page, `when-${mode}-done`);
      await page.close();
   }
   // the hub tile (switch on for them) next to the hub's tiles
   {
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/?page=hub&mode=due`);
      await page.waitForSelector('[data-tile="call-lesson"]', { timeout: 8000 }).catch(() => problems.push(`${tag}: hub tile missing`));
      await sleep(600);
      const fit = await page.evaluate(() => {
         const t = document.querySelector('[data-tile="call-lesson"]');
         const grid = t && t.parentElement;
         if (!t || !grid) return null;
         const tr = t.getBoundingClientRect(), gr = grid.getBoundingClientRect();
         return { inside: tr.left >= gr.left - 1 && tr.right <= gr.right + 1, sideways: document.documentElement.scrollWidth > innerWidth, tiles: [...grid.children].map((c) => c.getAttribute('data-tile')) };
      });
      if (!fit || !fit.inside || fit.sideways) problems.push(`${tag}: hub tile does not fit ${JSON.stringify(fit)}`);
      await page.evaluate(() => document.querySelector('[data-tile="call-lesson"]').scrollIntoView({ block: 'center' }));
      await sleep(300);
      await shot(page, 'hub-tile');
      console.log(tag, 'hub tiles:', fit && fit.tiles.join(' · '));
      await page.close();
   }
   await browser.close();
}

(async () => {
   await new Promise((r) => srv.listen(0, '127.0.0.1', r));
   await run(chromium, 'chromium', { width: 320, height: 568 }, 2);
   await run(chromium, 'chromium', { width: 390, height: 844 }, 3);
   await run(webkit, 'webkit', { width: 320, height: 568 }, 2);
   await run(webkit, 'webkit', { width: 390, height: 844 }, 3);
   srv.close();
   console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no problems');
})().catch((e) => {
   console.error('FAILED', e);
   console.log(problems.join('\n'));
   process.exit(1);
});

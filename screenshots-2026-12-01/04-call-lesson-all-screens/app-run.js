// Silent Playwright: the real /onboarding/connect (app-harness, mock Supabase) — the lesson step right before the
// booking, played to its end by touch (Chromium: CDP touch events; WebKit: pointer drags), then the booking.
// node app-run.js   (cwd = the worktree). Zero non-local requests: everything else is aborted and counted.
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium, webkit } = require(path.join(process.cwd(), 'node_modules/playwright'));
const H = path.join(__dirname, 'app-harness');
const PUB = path.join(process.cwd(), 'public');
const OUT = path.join(__dirname, 'app');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
   const u = decodeURIComponent(req.url.split('?')[0]);
   const inDist = path.join(H, 'dist', u === '/' ? 'index.html' : u);
   const f = fs.existsSync(inDist) && fs.statSync(inDist).isFile() ? inDist : path.join(PUB, u);
   fs.readFile(f, (e, d) => {
      if (e) {
         res.writeHead(404);
         res.end();
         return;
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      res.end(d);
   });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

async function run(bt, name, vp, dpr) {
   const port = srv.address().port;
   const browser = await bt.launch({ headless: true, args: bt === chromium ? ['--mute-audio'] : [] });
   const tag = `${name}-${vp.width}x${vp.height}`;
   const mk = async () => {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dpr, hasTouch: true, isMobile: bt === chromium });
      await ctx.addInitScript(() => {
         // silent: no sound from the lessons
         const N = function () {
            return { createOscillator: () => ({ connect() {}, start() {}, stop() {}, type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }), createGain: () => ({ connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }), resume() {}, state: 'running', currentTime: 0, destination: {} };
         };
         window.AudioContext = N;
         window.webkitAudioContext = N;
      });
      const foreign = [];
      await ctx.route('**/*', (r) => {
         const u = r.request().url();
         if (u.startsWith(`http://127.0.0.1:${port}/`) || u.startsWith('data:') || u.startsWith('about:')) return r.continue();
         foreign.push(u);
         return r.abort();
      });
      return { ctx, foreign };
   };
   let n = 0;
   const shot = (page, label) => page.screenshot({ path: path.join(OUT, `${tag}-${String(++n).padStart(2, '0')}-${label}.png`) });

   // 1) switch on, due: the step, played to the end by touch
   {
      const { ctx, foreign } = await mk();
      const page = await ctx.newPage();
      page.on('pageerror', (e) => problems.push(`${tag}: pageerror ${e.message}`));
      const cdp = bt === chromium ? await ctx.newCDPSession(page) : null;
      await page.goto(`http://127.0.0.1:${port}/?mode=due`);
      await page.waitForSelector('[data-testid="call-lesson"] iframe');
      await sleep(900);
      const noScroll = async (where) => {
         const m = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
         if (!m) problems.push(`${tag} ${where}: app page scrolls sideways`);
      };
      await noScroll('step');
      if (await page.getByText('Book your 15-min call').count()) problems.push(`${tag}: booking shown together with the lesson`);
      await shot(page, 'step-intro');
      const A = () => page.frames().find((f) => f.url().includes('/lessons/before-your-call.html'));
      const B = () => A().childFrames()[0];
      const center = async (sel) => {
         const el = await B().waitForSelector(sel, { state: 'attached' });
         await el.scrollIntoViewIfNeeded().catch(() => {});
         const b = await el.boundingBox();
         return [b.x + b.width / 2, b.y + b.height / 2];
      };
      const drag = async (from, to) => {
         if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
            for (let i = 1; i <= 14; i++) {
               await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + ((to[0] - from[0]) * i) / 14, y: from[1] + ((to[1] - from[1]) * i) / 14 }] });
               await sleep(16);
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
         } else {
            await page.mouse.move(from[0], from[1]);
            await page.mouse.down();
            await page.mouse.move(to[0], to[1], { steps: 14 });
            await page.mouse.up();
         }
      };
      const tap = async (sel) => {
         const c = await center(sel);
         if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c[0], y: c[1] }] });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
         } else await page.mouse.click(c[0], c[1]);
      };
      await (await A().waitForSelector('#go')).click();
      await B().waitForSelector('.step.on .c1');
      await sleep(500);
      await shot(page, 'lesson-card1');
      for (const i of [1, 2, 3]) {
         if (i === 2) {
            await B().waitForSelector('#ramp.on');
            await shot(page, 'lesson-question');
            await tap('.rq-t[data-c="gcash"]');
            await sleep(200);
            await shot(page, 'lesson-question-gcash');
            await B().waitForSelector('.step.on .c2', { timeout: 4000 });
            await sleep(300);
         }
         await drag(await center(`.c${i} .hit`), await center(`.c${i} .tgt`));
         await sleep(2700);
         if (!(await B().evaluate((k) => document.getElementById('go' + k).checked, i))) problems.push(`${tag}: card ${i} drag did not land`);
         await (await B().$('.step.on .next')).scrollIntoViewIfNeeded();
         await shot(page, `lesson-card${i}-done`);
         await (await B().$('.step.on .next')).click();
         await sleep(400);
      }
      await shot(page, 'lesson-summary');
      await (await B().$('.step.on button')).click();
      await B().waitForSelector('#road');
      await sleep(400);
      {
         const b = await (await B().$('#road')).boundingBox();
         const tok = await center('#tok');
         await drag(tok, [b.x + 29 + (19 / 31) * (b.width - 58), tok[1]]);
         await sleep(300);
         await shot(page, 'lesson-when-day20');
      }
      await (await B().$('#set')).click();
      await sleep(700);
      await (await B().$('#fin')).click();
      await B().waitForSelector('#bills');
      await sleep(400);
      await tap('#bills');
      await sleep(900);
      await tap('.coin[data-ok]');
      await sleep(900);
      await tap('#usdc');
      await sleep(900);
      await shot(page, 'lesson-payback');
      await (await B().$('#pay')).click();
      await sleep(1200);
      await (await B().waitForSelector('#fin', { state: 'visible' })).click();
      // the lesson's own finish hands back to the booking
      await page.waitForSelector('text=Book your 15-min call', { timeout: 6000 }).catch(() => problems.push(`${tag}: booking did not open after the lesson`));
      await sleep(800);
      await noScroll('booking');
      await shot(page, 'booking-after-lesson');
      const calls = await page.evaluate(() => window.__calls.map((c) => c[0] + (c[1] && c[1].p_result ? ':' + c[1].p_result : '')));
      for (const want of ['rpc:call_lesson_context', 'rpc:call_lesson_mark:shown', 'rpc:call_lesson_mark:done', 'fn:calcom-round-robin'])
         if (!calls.includes(want)) problems.push(`${tag}: missing ${want} (${calls.join(',')})`);
      if (foreign.length) problems.push(`${tag}: ${foreign.length} non-local requests blocked (${[...new Set(foreign.map((u) => new URL(u).host))].join(', ')})`);
      await ctx.close();
   }
   // 2) Skip for now: one tap to the calendar
   {
      const { ctx } = await mk();
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/?mode=due`);
      await page.waitForSelector('[data-testid="call-lesson-skip"]');
      await page.click('[data-testid="call-lesson-skip"]');
      await page.waitForSelector('text=Book your 15-min call', { timeout: 6000 }).catch(() => problems.push(`${tag}: skip did not open the booking`));
      await sleep(600);
      await shot(page, 'booking-after-skip');
      const calls = await page.evaluate(() => window.__calls.map((c) => c[0] + (c[1] && c[1].p_result ? ':' + c[1].p_result : '')));
      if (!calls.includes('rpc:call_lesson_mark:skipped')) problems.push(`${tag}: skip not saved`);
      await ctx.close();
   }
   // 3) switch off: the booking, as today
   {
      const { ctx } = await mk();
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/?mode=off`);
      await page.waitForSelector('text=Book your 15-min call', { timeout: 6000 }).catch(() => problems.push(`${tag}: off did not show the booking`));
      await sleep(600);
      if (await page.$('[data-testid="call-lesson"]')) problems.push(`${tag}: lesson shown with the switch off`);
      await shot(page, 'booking-switch-off');
      await ctx.close();
   }
   await browser.close();
}

(async () => {
   await new Promise((r) => srv.listen(0, '127.0.0.1', r));
   await run(chromium, 'chromium', { width: 390, height: 844 }, 3);
   await run(chromium, 'chromium', { width: 320, height: 568 }, 2);
   await run(webkit, 'webkit', { width: 390, height: 844 }, 3);
   await run(webkit, 'webkit', { width: 320, height: 568 }, 2);
   srv.close();
   console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no problems');
})().catch((e) => {
   console.error('FAILED', e);
   console.log(problems.join('\n'));
   process.exit(1);
});

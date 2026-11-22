// Silent run of public/lessons/before-your-call.html (served from public/ on 127.0.0.1:5179).
// node static-run.js   (run from the worktree so playwright resolves)
const path = require('path');
const { chromium, webkit } = require(path.join(process.cwd(), 'node_modules/playwright'));
const OUT = path.join(__dirname, 'static');
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:5179/lessons/before-your-call.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

async function run(browserType, name, vp, dpr, ramp, opts = {}) {
   const browser = await browserType.launch({ headless: true, args: browserType === chromium ? ['--mute-audio'] : [] });
   const context = await browser.newContext({ viewport: vp, deviceScaleFactor: dpr, hasTouch: true, isMobile: browserType === chromium, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
   const page = await context.newPage();
   page.on('pageerror', (e) => problems.push(`${name}: pageerror ${e.message}`));
   const cdp = browserType === chromium ? await context.newCDPSession(page) : null;
   const tag = `${name}-${vp.width}x${vp.height}-${ramp}`;
   let n = 0;
   const shot = async (label) => {
      n += 1;
      await page.screenshot({ path: path.join(OUT, `${tag}-${String(n).padStart(2, '0')}-${label}.png`) });
   };
   const fr = () => page.frames().find((f) => f !== page.mainFrame());
   const noSideways = async (where) => {
      const m = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      const f = await fr().evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (m[0] > m[1] || f[0] > f[1]) problems.push(`${tag} ${where}: sideways scroll main ${m} frame ${f}`);
      // clipped (hidden overflow) content: anything visible sticking out past the right edge
      const clipM = await page.evaluate(() => [...document.querySelectorAll('.trail .st, .card *')].filter((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName).slice(0, 3));
      const clipF = await fr().evaluate(() =>
         [...document.querySelectorAll('.step.on *, .qstep.on *, .ph *')]
            .filter((e) => e.offsetParent && !e.closest('.scene') && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > innerWidth + 1)
            .map((e) => (e.textContent || e.tagName).trim().slice(0, 30))
            .slice(0, 3)
      );
      if (clipM.length || clipF.length) problems.push(`${tag} ${where}: clipped ${JSON.stringify(clipM)} ${JSON.stringify(clipF)}`);
   };
   const center = async (sel) => {
      const h = await fr().waitForSelector(sel, { state: 'attached' });
      await h.scrollIntoViewIfNeeded().catch(() => {});
      const b = await h.boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
   };
   const drag = async (from, to) => {
      if (cdp) {
         await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
         for (let i = 1; i <= 14; i++) {
            const x = from[0] + ((to[0] - from[0]) * i) / 14, y = from[1] + ((to[1] - from[1]) * i) / 14;
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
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
   const toBottom = () => fr().evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
   const toTop = () => fr().evaluate(() => window.scrollTo(0, 0));

   await page.goto(BASE + (opts.lang ? `?l=${opts.lang}` : ''));
   await page.waitForLoadState('networkidle');
   await shot('intro');
   await page.click('#go');
   await fr().waitForSelector('.step.on .c1');
   await sleep(400);
   await noSideways('card1');
   // touch-action on every draggable
   const ta = await fr().evaluate(() => [...document.querySelectorAll('.scene')].map((s) => getComputedStyle(s).touchAction));
   if (ta.some((t) => t !== 'none')) problems.push(`${tag}: scene touch-action ${ta}`);
   await shot('card1-before');
   await drag(await center('.c1 .hit'), await center('.c1 .tgt'));
   await sleep(2300);
   if (!(await fr().evaluate(() => document.getElementById('go1').checked))) problems.push(`${tag}: card 1 drag did not land`);
   await shot('card1-after');
   await toBottom();
   await shot('card1-after-bottom');
   await (await fr().$('.step.on .next')).click();
   await sleep(300);
   if (!(await fr().evaluate(() => document.getElementById('ramp').classList.contains('on')))) problems.push(`${tag}: question not shown`);
   await noSideways('question');
   await shot('question');
   if (opts.backCheck) {
      await (await fr().$('#rq-back')).click();
      await sleep(200);
      const back = await fr().evaluate(() => document.querySelector('.step.on')?.dataset.i);
      if (back !== '1') problems.push(`${tag}: question Back went to ${back}`);
      await (await fr().$('.step.on .next')).click();
      await sleep(200);
   }
   if (ramp === 'notsure') {
      await (await fr().$('.rq-ns')).click();
   } else {
      await (await fr().$(`.rq-t[data-c="${ramp}"]`)).click();
      await sleep(150);
      await shot(`question-${ramp}-confirm`);
      if (opts.reduced) {
         await sleep(1800);
         const still = await fr().evaluate(() => document.getElementById('ramp').classList.contains('on'));
         if (!still) problems.push(`${tag}: reduced motion auto-advanced`);
         await (await fr().$('#rq-next')).click();
      }
   }
   await fr().waitForSelector('.step.on .c2', { timeout: 4000 });
   await sleep(300);
   await toTop();
   await noSideways('card2');
   await shot('card2-before');
   if (opts.backCheck) {
      await toBottom();
      await (await fr().$('.step.on .rq-chg')).click();
      await sleep(200);
      if (!(await fr().evaluate(() => document.getElementById('ramp').classList.contains('on')))) problems.push(`${tag}: card 2 Back did not show the question`);
      await (await fr().$(`.rq-t[data-c="${ramp}"]`)).click();
      await (await fr().$('#rq-ok')).click();
      await fr().waitForSelector('.step.on .c2');
      await toTop();
   }
   await drag(await center('.c2 .hit'), await center('.c2 .tgt'));
   await sleep(2800);
   if (!(await fr().evaluate(() => document.getElementById('go2').checked))) problems.push(`${tag}: card 2 drag did not land`);
   await shot('card2-after');
   await toBottom();
   await shot('card2-after-bottom');
   await (await fr().$('.step.on .next')).click();
   await fr().waitForSelector('.step.on .c3');
   await sleep(300);
   await noSideways('card3');
   await shot('card3-before');
   await drag(await center('.c3 .hit'), await center('.c3 .tgt'));
   await sleep(2500);
   if (!(await fr().evaluate(() => document.getElementById('go3').checked))) problems.push(`${tag}: card 3 drag did not land`);
   await shot('card3-after');
   await toBottom();
   await shot('card3-after-bottom');
   await (await fr().$('.step.on .next')).click();
   await sleep(500);
   await noSideways('summary');
   await shot('summary');
   await toBottom();
   await (await fr().$('.step.on button')).click();
   // lesson 2: when to pay
   await fr().waitForSelector('#road');
   await sleep(500);
   await noSideways('when');
   {
      const ta2 = await fr().evaluate(() => getComputedStyle(document.getElementById('road')).touchAction);
      if (ta2 !== 'none') problems.push(`${tag}: when-to-pay road touch-action ${ta2}`);
   }
   await shot('when-start');
   for (const d of opts.days || [5, 12, 20, 31]) {
      const b = await (await fr().$('#road')).boundingBox();
      const tok = await center('#tok');
      const x = b.x + 29 + ((d - 1) / 31) * (b.width - 58);
      await drag(tok, [x, tok[1]]);
      await sleep(350);
      const got = await fr().evaluate(() => [document.getElementById('rd').textContent, document.getElementById('rv').textContent]);
      await shot(`when-day${d}`);
      if (!got[0]) problems.push(`${tag}: when-to-pay result empty`);
   }
   {
      const b = await (await fr().$('#road')).boundingBox();
      const tok = await center('#tok');
      await drag(tok, [b.x + 29 + (19 / 31) * (b.width - 58), tok[1]]);
      await sleep(200);
   }
   await (await fr().$('#set')).click();
   await sleep(700);
   await shot('when-done');
   await (await fr().$('#fin')).click();
   // lesson 3: pay back practice (taps)
   await fr().waitForSelector('#bills');
   await sleep(400);
   await noSideways('payback');
   await shot('payback-start');
   const tap = async (sel) => {
      const c = await center(sel);
      if (cdp) {
         await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c[0], y: c[1] }] });
         await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else await page.mouse.click(c[0], c[1]);
      await sleep(900);
   };
   {
      const ta3 = await fr().evaluate(() => getComputedStyle(document.getElementById('sc')).touchAction);
      if (ta3 !== 'none') problems.push(`${tag}: pay-back scene touch-action ${ta3}`);
   }
   await drag(await center('#bills'), await center('#tgt'));
   await sleep(900);
   await shot('payback-coins');
   await tap('.coin[data-ok]');
   await drag(await center('#usdc'), await center('#tgt'));
   await sleep(900);
   if (!(await fr().evaluate(() => !!document.getElementById('pay') && getComputedStyle(document.getElementById('pay')).display !== 'none'))) problems.push(`${tag}: pay-back drags did not reach Pay`);
   await shot('payback-pay');
   await (await fr().$('#pay')).click();
   await sleep(1200);
   await shot('payback-done');
   await (await fr().waitForSelector('#fin', { state: 'visible' })).click();
   await sleep(600);
   const events = await page.evaluate(() => (window.__events || []).map((e) => e.event));
   if (!events.includes('lessons_done')) problems.push(`${tag}: no lessons_done (${events.join(',')})`);
   const ev = await page.evaluate(() => (window.__events || []).filter((e) => e.event === 'lesson_ramp_choice').map((e) => e.choice));
   if (!ev.length) problems.push(`${tag}: no lesson_ramp_choice event`);
   await shot('done');
   await browser.close();
   return { tag, events: events.length, ramp: ev };
}

(async () => {
   const results = [];
   const which = process.argv[2] || 'all';
   if (which === 'all' || which === 'c') {
      results.push(await run(chromium, 'chromium', { width: 390, height: 844 }, 3, 'pdax'));
      results.push(await run(chromium, 'chromium', { width: 320, height: 568 }, 2, 'pdax'));
      results.push(await run(chromium, 'chromium', { width: 390, height: 844 }, 3, 'gcash', { backCheck: true }));
      results.push(await run(chromium, 'chromium', { width: 320, height: 568 }, 2, 'gcash', { lang: 'tl', reduced: true }));
      results.push(await run(chromium, 'chromium', { width: 320, height: 568 }, 2, 'notsure', { days: [3] }));
   }
   if (which === 'all' || which === 'w') {
      results.push(await run(webkit, 'webkit', { width: 390, height: 844 }, 3, 'pdax'));
      results.push(await run(webkit, 'webkit', { width: 320, height: 568 }, 2, 'gcash'));
   }
   console.log(JSON.stringify(results));
   console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no problems');
})().catch((e) => {
   console.error('FAILED', e);
   console.log(problems.join('\n'));
   process.exit(1);
});

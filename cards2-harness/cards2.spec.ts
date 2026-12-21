import { expect, type Page, test } from '@playwright/test';

// Cards v2 at phone sizes: every card fits (no sideways scroll), the claim tap plays to its end state, the
// wheel turns with a finger (pointer events) and lands on the drawn amount, and reduced motion shows end states.

const shots = process.env.CARDS2_SHOTS;
const BOXES = ['A1', 'A2-b2', 'B4-b0', 'B4-b5', 'B1-own', 'B1-first', 'B2-lost', 'B3', 'C1', 'D1', 'D2', 'E1', 'E3', 'F1'];

const landed = async (page: Page, box: string) =>
   page.locator(`[data-h="${box}"] [data-testid="cards2-wheel"]`).evaluate((wheel) => {
      const n = Number(wheel.querySelector('svg')?.getAttribute('data-slices'));
      const angle = Number(wheel.getAttribute('data-angle'));
      const index = Math.round((((-angle % 360) + 360) % 360) / (360 / n)) % n;
      return wheel.querySelector(`[data-slice="${index}"]`)?.getAttribute('data-value');
   });

/** Drag a finger round the wheel's right edge, about a quarter turn. */
const flick = async (page: Page, box: string) => {
   const wheel = page.locator(`[data-h="${box}"] [data-testid="cards2-wheel"]`);
   await wheel.scrollIntoViewIfNeeded();
   const r = (await wheel.boundingBox())!;
   const cx = r.x + r.width / 2;
   const cy = r.y + r.height / 2;
   const rad = r.width * 0.4;
   await page.mouse.move(cx, cy - rad);
   await page.mouse.down();
   for (let i = 1; i <= 8; i += 1) {
      const a = (-90 + i * 12) * (Math.PI / 180);
      await page.mouse.move(cx + rad * Math.cos(a), cy + rad * Math.sin(a));
   }
   await page.mouse.up();
};

for (const lang of ['en', 'fil'] as const) {
   test.describe(`cards v2 (${lang})`, () => {
      test('every card fits the screen; nothing scrolls sideways', async ({ page }, info) => {
         await page.goto(`/?lang=${lang}`);
         await page.waitForSelector('[data-h="F1"]');
         await page.evaluate(() =>
            Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))))
         );
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflow).toBeLessThanOrEqual(0);
         const broken = await page.evaluate(() => [...document.images].filter((img) => !img.naturalWidth).map((img) => img.src));
         expect(broken).toEqual([]);
         for (const id of BOXES) {
            const box = page.locator(`[data-h="${id}"]`);
            const r = (await box.boundingBox())!;
            expect(r.width, id).toBeLessThanOrEqual(page.viewportSize()!.width);
            // Bubble text never spills out of its card.
            const spill = await box.evaluate((el) => {
               const card = el.querySelector('.ph, .sum, [data-testid="fee-discount-line"]') ?? el;
               const cr = card.getBoundingClientRect();
               return [...el.querySelectorAll('.say, .go, .line, .cap')].filter((n) => {
                  const nr = n.getBoundingClientRect();
                  return nr.width > 0 && (nr.left < cr.left - 1 || nr.right > cr.right + 1);
               }).length;
            });
            expect(spill, id).toBe(0);
         }
         if (shots) await page.screenshot({ path: `${shots}/${info.project.name}-${lang}-all.png`, fullPage: true });
      });

      test('the claim tap: the old number is pushed out by the new one, then Nice closes', async ({ page }, info) => {
         await page.goto(`/?lang=${lang}`);
         const a1 = page.locator('[data-h="A1"]');
         await a1.getByTestId('limit-claim-button').click();
         await expect(a1.getByTestId('limit-claim-done')).toHaveAttribute('data-state', 'after');
         await page.waitForTimeout(1300);
         const oldBox = await a1.locator('[data-sign] .old').boundingBox();
         const signBox = await a1.locator('[data-sign]').boundingBox();
         // The old number slid out of the sign's window; the new one sits in it.
         expect(oldBox!.x + oldBox!.width).toBeLessThanOrEqual(signBox!.x + 2);
         await expect(a1.locator('[data-sign] .new')).toHaveText('$25');
         if (shots) await a1.screenshot({ path: `${shots}/${info.project.name}-${lang}-A1-after.png` });
         await a1.getByTestId('cards2-nice').click();
         await expect(a1.getByTestId('claim-closed')).toBeVisible();
      });

      test('the wheel turns with a finger and lands on the drawn amount', async ({ page }, info) => {
         await page.goto(`/?lang=${lang}`);
         await flick(page, 'B1-own');
         const card = page.locator('[data-h="B1-own"] .ph');
         await expect(card).toHaveAttribute('data-state', 'after', { timeout: 5000 });
         expect(await landed(page, 'B1-own')).toBe('2');
         await expect(page.locator('[data-h="B1-own"] [data-testid="cards2-ticket"]')).toContainText('+$2');
         await page.waitForTimeout(1200);
         if (shots) await page.locator('[data-h="B1-own"]').screenshot({ path: `${shots}/${info.project.name}-${lang}-B1-after.png` });
         // The miss: lands on "again" and shows the bar.
         await flick(page, 'B2-lost');
         await expect(page.locator('[data-h="B2-lost"] .ph')).toHaveAttribute('data-state', 'after', { timeout: 5000 });
         expect(await landed(page, 'B2-lost')).toBe('again');
         await expect(page.locator('[data-h="B2-lost"] [data-testid="cards2-notch"]')).toBeVisible();
         // The centre button works too (big win, first spin ladder slices).
         await page.locator('[data-h="B1-first"] [data-testid="cards2-spin-hub"]').click();
         await expect(page.locator('[data-h="B1-first"] .ph')).toHaveAttribute('data-state', 'after', { timeout: 5000 });
         expect(await landed(page, 'B1-first')).toBe('5');
      });

      test('the earn explainer plays by itself; the one action is sharing', async ({ page }, info) => {
         await page.goto(`/?lang=${lang}`);
         const d1 = page.locator('[data-h="D1"]');
         await d1.scrollIntoViewIfNeeded();
         // Step 1 plays by itself: the plane flies to the friend, then the heart shows.
         await expect(d1.locator('.st.s1')).toHaveClass(/sent/);
         await page.waitForTimeout(1300);
         expect(await d1.locator('.st.s1 .heart').evaluate((el) => getComputedStyle(el).transform)).not.toBe('matrix(0, 0, 0, 0, 0, 0)');
         await d1.getByTestId('cards2-next').click();
         await expect(d1.locator('.st.s2')).toHaveClass(/paid/);
         await d1.getByTestId('cards2-next').click();
         await expect(d1.locator('.st.s3')).toHaveClass(/stamped/);
         await expect(d1.locator('.st.s3 .plus2')).toHaveText('+$2');
         // Tapping the picture replays the step.
         await d1.getByTestId('cards2-stage-3').click();
         await expect(d1.locator('.st.s3')).toHaveClass(/stamped/);
         await d1.getByTestId('cards2-next').click();
         await expect(d1.getByTestId('cards2-link')).toHaveText('https://moodeng.app/invite/SAMPLE00000');
         await expect(d1.getByTestId('cards2-share')).toBeEnabled();
         if (shots) await d1.screenshot({ path: `${shots}/${info.project.name}-${lang}-D1-link.png` });
      });

      test('Share my link opens the share sheet with the drawn D2 picture (share stubbed)', async ({ page }) => {
         await page.addInitScript(() => {
            const w = window as unknown as { __shared: unknown[] };
            w.__shared = [];
            Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
            Object.defineProperty(navigator, 'share', {
               configurable: true,
               value: async (data: { files?: File[]; text?: string }) => {
                  w.__shared.push({ type: data.files?.[0]?.type, size: data.files?.[0]?.size, text: data.text });
               }
            });
         });
         await page.goto(`/?lang=${lang}`);
         const d1 = page.locator('[data-h="D1"]');
         await d1.getByTestId('cards2-share-now').click();
         await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
         const shared = (await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared[0])) as {
            type: string;
            size: number;
            text: string;
         };
         expect(shared.type).toBe('image/png');
         expect(shared.size).toBeGreaterThan(50_000);
         expect(shared.text).toContain('https://moodeng.app/invite/SAMPLE00000');
      });

      test.describe('reduced motion', () => {
         test('end states at once: the top card, the medal, the fee line, the spin', async ({ page }, info) => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.goto(`/?lang=${lang}`);
            expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
            await expect(page.locator('[data-h="A2-b2"] .ph')).toHaveClass(/\bon\b/);
            await expect(page.locator('[data-h="C1"] .ph')).toHaveClass(/\bon\b/);
            await expect(page.locator('[data-h="F1"] [data-testid="fee-discount-line"]')).toHaveAttribute('data-state', 'after');
            const opacity = await page.locator('[data-h="A2-b2"] .say.swap .h2').evaluate((el) => getComputedStyle(el).opacity);
            expect(opacity).toBe('1');
            await page.locator('[data-h="B1-own"] [data-testid="cards2-spin-hub"]').click();
            await expect(page.locator('[data-h="B1-own"] .ph')).toHaveAttribute('data-state', 'after');
            expect(await landed(page, 'B1-own')).toBe('2');
            if (shots) await page.screenshot({ path: `${shots}/${info.project.name}-${lang}-reduced.png`, fullPage: true });
         });
      });
   });
}

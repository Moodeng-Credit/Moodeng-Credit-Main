// SIGN-UP PAYROLL PATH: a browser walk of the REAL IntakeFlow (src/app/screen/intake/IntakeFlow.tsx) on a stamped row,
// through the DEV-only harness /intake-payroll-walk (src/app/screen/intake/PayrollWalk.tsx). /screen itself needs a
// signed-in user, the videos and the questions before the cards, so the walk starts at the cards.
//
// EVERY request that leaves the app is answered here (page.route): the saves, the uploads and the AI reads are mocked,
// anything else gets a 404. Nothing reaches a real project, whatever VITE_SUPABASE_URL the dev server has.
// Run: pnpm test:e2e e2e/payrollPath.spec.ts (a dev server, e.g. PLAYWRIGHT_BASE_URL=http://127.0.0.1:3417). Made-up
// names and amounts only.
import { expect, type Page, test } from '@playwright/test';

type Route = { where: string; account: string | null; when: string; days: number[]; amount: number; from: string };
type Save = { card: string; value: unknown };

/** The key the server's check carries (src/lib/intake/cards.ts payrollRouteKey). */
const routeKey = (r: Route) => [r.where, r.account ?? '', r.when, r.days.join('+'), r.amount, (r.from ?? '').trim().toLowerCase()].join('|');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
/** The files key the server's view carries (src/lib/intake/cards.ts filesKey). */
const filesKey = (paths: readonly string[]) => {
   let h = 0x811c9dc5;
   for (const ch of paths.join('|')) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 0x01000193) >>> 0;
   }
   return `${paths.length}-${h.toString(16)}`;
};
/**
 * Review R5: the phone never gets the pay check, only the server's view of it (pay_view: what "Your pay" shows and
 * whether the chat is skipped, for this pay answer, this history and this payslip). Worked out here as the server does
 * for these made-up cases (found from the company: skipped; not seen; unnamed pay on another period: the one ask; the
 * AI not back yet or asked already: the neutral card).
 */
const viewOf = (check: Record<string, unknown>) => {
   const u = check.unnamed as { state?: string; asked?: boolean; pay_date?: string } | undefined;
   if (u) return u.state === 'other_period' && !u.asked ? { view: 'ask_period', day: u.pay_date ?? null, skip: false } : { view: 'neutral', skip: false };
   return check.status === 'matched' ? { view: 'found', skip: check.sender_ok === true } : { view: 'not_seen', skip: false };
};

/** Mocks the server. gcashReads: what each history read finds, in order ('found' / 'not_found'). */
type GcashRead = 'found' | 'not_found' | ((route: Route) => Record<string, unknown>);
const mockServer = async (page: Page, gcashReads: GcashRead[]) => {
   const saves: Save[] = [];
   const reads: string[] = [];
   let route: Route | null = null;
   let abroad = false;
   let proofPaths: string[] = [];
   // The app itself (playwright.config.ts baseURL); every other origin is mocked or refused.
   const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000').origin;
   await page.route('**/*', async (r) => {
      const req = r.request();
      const url = req.url();
      if (url.startsWith(origin)) return r.continue();
      const json = (status: number, body: unknown) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.includes('/rest/v1/rpc/pre_screening_intake_save')) {
         const b = req.postDataJSON() as { p_card: string; p_value: unknown };
         saves.push({ card: b.p_card, value: b.p_value });
         if (b.p_card === 'payroute' && b.p_value) route = b.p_value as Route;
         if (b.p_card === 'payer') abroad = b.p_value === 'abroad';
         return json(200, null);
      }
      if (url.includes('/storage/v1/object/pre-screenings/')) return json(200, { Key: 'pre-screenings/walk', Id: 'walk' });
      if (url.includes('/functions/v1/check-loan-input')) {
         const b = req.postDataJSON() as { kind: string; card: string; paths: string[] };
         if (b.kind !== 'prescreen_intake_read') return json(200, { ok: false });
         reads.push(b.card);
         const base = { path: b.paths[0], status: 'read', readable: true, currency: 'PHP', warnings: [] };
         // A client abroad (part 2): a contract in dollars, as the reader gives it today (no peso figure).
         if (b.card === 'proof' && abroad)
            return json(200, { ok: true, read: { ...base, doc_type: 'other', currency: 'USD', monthly_php: null, period_days: null } });
         if (b.card === 'gcash' && abroad)
            return json(200, { ok: true, read: { ...base, doc_type: 'gcash_history', monthly_php: 27_000, period_days: 32 } });
         if (b.card === 'proof') {
            proofPaths = b.paths;
            // The paper check stays on the server (review R5): never on the read the phone gets.
            return json(200, { ok: true, read: { ...base, doc_type: 'payslip', monthly_php: 18_000, net_monthly_php: 18_000, period_days: 30, employer: 'NORTHWIND CONTACT CO INC', slip: { net: 9000, gross: 11_000, deductions: 2000, start: '2026-12-01', end: '2026-12-15', pay_date: '2026-12-15' } } });
         }
         if (b.card === 'gcash') {
            const next = gcashReads.shift() ?? 'not_found';
            const found = next === 'found';
            const r0 = route as Route;
            const payroll_check = typeof next === 'function' ? next(r0) : {
               status: found ? 'matched' : 'not_found',
               rows: found ? [{ date: '2026-12-15', amount: r0.amount, sender: 'NORTHWIND CONTACT CO' }] : [],
               from_self: false,
               route: routeKey(r0),
               payday: '2026-12-15',
               day_ok: found,
               amount_ok: found,
               sender_ok: found
            };
            const pay_view = { route: routeKey(r0), files: filesKey(b.paths), proof: filesKey(proofPaths), ...viewOf(payroll_check) };
            return json(200, { ok: true, read: { ...base, doc_type: 'bank_statement', monthly_php: 18_000, period_days: 32, pay_key: filesKey(b.paths), pay_view } });
         }
         return json(200, { ok: true, read: { ...base, doc_type: 'bill', monthly_php: null, period_days: null } });
      }
      // Everything else (other RPCs, fonts, analytics): never sent anywhere.
      return json(404, { message: 'not mocked in the payroll walk' });
   });
   return { saves, reads, last: (card: string) => [...saves].reverse().find((s) => s.card === card)?.value };
};

/** The card's title is on screen; the 350 ms input lock after every card change has passed. */
const onCard = async (page: Page, title: string | RegExp) => {
   await expect(page.getByText(title).first()).toBeVisible();
   await page.waitForTimeout(400);
};
const tap = (page: Page, name: string) => page.getByRole('radio', { name, exact: true }).click();
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first().click();
const upload = (page: Page, name: string) => page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'image/jpeg', buffer: JPEG });

const toPayCard = async (page: Page, amount: string) => {
   await onCard(page, 'What kind of job?');
   await expect(page.getByText('Call center or BPO at Northwind Contact Co. Right?')).toBeVisible();
   await press(page, 'Yes');
   await onCard(page, 'When did you start this job?');
   await tap(page, 'More than a year');
   await onCard(page, 'Who pays you?');
   await tap(page, 'A company here');
   await onCard(page, 'How do you get paid?');
   await tap(page, 'Bank');
   await tap(page, 'BPI');
   await tap(page, 'Twice a month');
   const days = page.getByTestId('intake-pay-days');
   await days.getByRole('button', { name: '15', exact: true }).click();
   await days.getByRole('button', { name: 'Last day' }).click();
   await page.getByTestId('intake-pay-amount').locator('input').fill(amount);
   await press(page, 'Next');
   await press(page, 'Yes, that’s right');
};
const toHistory = async (page: Page) => {
   await onCard(page, 'Any other money coming in?');
   await tap(page, 'No');
   await onCard(page, 'Show your payslips');
   await upload(page, 'payslip.jpg');
   await expect(page.getByText('Got it ✓')).toBeVisible();
   await press(page, 'Next');
   await onCard(page, 'Show your BPI history, last 30 days');
   await upload(page, 'history.jpg');
   await expect(page.getByText('Got it ✓')).toBeVisible();
   await press(page, 'Next');
};
/** The cards after "Your pay": the bill, rent, bills, debts, lending apps, money to family, then the loan's three. */
const toEnd = async (page: Page) => {
   await onCard(page, 'Show one bill');
   await upload(page, 'bill.jpg');
   await expect(page.getByText('Got it ✓')).toBeVisible();
   await press(page, 'Next');
   await onCard(page, 'How much is your rent each month?');
   await page.locator('input:not([type=file]):visible').first().fill('4000');
   await press(page, 'Next');
   await onCard(page, 'About how much are your bills each month?');
   await page.locator('input:not([type=file]):visible').first().fill('2500');
   await press(page, 'Next');
   await onCard(page, 'Do you owe money to anyone right now?');
   await tap(page, 'No');
   await onCard(page, 'Have you borrowed from a lending app before?');
   await tap(page, 'No');
   await onCard(page, 'Do you send money to family each month?');
   await tap(page, 'No');
   await onCard(page, 'What is this loan for?');
   await tap(page, 'Food');
   await onCard(page, 'How will you pay it back?');
   await tap(page, 'From my next payday');
   await onCard(page, 'If we can’t lend this time, what will you do?');
   await tap(page, 'Wait for payday');
   await expect(page.getByTestId('walk-end')).toHaveText('Walk ended: {"notYet":false,"notYetReason":null}');
};

test.describe('sign-up payroll path: the whole walk in a browser', () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test('walk 1: pay not seen, another screenshot, pay found, then the bill and the rest to the end', async ({ page }) => {
      const server = await mockServer(page, ['not_found', 'found']);
      await page.goto('/intake-payroll-walk', { waitUntil: 'domcontentloaded' });
      await toPayCard(page, '9000');
      await expect.poll(() => server.last('payroute')).toMatchObject({ where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9000, from: 'Northwind Contact Co.' });
      await toHistory(page);
      await onCard(page, 'We can’t see your pay here.');
      await upload(page, 'history-2.jpg');
      await onCard(page, 'We found your pay');
      await press(page, 'Continue');
      await expect.poll(() => (server.last('paymatch') as { v?: string } | undefined)?.v).toBe('ok');
      // The second screenshot was read with the first (one history, both pages).
      const gcash = server.last('gcash') as { files: unknown[] };
      expect(gcash.files).toHaveLength(2);
      expect(server.reads).toEqual(['proof', 'gcash', 'gcash']);
      await toEnd(page);
      // Saved on the way: the derived payday and band, never typed.
      expect(server.last('payday')).toBe('d1530');
      expect(server.last('band')).toBe('b14');
   });

   test('walk 2: the pay answer changed after the history → back to the history card, a new read, "Your pay"', async ({ page }) => {
      const server = await mockServer(page, ['not_found', 'found']);
      await page.goto('/intake-payroll-walk', { waitUntil: 'domcontentloaded' });
      await toPayCard(page, '9000');
      await toHistory(page);
      await onCard(page, 'We can’t see your pay here.');
      // Back to "How do you get paid?" (history, payslip, other money) and a new amount.
      for (const title of ['Show your BPI history, last 30 days', 'Show your payslips', 'Any other money coming in?', 'How do you get paid?']) {
         await press(page, 'Back');
         await onCard(page, title);
      }
      await page.getByTestId('intake-pay-amount').locator('input').fill('10000');
      await press(page, 'Next');
      await press(page, 'Yes, that’s right');
      await expect.poll(() => (server.last('payroute') as { amount?: number } | undefined)?.amount).toBe(10_000);
      // The old history and its "Your pay" answer are gone (saved as nothing).
      await expect.poll(() => server.saves.some((s) => s.card === 'gcash' && s.value === null)).toBe(true);
      expect(server.saves.some((s) => s.card === 'paymatch' && s.value === null)).toBe(true);
      await onCard(page, 'Any other money coming in?');
      await tap(page, 'No');
      await onCard(page, 'Show your payslips');
      await press(page, 'Next');
      // Sent back to the history card, empty.
      await onCard(page, 'Show your BPI history, last 30 days');
      await expect(page.getByText('Add your screenshot')).toBeVisible();
      await upload(page, 'history-new.jpg');
      await expect(page.getByText('Got it ✓')).toBeVisible();
      await press(page, 'Next');
      await onCard(page, 'We found your pay');
      await press(page, 'Continue');
      expect(server.reads).toEqual(['proof', 'gcash', 'gcash']);
      await onCard(page, 'Show one bill');
   });
});

/** UNNAMED PAY: a line on the payday for the amount, no sender printed (the server's payslip and AI check, made up). */
const unnamedRead = (unnamed: Record<string, unknown>) => (r: Route) => ({
   status: 'matched',
   rows: [{ date: String(unnamed.date ?? '2026-12-15'), amount: r.amount, sender: null }],
   from_self: false,
   route: routeKey(r),
   payday: '2026-12-15',
   day_ok: true,
   amount_ok: true,
   sender_ok: null,
   unnamed: { date: '2026-12-15', amount: r.amount, net: 9000, pay_date: '2026-12-15', period: { start: '2026-12-01', end: '2026-12-15' }, cover: { from: '2026-12-16', to: '2026-12-19' }, ...unnamed }
});

test.describe('sign-up payroll path: unnamed pay, the borrower is never stuck', () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test('walk 3: the payslip’s payday is not on the history → one ask; after it, the neutral card (no ask again), then on', async ({ page }) => {
      // The history shows Dec 21–31 (a line on Dec 30), the payslip is for Dec 1–15, paid Dec 15: another pay period.
      const other = { state: 'other_period', date: '2026-12-30', cover: { from: '2026-12-21', to: '2026-12-31' } };
      const server = await mockServer(page, [unnamedRead(other), unnamedRead({ ...other, asked: true })]);
      await page.goto('/intake-payroll-walk', { waitUntil: 'domcontentloaded' });
      await toPayCard(page, '9000');
      await toHistory(page);
      await onCard(page, 'Add the history that shows Dec 15');
      await expect(page.getByRole('button', { name: 'Add another screenshot' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continue anyway' })).toBeVisible();
      await expect(page.getByText(/Not BPI\?/)).toHaveCount(0);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/unnamed-one-ask.png` });
      await upload(page, 'history-2.jpg');
      await onCard(page, 'Got it. Thank you.');
      await expect(page.getByText('We can’t see your pay here.')).toHaveCount(0);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/unnamed-neutral.png` });
      await press(page, 'Continue');
      await onCard(page, 'Show one bill');
      expect(server.reads).toEqual(['proof', 'gcash', 'gcash']);
   });

   test('walk 5 (part 2): a client abroad: how it reaches them, the contract card, the history, no "Your pay", the bill, to the end', async ({
      page
   }) => {
      const server = await mockServer(page, []);
      await page.goto('/intake-payroll-walk');
      await onCard(page, 'What kind of job?');
      await press(page, 'Yes');
      await onCard(page, 'When did you start this job?');
      await tap(page, 'More than a year');
      await onCard(page, 'Who pays you?');
      await tap(page, 'A client abroad');
      await onCard(page, 'How does your client pay you?');
      await expect(page.getByText('Your pay, not your loan.')).toBeVisible();
      await expect(page.getByText('Where do you take it out?')).toHaveCount(0);
      await tap(page, 'Wise');
      await page.getByTestId('intake-client').locator('input').fill('Brightline Studio LLC');
      await tap(page, 'GCash');
      await tap(page, 'Twice a month');
      const days = page.getByTestId('intake-pay-days');
      await days.getByRole('button', { name: '15', exact: true }).click();
      await days.getByRole('button', { name: 'Last day' }).click();
      await page.getByTestId('intake-pay-amount').locator('input').fill('13500');
      await press(page, 'Next');
      const sure = page.getByRole('button', { name: 'Yes, that’s right' });
      if (await sure.isVisible().catch(() => false)) await sure.click();
      await onCard(page, 'Any other money coming in?');
      await tap(page, 'No');
      await onCard(page, 'Show your contract, invoice or earnings screen');
      // No payslip pictures (staging's papers guide) on a contract card.
      await expect(page.getByTestId('guide-strip')).toHaveCount(0);
      await upload(page, 'contract.jpg');
      await expect(page.getByText('Got it ✓')).toBeVisible();
      await press(page, 'Next');
      await onCard(page, 'Show your GCash history, last 30 days');
      await upload(page, 'history.jpg');
      await expect(page.getByText('Got it ✓')).toBeVisible();
      await press(page, 'Next');
      await toEnd(page);
      expect(server.last('payer')).toBe('abroad');
      expect(server.last('abroad')).toEqual({
         via: 'wise',
         client: 'Brightline Studio LLC',
         where: 'gcash',
         account: null,
         when: 'twice',
         days: [15, 31],
         amount: 13_500
      });
      expect(server.saves.some((x) => x.card === 'payroute' || x.card === 'paymatch' || x.card === 'mismatch')).toBe(false);
   });

   test('walk 4: the AI was not back in time → the neutral card straight away, Continue, on to the bill', async ({ page }) => {
      await mockServer(page, [unnamedRead({ state: 'payslip_ok', cover: { from: '2026-11-20', to: '2026-12-19' }, ai: { verdict: 'wait', why: null } })]);
      await page.goto('/intake-payroll-walk', { waitUntil: 'domcontentloaded' });
      await toPayCard(page, '9000');
      await toHistory(page);
      await onCard(page, 'Got it. Thank you.');
      await expect(page.getByRole('button', { name: 'Add another screenshot' })).toHaveCount(0);
      await press(page, 'Continue');
      await onCard(page, 'Show one bill');
   });
});

// "Paid extension" (switch paid_extension): the card's states, the contract they sign, the rules it reads, and the admin
// "Paid week" / "Paid month" / "in the app" helpers. Off or not offered = the card exactly as before. Only that it happened reaches analytics. Made-up loan.
import { act, createElement } from 'react';

import { readFileSync } from 'fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CantPayCard from '@/components/reminderAnswers/CantPayCard';

import type * as ReminderAnswersModule from '@/lib/reminderAnswers';
import ExtensionInApp from '@/app/admin/ExtensionInApp';
import { inAppFrom, inAppLine } from '@/app/admin/extensionInAppModel';
import { paidCapWarning, paidExtensionNotice, paidUsd, parsePaidFee } from '@/app/admin/paidExtension';
import { dueMoveLine, dueMovesFrom } from '@/app/admin/user/loanDueMoves';
import {
   ANSWER_COPY,
   answerStateFrom,
   cantPayPreviewFrom,
   loadExtensionContract,
   type MoveResult,
   paidDayLabel,
   paidFee,
   paidFrom,
   PREVIEW_CONTRACT,
   PREVIEW_MOVE,
   PREVIEW_PAID,
   type ReminderAnswerState,
   signExtension
} from '@/lib/reminderAnswers';

const fake = vi.hoisted(() => ({
   state: { on: true, phone: '+639170000000', open: [] } as ReminderAnswerState,
   result: { status: 'extended' } as MoveResult | { status: 'name' },
   contract: null as unknown,
   contractsAsked: [] as unknown[][],
   extends: [] as unknown[][],
   moves: [] as unknown[][],
   asked: 0,
   tracked: [] as Array<[string, Record<string, unknown>]>,
   rpc: [] as unknown[][],
   rpcData: null as unknown,
   useReal: false
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (...args: unknown[]) => {
         fake.rpc.push(args);
         return Promise.resolve({ data: fake.rpcData, error: null });
      }
   })
}));
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => fake.tracked.push([e, p]) } }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/i18n/LocalizationProvider', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/reminderAnswers', async (real) => {
   const mod = await real<typeof ReminderAnswersModule>();
   return {
      ...mod,
      // The card gets fakes; the calls' own tests below use the real ones.
      loadExtensionContract: (...args: Parameters<typeof mod.loadExtensionContract>) =>
         fake.useReal ? mod.loadExtensionContract(...args) : (fake.contractsAsked.push(args), Promise.resolve(fake.contract)),
      signExtension: (...args: Parameters<typeof mod.signExtension>) =>
         fake.useReal ? mod.signExtension(...args) : (fake.extends.push(args), Promise.resolve(fake.result)),
      loadReminderAnswerState: () => {
         fake.asked += 1;
         return Promise.resolve(fake.state);
      },
      moveDueDate: (...args: unknown[]) => {
         fake.moves.push(args);
         return Promise.resolve({ status: 'moved', dueOn: '2026-12-26', movesLeft: 1, owed: 121 });
      }
   };
});
const useReal = (v: boolean) => (fake.useReal = v);

const WEEK = { days: 7, fee: 6, new_due_on: '2026-12-29', owed_after: 127 };
const MONTH = { days: 30, fee: 17, new_due_on: '2027-01-21', owed_after: 138 };
const OFFER = { due_on: '2026-12-22', week: WEEK, month: MONTH };

describe('rules', () => {
   it('fees: whole dollars, week 5% (min $1), month 15% (min $3), halves rounded up as Postgres does', () => {
      const table: Array<[number, number, number]> = [
         [10, 1, 3],
         [15, 1, 3],
         [20, 1, 3],
         [25, 1, 4],
         [30, 2, 5],
         [40, 2, 6],
         [50, 3, 8],
         [60, 3, 9],
         [100, 5, 15]
      ];
      for (const [amount, week, month] of table) {
         expect([amount, paidFee(amount, 5, 1), paidFee(amount, 15, 3)]).toEqual([amount, week, month]);
      }
      // 2.5 -> 3, 1.25 -> 1, 3.75 -> 4, 7.5 -> 8
      expect([paidFee(50, 5, 0), paidFee(25, 5, 0), paidFee(25, 15, 0), paidFee(50, 15, 0)]).toEqual([3, 1, 4, 8]);
   });
   it('reads the paid offers defensively: a bad kind is null, a loan with no usable kind is left out', () => {
      expect(paidFrom({ 'loan-1': OFFER })).toEqual({ 'loan-1': PREVIEW_PAID });
      expect(paidFrom({ a: { ...OFFER, month: null } })).toEqual({ a: { ...PREVIEW_PAID, month: null } });
      expect(
         paidFrom({
            a: { ...OFFER, week: { ...WEEK, new_due_on: '2026-12-22' }, month: { ...MONTH, days: 0 } },
            b: { ...OFFER, week: { ...WEEK, fee: -1 }, month: null },
            c: { ...OFFER, due_on: 'soon' },
            d: null,
            e: { due_on: '2026-12-22', week: { days: 7, fee: '1.00', new_due_on: '2026-12-29', owed_after: '23.00' }, month: null }
         })
      ).toEqual({ e: { dueOn: '2026-12-22', week: { days: 7, fee: 1, newDueOn: '2026-12-29', owedAfter: 23 }, month: null } });
      expect(paidFrom(null)).toBeUndefined();
      expect(paidFrom([])).toBeUndefined();
   });
   it('switch off: the server sends no paid key, and the state has none', () => {
      expect(answerStateFrom({ on: true, phone: null, open: [] }).paid).toBeUndefined();
      expect(answerStateFrom({ on: true, phone: null, open: [], paid: { 'loan-1': OFFER } }).paid).toEqual({ 'loan-1': PREVIEW_PAID });
      expect(answerStateFrom({ on: false, paid: { 'loan-1': OFFER } }).paid).toBeUndefined();
   });
   it('day label without a weekday', () => {
      expect(paidDayLabel('2026-12-30', 'en')).toBe('30 Dec');
   });
   it('words', () => {
      const t = ANSWER_COPY.en;
      expect(t.needLonger).toBe('Need longer?');
      expect(t.paidWeek('$1')).toBe('1 week · $1');
      expect(t.paidMonth('$3')).toBe('1 month · $3');
      expect(t.readSign).toBe('Read and sign');
      expect(t.paidLine('$1', '$23', '30 Dec')).toBe('Extension fee $1. You pay $23 by 30 Dec.');
      expect(t.extended).toBe('Extended');
      expect(t.includesFee('$1')).toBe('Includes a $1 extension fee.');
      expect(t.extendDue).toBe('Extend my due date');
      for (const c of Object.values(ANSWER_COPY)) {
         const words = [
            c.needLonger,
            c.paidWeek('$1'),
            c.paidMonth('$3'),
            c.readSign,
            c.paidLine('$1', '$23', 'x'),
            c.extended,
            c.includesFee('$1'),
            c.extendDue,
            c.moreTime
         ];
         expect(words.join(' ').toLowerCase()).not.toMatch(/limit|tier|reward|spin|streak|on time|30 days/);
      }
   });
   it('the contract: asked for one kind; its words and numbers, or why there is none', async () => {
      useReal(true);
      fake.rpc = [];
      fake.rpcData = {
         status: 'ok',
         due_on: '2026-12-22',
         new_due_on: '2026-12-29',
         fee: '6',
         owed: '127.00',
         en: 'My loan',
         fil: 'Ang loan ko'
      };
      expect(await loadExtensionContract('loan-1', 'week')).toEqual({
         contract: { text: { en: 'My loan', fil: 'Ang loan ko' }, dueOn: '2026-12-22', fee: 6, owed: 127 }
      });
      expect(fake.rpc[0]).toEqual(['my_extension_contract', { p_loan: 'loan-1', p_kind: 'week' }]);
      fake.rpcData = { status: 'late' };
      expect(await loadExtensionContract('loan-1', 'week')).toEqual({ status: 'late' });
      // No words, no signing.
      fake.rpcData = { status: 'ok', due_on: '2026-12-22', fee: 6, owed: 127, en: '', fil: 'x' };
      expect(await loadExtensionContract('loan-1', 'week')).toEqual({ status: 'error' });
      useReal(false);
   });
   it('signing: sends what the contract said, the reason, the name and the language; reads the answer', async () => {
      useReal(true);
      fake.rpc = [];
      fake.rpcData = { status: 'extended', due_on: '2026-12-29', days: 7, fee: '6', owed: '127' };
      const sign = () => signExtension('loan-1', 'week', PREVIEW_CONTRACT, 'emergency', 'Pia Dela Cruz', 'fil');
      expect(await sign()).toEqual({ status: 'extended', dueOn: '2026-12-29', fee: 6, owed: 127 });
      expect(fake.rpc[0]).toEqual([
         'sign_my_extension',
         {
            p_loan: 'loan-1',
            p_kind: 'week',
            p_seen_due: '2026-12-22',
            p_seen_fee: 6,
            p_seen_owed: 127,
            p_reason: 'emergency',
            p_name: 'Pia Dela Cruz',
            p_lang: 'fil'
         }
      ]);
      for (const [data, answer] of [
         [
            { status: 'changed', due_on: '2026-12-22', week: WEEK, month: null },
            { status: 'changed', dueOn: '2026-12-22' }
         ],
         [{ status: 'name' }, { status: 'name' }],
         [{ status: 'used_up' }, { status: 'used_up' }],
         [{ status: 'nope' }, { status: 'error' }]
      ] as const) {
         fake.rpcData = data;
         expect(await sign()).toEqual(answer);
      }
      useReal(false);
   });
   it('the preview contract has the words the server writes', () => {
      const sql = readFileSync('supabase/migrations/20261231100000_extension_contract.sql', 'utf8');
      const filled = (old: string, next: string) =>
         sql
            .replaceAll('{owed}', '$121')
            .replaceAll('{fee}', '$6')
            .replaceAll('{after}', '$127')
            .replaceAll('{days}', '7')
            .replaceAll('{old}', old)
            .replaceAll('{new}', next);
      expect(filled('December 22, 2026', 'December 29, 2026')).toContain(`'${PREVIEW_CONTRACT.text.en}'`);
      expect(filled('Disyembre 22, 2026', 'Disyembre 29, 2026')).toContain(`'${PREVIEW_CONTRACT.text.fil}'`);
      for (const words of Object.values(PREVIEW_CONTRACT.text)) expect(words.toLowerCase()).not.toMatch(/limit|approved|guarantee|mahjid/);
   });
   it('a late loan the team opened: the server says so, the offer keeps it', () => {
      const offer = { due_on: '2026-12-22', week: WEEK, month: null };
      expect(paidFrom({ l: { ...offer, opened: true } })?.l.opened).toBe(true);
      expect(paidFrom({ l: offer })?.l).not.toHaveProperty('opened');
   });
   it('preview: the sheet with the paid choices, the paid-only card and sheet, the Extended screen', () => {
      const withChoices = cantPayPreviewFrom('?cantpay=move&paid=1', 'l');
      expect(withChoices.sheet).toBe('move');
      expect(withChoices.state.moves?.l).toEqual(PREVIEW_MOVE);
      expect(withChoices.state.paid?.l).toEqual(PREVIEW_PAID);
      const card = cantPayPreviewFrom('?cantpay=paid', 'l');
      expect(card.sheet).toBe(null);
      expect(card.state.moves).toBeUndefined();
      expect(card.state.paid?.l).toEqual(PREVIEW_PAID);
      const sheet = cantPayPreviewFrom('?cantpay=extend', 'l');
      expect(sheet.sheet).toBe('move');
      expect(sheet.pickPaid).toBe('week');
      const done = cantPayPreviewFrom('?cantpay=extended', 'l');
      expect(done.sheet).toBe('moved');
      expect(done.moved).toEqual({ status: 'extended', dueOn: '2026-12-29', owed: 127, fee: 6 });
      expect(cantPayPreviewFrom('?cantpay=sign', 'l').contract).toEqual(PREVIEW_CONTRACT);
      expect(cantPayPreviewFrom('?cantpay=paid&opened=1', 'l').state.paid?.l).toMatchObject({ month: null, opened: true });
      expect(cantPayPreviewFrom('?cantpay=card', 'l').state.paid).toBeUndefined();
   });
});

let box: HTMLDivElement;
let root: Root;
let movedCalls = 0;
const render = async () => {
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root.render(createElement(CantPayCard, { loanId: 'loan-1', daysToDue: 1, onMoved: () => (movedCalls += 1) })));
};
const q = (testId: string) => document.querySelector(`[data-testid="${testId}"]`);
const click = async (el: Element | null | undefined) => {
   expect(el).toBeTruthy();
   await act(async () => (el as HTMLElement).click());
};
const byText = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);
const links = () => [...(q('cant-pay-card')?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
const checked = (testId: string) => q(testId)?.getAttribute('aria-checked');
const base = { on: true, phone: '+639170000000', open: [] };
const both: ReminderAnswerState = { ...base, moves: { 'loan-1': PREVIEW_MOVE }, paid: { 'loan-1': PREVIEW_PAID } };
const paidOnly: ReminderAnswerState = { ...base, paid: { 'loan-1': PREVIEW_PAID } };
const weekOnly: ReminderAnswerState = { ...base, paid: { 'loan-1': { ...PREVIEW_PAID, month: null } } };
/** Picks the week and a reason, and opens the contract. */
const readWeek = async () => {
   await click(q('paid-week'));
   await click(byText('Emergency'));
   await click(q('move-send'));
};
const typeName = async (name: string) => {
   const input = q('agreement-name') as HTMLInputElement;
   expect(input).toBeTruthy();
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, name);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const signWeek = async () => {
   await readWeek();
   await typeName('Pia Dela Cruz');
   await click(q('agreement-sign'));
};

describe('the card', () => {
   beforeEach(() => {
      fake.state = both;
      fake.result = { status: 'extended', dueOn: '2026-12-29', owed: 127, fee: 6 };
      fake.contract = { contract: PREVIEW_CONTRACT };
      fake.contractsAsked = [];
      fake.extends = [];
      fake.moves = [];
      fake.asked = 0;
      fake.tracked = [];
      movedCalls = 0;
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });

   it('not offered: the card exactly as before (no "Extend my due date")', async () => {
      fake.state = base;
      await render();
      expect(links()).toEqual(['I need more days', 'Call me']);
      expect(q('cant-pay-extend')).toBe(null);
   });
   it('with a free move: the card as with the move; the sheet has "Need longer?" and both choices under the days', async () => {
      await render();
      expect(links()).toEqual(['Move my due date', 'Call me']);
      await click(q('cant-pay-move'));
      expect(q('move-days')).toBeTruthy();
      expect(q('cant-pay-sheet')?.textContent).toContain('Need longer?');
      expect(q('paid-week')?.textContent).toBe('1 week · $6');
      expect(q('paid-month')?.textContent).toBe('1 month · $17');
      expect([checked('paid-week'), checked('paid-month')]).toEqual(['false', 'false']);
      // The payday is picked, as before; the free line shows
      expect(q('move-send')?.textContent).toBe('Move to Sat 26 Dec');
      expect(q('move-no-fee')?.textContent).toBe('No extra fee.');
      expect(q('paid-line')).toBe(null);
   });
   it('picking a paid choice deselects the day (and back); the button and the fee line change; "No extra fee." hides', async () => {
      await render();
      await click(q('cant-pay-move'));
      await click(q('paid-week'));
      expect(checked('paid-week')).toBe('true');
      expect(checked('move-day-2026-12-26')).toBe('false');
      expect(q('move-send')?.textContent).toBe('Read and sign');
      expect(q('paid-line')?.textContent).toBe('Extension fee $6. You pay $127 by 29 Dec.');
      expect(q('move-no-fee')).toBe(null);
      await click(q('paid-month'));
      expect([checked('paid-week'), checked('paid-month')]).toEqual(['false', 'true']);
      expect(q('move-send')?.textContent).toBe('Read and sign');
      expect(q('paid-line')?.textContent).toBe('Extension fee $17. You pay $138 by 21 Jan.');
      expect(q('move-no-fee')).toBe(null);
      // A reason is still required
      expect((q('move-send') as HTMLButtonElement).disabled).toBe(true);
      await click(q('move-day-2026-12-24'));
      expect(checked('paid-month')).toBe('false');
      expect(q('move-send')?.textContent).toBe('Move to Thu 24 Dec');
      expect(q('paid-line')).toBe(null);
      expect(q('move-no-fee')?.textContent).toBe('No extra fee.');
   });
   it('"Read and sign" only opens the contract: nothing is extended until they sign, and Back changes nothing', async () => {
      await render();
      await click(q('cant-pay-move'));
      await readWeek();
      expect(fake.contractsAsked).toEqual([['loan-1', 'week']]);
      expect(q('extension-contract')?.textContent).toContain('I now pay $127 in total');
      expect(q('extension-contract')?.className).toContain('ph-no-capture');
      expect((q('agreement-sign') as HTMLButtonElement).disabled).toBe(true);
      await typeName('Pia');
      expect((q('agreement-sign') as HTMLButtonElement).disabled).toBe(true);
      await click(q('agreement-back'));
      expect(q('extension-contract')).toBe(null);
      expect(q('move-send')?.textContent).toBe('Read and sign');
      expect(fake.extends).toEqual([]);
      expect(movedCalls).toBe(0);
   });
   it('not the name on their ID: it says so, the contract stays open', async () => {
      fake.result = { status: 'name' };
      await render();
      await click(q('cant-pay-move'));
      await signWeek();
      expect(q('agreement-problem')?.textContent).toBe('Type your first and last name, same as on your ID.');
      expect(q('cant-pay-moved')).toBe(null);
   });
   it('no contract to read (no internet): "Couldn’t send. Try again.", nothing opens', async () => {
      fake.contract = { status: 'error' };
      await render();
      await click(q('cant-pay-move'));
      await readWeek();
      expect(q('extension-contract')).toBe(null);
      expect(q('cant-pay-sheet')?.textContent).toContain('Couldn’t send. Try again.');
   });
   it('signed: one call with what the contract said and the name; "Extended", pay-by, "Includes a $6 extension fee."', async () => {
      await render();
      await click(q('cant-pay-move'));
      await signWeek();
      expect(fake.extends).toEqual([['loan-1', 'week', PREVIEW_CONTRACT, 'emergency', 'Pia Dela Cruz', 'en']]);
      expect(fake.moves).toEqual([]);
      expect(q('extension-contract')).toBe(null);
      expect(q('moved-title')?.textContent).toBe('Extended');
      expect(q('moved-date')?.textContent).toBe('Pay $127 byTue 29 Dec');
      expect(q('paid-fee-note')?.textContent).toBe('Includes a $6 extension fee.');
      expect(q('moves-left')).toBe(null);
      expect(fake.tracked).toEqual([
         ['extension_contract', { step: 'opened' }],
         ['reminder_answer', { answer: 'paid_extension' }],
         ['extension_contract', { step: 'signed' }]
      ]);
      expect(JSON.stringify(fake.tracked)).not.toMatch(/week|month|127|2026|emergency|Pia/);
      await click(byText('OK'));
      expect(movedCalls).toBe(1);
   });
   it('the month: sent as month with its fee', async () => {
      fake.result = { status: 'extended', dueOn: '2027-01-21', owed: 138, fee: 17 };
      await render();
      await click(q('cant-pay-move'));
      await click(q('paid-month'));
      await click(byText('Emergency'));
      await click(q('move-send'));
      expect(fake.contractsAsked).toEqual([['loan-1', 'month']]);
      await typeName('Pia Dela Cruz');
      await click(q('agreement-sign'));
      expect(fake.extends[0].slice(0, 2)).toEqual(['loan-1', 'month']);
      expect(q('paid-fee-note')?.textContent).toBe('Includes a $17 extension fee.');
   });
   it('a double tap (already): the same Extended screen with the fee', async () => {
      fake.result = { status: 'already', dueOn: '2026-12-29', owed: 127, fee: 6 };
      await render();
      await click(q('cant-pay-move'));
      await signWeek();
      expect(q('moved-title')?.textContent).toBe('Extended');
      expect(q('paid-fee-note')).toBeTruthy();
   });
   it('no free move on offer: the first link is "Extend my due date"; its sheet has the paid choices only, none picked', async () => {
      fake.state = paidOnly;
      await render();
      expect(links()).toEqual(['Extend my due date', 'I need more days', 'Call me']);
      expect(q('cant-pay-move')).toBe(null);
      await click(q('cant-pay-extend'));
      expect(q('move-days')).toBe(null);
      expect(q('move-no-fee')).toBe(null);
      expect([checked('paid-week'), checked('paid-month')]).toEqual(['false', 'false']);
      expect(q('paid-line')).toBe(null);
      expect((q('move-send') as HTMLButtonElement).disabled).toBe(true);
      await click(q('paid-week'));
      expect(q('move-send')?.textContent).toBe('Read and sign');
      expect(q('paid-line')?.textContent).toBe('Extension fee $6. You pay $127 by 29 Dec.');
   });
   it('only one kind offered (weeks bought, or the 30 days): only that choice shows', async () => {
      fake.state = weekOnly;
      await render();
      await click(q('cant-pay-extend'));
      expect(checked('paid-week')).toBe('true');
      expect(q('paid-month')).toBe(null);
   });
   it('late, opened by the team: "Extend my due date" is the button, "I need more days" is gone, the one choice is picked', async () => {
      fake.state = { ...base, paid: { 'loan-1': { ...PREVIEW_PAID, month: null, opened: true } } };
      await render();
      expect(links()).toEqual(['Extend my due date', 'Call me']);
      expect(q('cant-pay-card')?.querySelector('h3')?.textContent).toBe('Need more time?');
      await click(q('cant-pay-extend'));
      expect(q('cant-pay-sheet')?.querySelector('h3')?.textContent).toBe('Extend my due date');
      expect(checked('paid-week')).toBe('true');
      expect(q('paid-line')?.textContent).toBe('Extension fee $6. You pay $127 by 29 Dec.');
   });
   it('neither kind offered: no paid choices, no "Extend my due date"', async () => {
      fake.state = { ...base, paid: {} };
      await render();
      expect(links()).toEqual(['I need more days', 'Call me']);
   });
   it('refused (late by now, used up, or only the fee changed): "This date can’t be moved now.", nothing extended', async () => {
      for (const result of [{ status: 'late' }, { status: 'used_up' }, { status: 'changed', dueOn: '2026-12-22' }] as MoveResult[]) {
         fake.result = result;
         fake.state = paidOnly;
         await render();
         await click(q('cant-pay-extend'));
         await signWeek();
         expect(q('cant-pay-move')?.textContent).toContain('This date can’t be moved now.');
         expect(q('cant-pay-moved')).toBe(null);
         expect(q('extension-contract')).toBe(null);
         expect(JSON.stringify(fake.tracked)).not.toMatch(/paid_extension|signed/);
         fake.tracked = [];
         act(() => root.unmount());
         box.remove();
      }
      await render(); // for afterEach
   });
   it('the team changed the date meanwhile: "Your due date changed", not counted', async () => {
      fake.result = { status: 'changed', dueOn: '2027-01-05' };
      fake.state = paidOnly;
      await render();
      await click(q('cant-pay-extend'));
      await signWeek();
      expect(q('moved-title')?.textContent).toBe('Your due date changed');
      expect(JSON.stringify(fake.tracked)).not.toMatch(/paid_extension|signed/);
   });
});

describe('admin', () => {
   it('Paid week / Paid month helpers: money, the fee field, the borrower notice, the 30-day warning', () => {
      expect(paidUsd(3)).toBe('$3');
      expect(paidUsd(2.5)).toBe('$2.50');
      expect(parsePaidFee('3', 20)).toBe(3);
      expect(parsePaidFee(' 2.50 ', 20)).toBe(2.5);
      expect(parsePaidFee('0', 20)).toBe(0);
      for (const bad of ['', 'x', '-1', '2.505', '21']) expect(parsePaidFee(bad, 20)).toBe(null);
      expect(paidExtensionNotice(null, 1, 23)).toBe('Extension fee $1 added. You now pay $23.');
      expect(paidExtensionNotice('Asked on a call', 3, 25, 10)).toBe('Asked on a call · Extension fee $3 added. You now pay $15.');
      expect(paidCapWarning({ max_total: 30 }, { past_days: 30 })).toBe(null);
      expect(paidCapWarning({ max_total: 30 }, { past_days: 35 })).toBe(
         'Warning: the new date is 35 days past the first due day (borrowers can go 30 at most; the credit line writes off 30 days after the first due day).'
      );
   });
   it('in their app: open to all before the due day, one loan at a time once late', () => {
      const week = { days: 7, fee: 1, new_due_on: '2027-01-06', owed_after: 23 };
      const late = inAppFrom({ late: true, opened: null, opened_at: null, offer: null });
      expect(late && inAppLine(late, 'week')).toContain('sign it. We don’t message them.');
      const open = inAppFrom({
         late: true,
         opened: 'week',
         opened_at: '2026-12-31T02:00:00Z',
         offer: { due_on: '2026-12-30', week, month: null }
      });
      expect(open && inAppLine(open, 'week')).toBe(
         'Open in their app since 31 Dec, 09:00: 1 week, fee $1, pay $23 by 6 Jan. Not signed yet.'
      );
      const over = inAppFrom({ late: true, opened: 'week', opened_at: '2026-12-31T02:00:00Z', offer: null });
      expect(over && inAppLine(over, 'week')).toContain('they no longer see it');
      const early = inAppFrom({ late: false, opened: null, opened_at: null, offer: { due_on: '2026-12-30', week, month: null } });
      expect(early && inAppLine(early, 'week')).toBe('They can already extend it for 1 week in the app, with the contract.');
      expect(early && inAppLine(early, 'month')).toBe(null);
      expect(inAppFrom('no')).toBe(null);
   });
   it('in their app: the team opens it with one press, and can take it back', async () => {
      fake.rpc = [];
      fake.rpcData = { late: true, opened: null, opened_at: null, offer: null };
      const at = document.body.appendChild(document.createElement('div'));
      const page = createRoot(at);
      await act(async () => page.render(createElement(ExtensionInApp, { loanId: 'loan-1', borrowerId: 'pia', kind: 'week' })));
      expect(fake.rpc[0]).toEqual(['admin_extension_in_app', { p_loan: 'loan-1' }]);
      fake.rpcData = {
         late: true,
         opened: 'week',
         opened_at: '2026-12-31T02:00:00Z',
         offer: { due_on: '2026-12-22', week: WEEK, month: null }
      };
      await click(byText('Let them extend it 1 week in the app'));
      expect(fake.rpc[1]).toEqual(['admin_open_extension', { p_loan: 'loan-1', p_kind: 'week' }]);
      expect(q('extension-in-app')?.textContent).toContain('Open in their app since 31 Dec, 09:00');
      expect(byText('Let them extend it 1 week in the app')).toBeUndefined();
      fake.rpcData = { late: true, opened: null, opened_at: null, offer: null };
      await click(byText('Take it back'));
      expect(fake.rpc.some((c) => c[0] === 'admin_close_extension')).toBe(true);
      expect(byText('Let them extend it 1 week in the app')).toBeTruthy();
      act(() => page.unmount());
      at.remove();
   });
   it('person page: a paid week / month shows with its fee and who gave it', () => {
      const rows = dueMovesFrom([
         { loan_id: 'l', days: 7, reason: 'emergency', paid: true, kind: 'week', fee: 1, by_team: false, to: '2026-12-30' },
         { loan_id: 'l', days: 30, reason: null, paid: true, kind: 'month', fee: '5.00', by_team: true, to: '2027-01-22' },
         { loan_id: 'l', days: 30, paid: true, kind: 'month', fee: -1, to: '2027-01-22' }
      ]);
      expect(rows.map(dueMoveLine)).toEqual([
         'Due date extended 1 week by the borrower · fee $1 · emergency · 30 Dec',
         'Due date extended 1 month by the team · fee $5 · 22 Jan'
      ]);
   });
});

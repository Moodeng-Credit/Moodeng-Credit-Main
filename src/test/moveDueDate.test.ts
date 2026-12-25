// "Move my due date" (switch move_due_date): the card's states and the rules it reads. Off or not offered = the card
// exactly as before. Only that a move happened reaches analytics. Made-up loan and numbers only.
import { act, createElement } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CantPayCard from '@/components/reminderAnswers/CantPayCard';

import type * as ReminderAnswersModule from '@/lib/reminderAnswers';
import {
   ANSWER_COPY,
   ANSWERS_OFF,
   answerStateFrom,
   cantPayPreviewFrom,
   MOVE_DAY_CHIPS,
   moveDayLabel,
   moveDays,
   type MoveResult,
   movesFrom,
   moveToLabel,
   moveUsd,
   PREVIEW_MOVE,
   type ReminderAnswerState,
   rewardDueDate
} from '@/lib/reminderAnswers';

const fake = vi.hoisted(() => ({
   state: { on: true, phone: '+639170000000', open: [] } as ReminderAnswerState,
   after: null as ReminderAnswerState | null,
   result: { status: 'moved' } as MoveResult,
   moves: [] as unknown[][],
   asked: 0,
   tracked: [] as Array<[string, Record<string, unknown>]>,
   rpcData: null as unknown
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: () => Promise.resolve({ data: fake.rpcData, error: null }) })
}));
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => fake.tracked.push([e, p]) } }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/i18n/LocalizationProvider', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/reminderAnswers', async (real) => ({
   ...(await real<typeof ReminderAnswersModule>()),
   loadReminderAnswerState: () => {
      fake.asked += 1;
      return Promise.resolve(fake.asked > 1 && fake.after ? fake.after : fake.state);
   },
   moveDueDate: (...args: unknown[]) => {
      fake.moves.push(args);
      return Promise.resolve(fake.result);
   }
}));

const read = (path: string) => readFileSync(path, 'utf8');
const OFFER = { due_on: '2026-12-22', from: '2026-12-23', to: '2026-12-29', left: 2, owed: 60, payday: '2026-12-26' };

describe('rules', () => {
   it('reads the offered moves defensively', () => {
      const s = answerStateFrom({
         on: true,
         phone: null,
         open: [],
         moves: {
            a: OFFER,
            b: { ...OFFER, left: 0 },
            c: { ...OFFER, from: 'junk' },
            d: { ...OFFER, payday: '2027-02-01' },
            e: { ...OFFER, from: '2026-12-30' },
            f: 'junk'
         }
      });
      expect(Object.keys(s.moves ?? {})).toEqual(['a', 'd']);
      expect(s.moves?.a).toEqual({ dueOn: '2026-12-22', from: '2026-12-23', to: '2026-12-29', left: 2, owed: 60, payday: '2026-12-26' });
      // A payday outside the days they can pick is not marked
      expect(s.moves?.d.payday).toBe(null);
      expect(movesFrom(null)).toBeUndefined();
   });
   it('switch off: the server sends no moves, and the state has none', () => {
      expect(answerStateFrom({ on: true, phone: null, open: [] })).not.toHaveProperty('moves');
      expect(ANSWERS_OFF).not.toHaveProperty('moves');
   });
   it('days, labels, amounts', () => {
      expect(moveDays({ from: '2026-12-29', to: '2027-01-02' })).toEqual([
         '2026-12-29',
         '2026-12-30',
         '2026-12-31',
         '2027-01-01',
         '2027-01-02'
      ]);
      expect(moveDays(PREVIEW_MOVE)).toHaveLength(7);
      expect(moveDayLabel('2026-12-26', 'en')).toBe('Sat 26 Dec');
      expect(moveDayLabel('2026-12-26', 'en', 'weekday')).toBe('Sat');
      expect(moveDayLabel('2026-12-26', 'en', 'day')).toBe('26');
      expect(moveUsd(60)).toBe('$60');
      expect(moveUsd(60.5)).toBe('$60.50');
   });
   it('M8 at most 7 day chips: when the settings allow 14 days, the first 7', () => {
      expect(MOVE_DAY_CHIPS).toBe(7);
      expect(moveDays({ from: '2026-12-23', to: '2027-01-05' })).toEqual([
         '2026-12-23',
         '2026-12-24',
         '2026-12-25',
         '2026-12-26',
         '2026-12-27',
         '2026-12-28',
         '2026-12-29'
      ]);
   });
   it('M8 a payday beyond the 7 chips is not pre-picked (the button never moves to a day they cannot see)', () => {
      const wide = { ...OFFER, from: '2026-12-23', to: '2027-01-05' };
      expect(movesFrom({ a: { ...wide, payday: '2026-12-31' } })?.a.payday).toBeNull();
      expect(movesFrom({ a: { ...wide, payday: '2026-12-29' } })?.a.payday).toBe('2026-12-29');
      expect(movesFrom({ a: { ...wide, payday: '2026-12-26' } })?.a.payday).toBe('2026-12-26');
   });
   it('M8 Indonesia: the server sends no moves key, so nothing is offered', () => {
      expect(answerStateFrom({ on: true, phone: null, open: [] }).moves).toBeUndefined();
   });
   it('M3 rewardDueDate: the date before the borrower moved it; team extensions (0) and odd values leave it', () => {
      expect(rewardDueDate({ dueDate: '2026-12-15T00:00:00.000Z', dueMovedDays: 7 })).toBe('2026-12-08T00:00:00.000Z');
      expect(rewardDueDate({ dueDate: '2026-12-15T16:00:00.000Z', dueMovedDays: 2 })).toBe('2026-12-13T16:00:00.000Z');
      expect(rewardDueDate({ dueDate: '2026-12-15T00:00:00.000Z' })).toBe('2026-12-15T00:00:00.000Z');
      expect(rewardDueDate({ dueDate: '2026-12-15T00:00:00.000Z', dueMovedDays: 0 })).toBe('2026-12-15T00:00:00.000Z');
      expect(rewardDueDate({ dueDate: '2026-12-15T00:00:00.000Z', dueMovedDays: -1 })).toBe('2026-12-15T00:00:00.000Z');
   });
   it('M2d the server\'s "too_early" is understood (not an error)', async () => {
      const real = await vi.importActual<typeof ReminderAnswersModule>('@/lib/reminderAnswers');
      fake.rpcData = { status: 'too_early' };
      expect(await real.moveDueDate('loan-1', '2026-12-26', 'pay_late', '2026-12-22')).toEqual({ status: 'too_early' });
      fake.rpcData = { status: 'something new' };
      expect((await real.moveDueDate('loan-1', '2026-12-26', 'pay_late', '2026-12-22')).status).toBe('error');
      fake.rpcData = null;
   });
   it('the move button: a whole sentence in each language', () => {
      expect(moveToLabel('2026-12-26', 'en')).toBe('Move to Sat 26 Dec');
      expect(moveToLabel('2026-12-26', 'fil')).toMatch(/^Ilipat sa /);
      expect(moveToLabel('2026-12-26', 'id')).toMatch(/^Pindahkan ke /);
      expect(moveToLabel('2026-12-26', 'th')).toMatch(/^เลื่อนไป /);
      expect(moveToLabel('2026-12-26', 'vi')).toMatch(/^Dời sang /);
   });
   it('preview: move and moved sheets on a made-up loan; plain card has no move', () => {
      expect(cantPayPreviewFrom('?cantpay=card', 'l').state.moves).toBeUndefined();
      expect(cantPayPreviewFrom('?cantpay=card&move=1', 'l').state.moves?.l).toEqual(PREVIEW_MOVE);
      expect(cantPayPreviewFrom('?cantpay=move', 'l').sheet).toBe('move');
      expect(cantPayPreviewFrom('?cantpay=moved', 'l').moved).toEqual({ status: 'moved', dueOn: '2026-12-26', movesLeft: 1, owed: 121 });
      expect(cantPayPreviewFrom('?cantpay=moved&left=0', 'l').moved?.movesLeft).toBe(0);
   });
   it('words: English and Filipino; never limits, rewards or tiers', () => {
      for (const c of Object.values(ANSWER_COPY)) {
         const words = [
            c.moveMine,
            c.whenPay,
            c.noFee,
            c.payday,
            c.moveTo('x'),
            c.moved,
            c.payBy('$1'),
            c.movesLeft(1),
            c.movesLeft(2),
            c.ok,
            c.moveRefused
         ].join(' ');
         expect(words.toLowerCase()).not.toMatch(/limit|tier|reward|spin|streak|extension|on time/);
         expect(c.moveMine.length).toBeLessThanOrEqual(30);
      }
      expect(ANSWER_COPY.en.movesLeft(1)).toBe('You can move it 1 more time.');
      expect(ANSWER_COPY.en.movesLeft(2)).toBe('You can move it 2 more times.');
   });
});

let box: HTMLDivElement;
let root: Root;
let movedCalls = 0;
const render = async (daysToDue = 1) => {
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root.render(createElement(CantPayCard, { loanId: 'loan-1', daysToDue, onMoved: () => (movedCalls += 1) })));
};
const q = (testId: string) => document.querySelector(`[data-testid="${testId}"]`);
const click = async (el: Element | null | undefined) => {
   expect(el).toBeTruthy();
   await act(async () => (el as HTMLElement).click());
};
const byText = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);
const links = () => [...(q('cant-pay-card')?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
const withMove = (left = 2): ReminderAnswerState => ({
   on: true,
   phone: '+639170000000',
   open: [],
   moves: { 'loan-1': { ...PREVIEW_MOVE, left } }
});

describe('the card', () => {
   beforeEach(() => {
      fake.state = withMove();
      fake.after = null;
      fake.result = { status: 'moved', dueOn: '2026-12-26', movesLeft: 1, owed: 60 };
      fake.moves = [];
      fake.asked = 0;
      fake.tracked = [];
      movedCalls = 0;
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });

   it('not offered (switch off, late, two payments, used up): exactly as before', async () => {
      fake.state = { on: true, phone: '+639170000000', open: [] };
      await render();
      expect(links()).toEqual(['I need more days', 'Call me']);
      expect(q('cant-pay-move')).toBe(null);
   });
   it('switch reminder_answers off: nothing', async () => {
      fake.state = ANSWERS_OFF;
      await render();
      expect(q('cant-pay-card')).toBe(null);
   });
   it('offered: "Move my due date" first, "Call me" second', async () => {
      await render();
      expect(links()).toEqual(['Move my due date', 'Call me']);
   });
   it('the day picker says a move has no extra fee', async () => {
      await render();
      expect(q('move-no-fee')).toBe(null);
      await click(q('cant-pay-move')?.matches('button') ? q('cant-pay-move') : q('cant-pay-move')?.querySelector('button'));
      expect(q('move-no-fee')?.textContent).toBe('No extra fee.');
   });
   it('M11 offered: ONE full-width purple button "Move my due date", then "Call me" as the small link under it', async () => {
      await render();
      const move = q('cant-pay-move') as HTMLButtonElement;
      expect(move.textContent).toBe('Move my due date');
      expect(move.className).toContain('bg-[#6b55f7]'); // the app's PrimaryButton purple, never gold
      expect(move.className).toContain('w-full');
      expect(move.className).toContain('min-h-[54px]'); // tap target well over 44 px
      const buttons = [...(q('cant-pay-card')?.querySelectorAll('button') ?? [])];
      expect(buttons.map((b) => b.textContent)).toEqual(['Move my due date', 'Call me']);
      expect(buttons[1].className).toContain('underline');
      expect(buttons[1].className).toContain('min-h-[44px]');
      expect(buttons[1].className).not.toContain('bg-[#6b55f7]');
      expect(q('cant-pay-card')?.textContent).not.toContain('I need more days');
   });
   it('M11 not offered (switch off, late, used up, too early, rescued, Indonesia, two parts): the #2405 card, two text links, no purple button', async () => {
      fake.state = { on: true, phone: '+639170000000', open: [] };
      await render();
      const card = q('cant-pay-card') as HTMLElement;
      expect(card.querySelector('[class*="bg-[#6b55f7]"]')).toBe(null);
      expect(card.innerHTML).toBe(
         '<h3 class="text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">Can’t pay on time?</h3>' +
            '<div class="mt-0.5 flex flex-wrap items-center gap-x-5">' +
            '<button class="min-h-[44px] text-[15px] font-bold text-[#5a3fd6] underline underline-offset-2 dark:text-[#b9a8ff]" type="button">I need more days</button>' +
            '<button class="min-h-[44px] text-[15px] font-bold text-[#5a3fd6] underline underline-offset-2 dark:text-[#b9a8ff]" type="button">Call me</button>' +
            '</div>'
      );
   });
   it('offered for another loan only: this card is as before', async () => {
      fake.state = { ...withMove(), moves: { 'loan-2': PREVIEW_MOVE } };
      await render();
      expect(links()).toEqual(['I need more days', 'Call me']);
   });
   it('the sheet: 7 days, payday marked and picked, why, "Move to Sat 26 Dec"', async () => {
      await render();
      await click(q('cant-pay-move'));
      expect(q('cant-pay-move')?.textContent).toBe('Move my due date');
      const days = [...(q('move-days')?.querySelectorAll('[role="radio"]') ?? [])];
      expect(days).toHaveLength(7);
      expect(q('move-day-2026-12-26')?.getAttribute('aria-checked')).toBe('true');
      expect(q('move-day-2026-12-26')?.textContent).toBe('Sat26payday');
      expect(document.querySelectorAll('[data-testid="move-payday"]')).toHaveLength(1);
      const send = q('move-send') as HTMLButtonElement;
      expect(send.textContent).toBe('Move to Sat 26 Dec');
      expect(send.disabled).toBe(true);
      await click(q('move-day-2026-12-24'));
      expect(q('move-send')?.textContent).toBe('Move to Thu 24 Dec');
      await click(byText('Emergency'));
      expect((q('move-send') as HTMLButtonElement).disabled).toBe(false);
   });
   it('moved: one call with the loan, the day and the reason; "Moved · Pay $60 by · Sat 26 Dec · 1 more time"; page reloads', async () => {
      fake.after = withMove(1);
      await render();
      await click(q('cant-pay-move'));
      await click(byText('Pay is late'));
      await click(q('move-send'));
      expect(fake.moves).toEqual([['loan-1', '2026-12-26', 'pay_late', '2026-12-22']]); // V4: the due day the sheet showed
      const done = q('cant-pay-moved');
      expect(done?.textContent).toContain('Moved');
      expect(q('moved-title')?.textContent).toBe('Moved');
      expect(q('moved-date')?.textContent).toBe('Pay $60 bySat 26 Dec');
      expect(q('moved-date')?.className).toContain('ph-no-capture');
      expect(q('moves-left')?.textContent).toBe('You can move it 1 more time.');
      // The loans reload only when they close the screen (the new date may be outside the card's window).
      expect(movedCalls).toBe(0);
      expect(fake.asked).toBe(2);
      // Analytics: only that it happened. Never the day, the reason or the amount.
      expect(fake.tracked).toEqual([['reminder_answer', { answer: 'move_date' }]]);
      await click(byText('OK'));
      expect(movedCalls).toBe(1);
      expect(q('cant-pay-sheet')).toBe(null);
      expect(links()).toEqual(['Move my due date', 'Call me']);
   });
   it('the Moved screen stays until they close it, even when the page already shows the new date', async () => {
      await render(1);
      await click(q('cant-pay-move'));
      await click(byText('Pay is late'));
      await click(q('move-send'));
      // The host re-renders with the new date (6 days away: outside the card's window)
      await act(async () => root.render(createElement(CantPayCard, { loanId: 'loan-1', daysToDue: 6, onMoved: () => (movedCalls += 1) })));
      expect(q('cant-pay-moved')).toBeTruthy();
      // A tap outside the sheet closes it too, and then the loans reload
      await click(q('cant-pay-sheet'));
      expect(movedCalls).toBe(1);
      expect(q('cant-pay-card')).toBe(null);
   });
   it('the last move: no "more time" line, and the card shows "I need more days" again', async () => {
      fake.result = { status: 'moved', dueOn: '2026-12-29', movesLeft: 0, owed: 60 };
      fake.after = { on: true, phone: '+639170000000', open: [], moves: {} };
      await render();
      await click(q('cant-pay-move'));
      await click(q('move-day-2026-12-29'));
      await click(byText('Lost my job'));
      await click(q('move-send'));
      expect(q('moved-date')?.textContent).toBe('Pay $60 byTue 29 Dec');
      expect(q('moves-left')).toBe(null);
      await click(byText('OK'));
      expect(links()).toEqual(['I need more days', 'Call me']);
   });
   it('V4 already moved (a second tap, another phone): "Already moved" with the day it is now; nothing is sent again', async () => {
      fake.result = { status: 'already', dueOn: '2026-12-25', movesLeft: 1 };
      fake.after = withMove(1);
      await render();
      await click(q('cant-pay-move'));
      await click(byText('Pay is late'));
      await click(q('move-send'));
      expect(fake.moves).toEqual([['loan-1', '2026-12-26', 'pay_late', '2026-12-22']]);
      expect(q('moved-title')?.textContent).toBe('Already moved');
      expect(q('moved-date')?.textContent).toBe('Pay $121 byFri 25 Dec'); // the offer's amount (the server sends none with already)
      expect(q('moves-left')?.textContent).toBe('You can move it 1 more time.');
      await click(byText('OK'));
      expect(movedCalls).toBe(1);
   });
   it('W4 the team moved it while the sheet was open: "Your due date changed" with the new day; not counted as their move', async () => {
      fake.result = { status: 'changed', dueOn: '2026-12-23', movesLeft: 2 };
      fake.after = withMove(2);
      await render();
      await click(q('cant-pay-move'));
      await click(byText('Pay is late'));
      await click(q('move-send'));
      expect(q('moved-title')?.textContent).toBe('Your due date changed');
      expect(q('moved-title')?.textContent).not.toContain('moved');
      // The whole sheet: nothing says they moved it ("You can move it 2 more times." is still true).
      const sheet = q('moved-title')?.closest('[role="dialog"]');
      expect(sheet?.textContent).toBe('Your due date changedPay $121 byWed 23 DecYou can move it 2 more times.OK');
      expect(q('moved-date')?.textContent).toBe('Pay $121 byWed 23 Dec');
      expect(fake.tracked).toEqual([]);
      await click(byText('OK'));
      expect(movedCalls).toBe(1);
   });
   it('W4 the server\'s "changed" is understood (not an error)', async () => {
      const real = await vi.importActual<typeof ReminderAnswersModule>('@/lib/reminderAnswers');
      fake.rpcData = { status: 'changed', due_on: '2026-12-23', moves_left: 2 };
      expect(await real.moveDueDate('loan-1', '2026-12-26', 'pay_late', '2026-12-22')).toEqual({
         status: 'changed',
         dueOn: '2026-12-23',
         movesLeft: 2
      });
      fake.rpcData = null;
   });
   it('V4 the call sends the seen due day as p_seen_due', async () => {
      const real = await vi.importActual<typeof ReminderAnswersModule>('@/lib/reminderAnswers');
      expect(real.moveDueDate.length).toBe(4);
      fake.rpcData = { status: 'already', due_on: '2026-12-25', moves_left: 1 };
      expect(await real.moveDueDate('loan-1', '2026-12-26', 'pay_late', '2026-12-22')).toEqual({
         status: 'already',
         dueOn: '2026-12-25',
         movesLeft: 1
      });
      fake.rpcData = null;
      expect(read('src/lib/reminderAnswers.ts')).toContain('{ p_loan: loanId, p_new_due: day, p_reason: reason, p_seen_due: seenDue }');
   });
   it('the server says no (late by now): says so, nothing moved, the card reads the state again on close', async () => {
      fake.result = { status: 'late' };
      fake.after = { on: true, phone: '+639170000000', open: [] };
      await render();
      await click(q('cant-pay-move'));
      await click(byText('Pay is late'));
      await click(q('move-send'));
      expect(document.body.textContent).toContain('This date can’t be moved now.');
      expect(movedCalls).toBe(0);
      expect(fake.tracked).toEqual([]);
      await click(byText('Close'));
      expect(links()).toEqual(['I need more days', 'Call me']);
   });
   it('M2d the server says too early (a direct call long before the due day): the same refusal, nothing moved', async () => {
      fake.result = { status: 'too_early' };
      await render();
      await click(q('cant-pay-move'));
      await click(byText('Pay is late'));
      await click(q('move-send'));
      expect(document.body.textContent).toContain('This date can’t be moved now.');
      expect(movedCalls).toBe(0);
      expect(fake.tracked).toEqual([]);
   });
   it('M8 the move and Moved sheets are masked whole in recordings; the plain sheets are as before', async () => {
      await render();
      await click(q('cant-pay-move'));
      const sheet = document.querySelector('[role="dialog"]');
      expect(sheet?.getAttribute('data-testid')).toBe('cant-pay-move');
      expect(sheet?.classList.contains('ph-no-capture')).toBe(true);
      expect(sheet?.getAttribute('data-clarity-mask')).toBe('true');
      await click(byText('Pay is late'));
      await click(q('move-send'));
      const moved = document.querySelector('[role="dialog"]');
      expect(moved?.getAttribute('data-testid')).toBe('cant-pay-moved');
      expect(moved?.classList.contains('ph-no-capture')).toBe(true);
      expect(moved?.getAttribute('data-clarity-mask')).toBe('true');
   });
   it('M8 the "Call me" sheet keeps its own masking only (unchanged)', async () => {
      fake.state = { on: true, phone: '+639170000000', open: [] };
      await render();
      await click(byText('Call me'));
      const sheet = document.querySelector('[role="dialog"]');
      expect(sheet?.getAttribute('data-testid')).toBe('cant-pay-call');
      expect(sheet?.classList.contains('ph-no-capture')).toBe(false);
      expect(sheet?.hasAttribute('data-clarity-mask')).toBe(false);
   });
   it('a failed call: try again, the sheet stays', async () => {
      fake.result = { status: 'error' };
      await render();
      await click(q('cant-pay-move'));
      await click(byText('Other') ?? byText('Something else'));
      await click(q('move-send'));
      expect(document.body.textContent).toContain('Couldn’t send. Try again.');
      expect(q('move-send')).toBeTruthy();
      expect(movedCalls).toBe(0);
   });
   it('no payday known: no day picked until they tap one', async () => {
      fake.state = { ...withMove(), moves: { 'loan-1': { ...PREVIEW_MOVE, payday: null } } };
      await render();
      await click(q('cant-pay-move'));
      expect(document.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
      expect(q('move-send')?.textContent).toBe('Move my due date');
      expect(q('move-payday')).toBe(null);
   });
});

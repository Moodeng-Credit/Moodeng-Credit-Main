// "Can't pay on time?": the rules (window, state, preview) and the card, rendered. Off = nothing shows; only the
// answer kind reaches analytics. Made-up numbers only.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CantPayCard from '@/components/reminderAnswers/CantPayCard';

import type * as ReminderAnswersModule from '@/lib/reminderAnswers';
import { reachTeamView } from '@/lib/reach';
import {
   ANSWER_COPY,
   answerLang,
   ANSWERS_OFF,
   answerStateFrom,
   type AnswerStatus,
   cantPayPreviewFrom,
   daysToDueDay,
   devCantPayPreview,
   inAnswerWindow,
   openFor,
   type ReminderAnswerState
} from '@/lib/reminderAnswers';

const fake = vi.hoisted(() => ({
   state: { on: true, phone: '+639170000000', open: [] } as ReminderAnswerState,
   status: 'saved' as AnswerStatus,
   sent: [] as unknown[][],
   asked: 0,
   tracked: [] as Array<[string, Record<string, unknown>]>
}));
const db = vi.hoisted(() => ({ rpc: (() => Promise.resolve({ data: null, error: null })) as (...a: unknown[]) => Promise<unknown> }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: (...a: unknown[]) => db.rpc(...a) }) }));
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => fake.tracked.push([e, p]) } }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
// The "Add a new number" row (ReachStep) reads the same provider by its own path.
vi.mock('@/i18n/LocalizationProvider', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/reminderAnswers', async (real) => ({
   ...(await real<typeof ReminderAnswersModule>()),
   loadReminderAnswerState: () => {
      fake.asked += 1;
      return Promise.resolve(fake.state);
   },
   answerReminder: (...args: unknown[]) => {
      fake.sent.push(args);
      return Promise.resolve(fake.status);
   }
}));

describe('rules', () => {
   it('shows within 3 days of the due day, and when late', () => {
      expect(inAnswerWindow(3)).toBe(true);
      expect(inAnswerWindow(0)).toBe(true);
      expect(inAnswerWindow(-9)).toBe(true);
      expect(inAnswerWindow(4)).toBe(false);
      expect(inAnswerWindow(null)).toBe(false);
   });
   it('counts days to the due day in the loan zone', () => {
      const now = new Date('2026-12-20T20:00:00Z'); // 04:00 on Dec 21 in Manila
      expect(daysToDueDay('2026-12-22T00:00:00Z', now, 'Asia/Manila')).toBe(1);
      expect(daysToDueDay('2026-12-21T00:00:00Z', now, 'Asia/Manila')).toBe(0);
      expect(daysToDueDay('2026-12-18T00:00:00Z', now, 'Asia/Manila')).toBe(-3);
      expect(daysToDueDay(null, now)).toBe(null);
      expect(daysToDueDay('nope', now)).toBe(null);
   });
   it('reads the server state defensively', () => {
      expect(answerStateFrom(null)).toEqual(ANSWERS_OFF);
      expect(answerStateFrom({ on: false, phone: '+639170000000' })).toEqual(ANSWERS_OFF);
      const s = answerStateFrom({
         on: true,
         phone: '+639170000000',
         open: [
            { loan_id: 'l1', answer: 'call', days: null, reason: null, created_at: 'x' },
            { loan_id: 'l1', answer: 'more_days', days: 5, reason: 'pay_late', created_at: 'y' },
            { loan_id: 'l2', answer: 'will_pay' },
            'junk'
         ]
      });
      expect(s.open).toHaveLength(2);
      expect(openFor(s, 'l1')?.answer).toBe('more_days');
      expect(openFor(s, 'l2')).toBe(null);
      expect(answerStateFrom({ on: true, phone: '0917 000 0000' }).phone).toBe(null);
   });
   it('preview states from the address bar', () => {
      expect(cantPayPreviewFrom('?cantpay=days', 'l').sheet).toBe('days');
      expect(cantPayPreviewFrom('?cantpay=asked_days', 'l').state.open[0]).toMatchObject({ loan_id: 'l', answer: 'more_days', days: 5 });
      expect(cantPayPreviewFrom('', 'l').sheet).toBe(null);
   });
   it('no number of days (a Messenger tap): "more days", never "more more days"', () => {
      expect(ANSWER_COPY.en.askedDays(null)).toBe('You asked for more days. We answer today.');
      expect(ANSWER_COPY.en.askedDays(5)).toBe('You asked for 5 more days. We answer today.');
      expect(ANSWER_COPY.fil.askedDays(null)).not.toMatch(/ilang araw pa/);
   });
   it('before the migration (no such function) or any failure: off, silently', async () => {
      const real = await vi.importActual<typeof ReminderAnswersModule>('@/lib/reminderAnswers');
      const loud = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      db.rpc = () =>
         Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.reminder_answer_state' } });
      expect(await real.loadReminderAnswerState()).toEqual(ANSWERS_OFF);
      db.rpc = () => Promise.reject(new Error('network down'));
      expect(await real.loadReminderAnswerState()).toEqual(ANSWERS_OFF);
      db.rpc = () =>
         Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.answer_reminder' } });
      expect(await real.answerReminder('l', 'call')).toBe('error');
      expect(loud).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      loud.mockRestore();
      warn.mockRestore();
   });
   it('dev preview on the dashboard only with ?cantpay', () => {
      expect(devCantPayPreview('l', '')).toBeUndefined();
      expect(devCantPayPreview('l', '?state=defaulted&cantpay=card')?.state.on).toBe(true);
   });
   it('words: Filipino for fil, English otherwise; a few words; never promises', () => {
      expect(answerLang('fil')).toBe('fil');
      expect(answerLang('id')).toBe('en');
      for (const c of Object.values(ANSWER_COPY)) {
         expect(c.moreDays.length).toBeLessThanOrEqual(30);
         // The paid extension's own words (switch paid_extension) name the extension and its fee on purpose; every
         // other word never promises one.
         const { needLonger, paidWeek, paidMonth, readSign, paidLine, extended, includesFee, extendDue, moreTime, ...rest } = c;
         void [needLonger, paidWeek, paidMonth, readSign, paidLine, extended, includesFee, extendDue, moreTime];
         expect(JSON.stringify(rest).toLowerCase()).not.toMatch(/extension|extended|guarantee|tier|limit (?:goes|grows)/);
         expect(JSON.stringify(c).toLowerCase()).not.toMatch(/guarantee|tier|limit (?:goes|grows)/);
      }
   });
   it('team Reach block: when they last wrote on WhatsApp', () => {
      const now = Date.parse('2026-12-20T03:00:00Z');
      const base = {
         on: true,
         reach: null,
         reach_at: null,
         messenger_verified_at: null,
         messenger_last_seen: null,
         whatsapp_verified_at: '2026-11-01T00:00:00Z',
         sign_in_phone: false
      };
      expect(reachTeamView({ ...base, whatsapp_last_in: '2026-12-11T02:00:00Z' }, now).lines).toContainEqual({
         label: 'WhatsApp',
         text: 'confirmed · last wrote 9 days ago',
         tone: 'warn'
      });
      expect(reachTeamView(base, now).lines).toContainEqual({ label: 'WhatsApp', text: 'confirmed', tone: 'good' });
   });
});

let box: HTMLDivElement;
let root: Root;
const render = async (props: { loanId?: string; daysToDue: number | null; testAccount?: boolean }) => {
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () =>
      root.render(
         createElement(CantPayCard, { loanId: props.loanId ?? 'loan-1', daysToDue: props.daysToDue, testAccount: props.testAccount })
      )
   );
};
const q = (testId: string) => document.querySelector(`[data-testid="${testId}"]`);
const click = async (el: Element | null | undefined) => {
   expect(el).toBeTruthy();
   await act(async () => (el as HTMLElement).click());
};
const byText = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);

describe('the card', () => {
   beforeEach(() => {
      fake.state = { on: true, phone: '+639170000000', open: [] };
      fake.status = 'saved';
      fake.sent = [];
      fake.tracked = [];
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });

   it('state unreadable (function missing): no card, no console error', async () => {
      const real = await vi.importActual<typeof ReminderAnswersModule>('@/lib/reminderAnswers');
      db.rpc = () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
      fake.state = await real.loadReminderAnswerState();
      const loud = vi.spyOn(console, 'error');
      await render({ daysToDue: 0 });
      expect(q('cant-pay-card')).toBe(null);
      expect(document.body.textContent).toBe('');
      // (React's own "act(...)" test-environment notice is not ours.)
      expect(loud.mock.calls.filter((c) => !String(c[0]).includes('act(...)'))).toEqual([]);
      loud.mockRestore();
   });
   it('switch off: nothing at all', async () => {
      fake.state = ANSWERS_OFF;
      await render({ daysToDue: 1 });
      expect(q('cant-pay-card')).toBe(null);
   });
   it('outside the window: nothing', async () => {
      await render({ daysToDue: 6 });
      expect(q('cant-pay-card')).toBe(null);
   });
   it('more days: pick both, send; the due date is not touched; analytics gets the kind only', async () => {
      await render({ daysToDue: 2 });
      await click(byText('I need more days'));
      const send = byText('Send') as HTMLButtonElement;
      expect(send.disabled).toBe(true);
      await click(byText('5 days'));
      await click(byText('Pay is late'));
      expect((byText('Send') as HTMLButtonElement).disabled).toBe(false);
      await click(byText('Send'));
      expect(fake.sent).toEqual([['loan-1', 'more_days', 5, 'pay_late']]);
      expect(q('cant-pay-sent_days')?.textContent).toContain('We got it. We answer today.');
      expect(fake.tracked).toEqual([['reminder_answer', { answer: 'more_days' }]]);
      await click(byText('Close'));
      expect(q('cant-pay-state')?.textContent).toBe('You asked for 5 more days. We answer today.');
      expect(byText('I need more days')).toBeUndefined();
      expect(byText('Call me')).toBeTruthy();
   });
   it('call me: confirms the number, then "We call you today."', async () => {
      await render({ daysToDue: -2 });
      await click(byText('Call me'));
      expect(q('cant-pay-phone')?.textContent).toBe('+639170000000');
      expect(q('cant-pay-phone')?.className).toContain('ph-no-capture');
      await click(byText('Yes, call me'));
      expect(fake.sent).toEqual([['loan-1', 'call', undefined, undefined]]);
      expect(q('cant-pay-sent_call')?.textContent).toContain('We call you today.');
   });
   it('number marked wrong by a caller: "Call me" shows no number and never says "We call you today."', async () => {
      fake.state = { on: true, phone: '+639170000000', open: [], numberWrong: true };
      await render({ daysToDue: -2 });
      await click(byText('Call me'));
      expect(q('cant-pay-phone')).toBe(null);
      expect(document.body.textContent).not.toContain('+639170000000');
      await click(byText('Yes, call me'));
      expect(fake.sent).toEqual([['loan-1', 'call', undefined, undefined]]);
      expect(q('cant-pay-sent_call')?.textContent).toContain('We’ll message you today.');
      expect(document.body.textContent).not.toContain('We call you today.');
      await click(byText('Close'));
      act(() => root.unmount());
      box.remove();
      fake.state = {
         on: true,
         phone: '+639170000000',
         open: [{ loan_id: 'loan-1', answer: 'call', days: null, reason: null, created_at: 'x' }],
         numberWrong: true
      };
      await render({ daysToDue: 1 });
      expect(q('cant-pay-state')?.textContent).toBe('You asked for a call. We’ll message you today.');
   });
   it('number marked wrong + reach card on: "Add a new number" in the call sheet and after sending; off = no row', async () => {
      const before = db.rpc;
      let reach: Record<string, unknown> = { show: true, messenger: true, whatsapp: false, phone: null, number_wrong: true };
      db.rpc = (name: unknown) =>
         Promise.resolve(name === 'reach_state' ? { data: reach, error: null } : { data: null, error: { code: 'PGRST202', message: 'x' } });
      fake.state = { on: true, phone: '+639170000000', open: [], numberWrong: true };
      await render({ daysToDue: -2 });
      // the row above the card
      expect(q('new-number-row')?.textContent).toBe('We couldn’t reach your numberAdd a new number');
      expect(q('new-number-row')?.compareDocumentPosition(q('cant-pay-card')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      await click(byText('Call me'));
      expect(q('cant-pay-call')?.querySelector('[data-testid="new-number-row"]')?.textContent).toBe(
         'We couldn’t reach your numberAdd a new number'
      );
      await click(byText('Yes, call me'));
      expect(q('cant-pay-sent_call')?.querySelector('[data-testid="new-number-row"]')).toBeTruthy();
      await click(q('cant-pay-sent_call')?.querySelector('[data-testid="new-number-open"]'));
      expect(q('reach-step')).toBeTruthy();
      await click(q('reach-close'));
      expect(q('reach-step')).toBe(null);
      act(() => root.unmount());
      box.remove();
      // reach_card off: reach_state says no; the sheet is as before
      reach = { show: false, number_wrong: false };
      fake.state = { on: true, phone: '+639170000000', open: [], numberWrong: true };
      await render({ daysToDue: -2 });
      await click(byText('Call me'));
      expect(q('new-number-row')).toBe(null);
      db.rpc = before;
   });
   it('number not marked wrong: reach_state is never asked (no new call for anyone else)', async () => {
      const before = db.rpc;
      const names: unknown[] = [];
      db.rpc = (name: unknown) => {
         names.push(name);
         return Promise.resolve({ data: null, error: null });
      };
      await render({ daysToDue: -2 });
      await click(byText('Call me'));
      await click(byText('Yes, call me'));
      expect(names).not.toContain('reach_state');
      expect(q('new-number-row')).toBe(null);
      db.rpc = before;
   });
   it('no number on file: no "Call me"', async () => {
      fake.state = { on: true, phone: null, open: [] };
      await render({ daysToDue: 0 });
      expect(byText('Call me')).toBeUndefined();
      expect(byText('I need more days')).toBeTruthy();
   });
   it('an open answer shows as its state', async () => {
      fake.state = {
         on: true,
         phone: '+639170000000',
         open: [{ loan_id: 'loan-1', answer: 'call', days: null, reason: null, created_at: 'x' }]
      };
      await render({ daysToDue: 1 });
      expect(q('cant-pay-state')?.textContent).toBe('You asked for a call. We call you today.');
   });
   it('test mode: a test account sees the card on a loan due in 10 days; others ask nothing outside the window', async () => {
      const real = await vi.importActual<typeof ReminderAnswersModule>('@/lib/reminderAnswers');
      // anyDay comes only from the server (test mode + users.is_test).
      fake.state = { on: true, phone: '+639170000000', open: [], anyDay: true };
      fake.asked = 0;
      await render({ daysToDue: 10 });
      expect(q('cant-pay-card')).toBe(null);
      expect(fake.asked).toBe(0);
      act(() => root.unmount());
      box.remove();
      await render({ daysToDue: 10, testAccount: true });
      expect(fake.asked).toBe(1);
      expect(q('cant-pay-card')).toBeTruthy();
      act(() => root.unmount());
      box.remove();
      // A test account while the switch is 'on' (no anyDay): still only in the window.
      fake.state = { on: true, phone: '+639170000000', open: [] };
      await render({ daysToDue: 10, testAccount: true });
      expect(q('cant-pay-card')).toBe(null);
      expect(real.answerStateFrom({ on: true, phone: null, open: [], any_day: true })).toEqual({
         on: true,
         phone: null,
         open: [],
         anyDay: true
      });
      expect(real.answerStateFrom({ on: true, phone: null, open: [] })).toEqual({ on: true, phone: null, open: [] });
      expect(real.answerStateFrom({ on: true, phone: null, open: [], number_wrong: true })).toEqual({
         on: true,
         phone: null,
         open: [],
         numberWrong: true
      });
   });
   it('3 a day: says so; a failed send says try again', async () => {
      fake.status = 'limit';
      await render({ daysToDue: 1 });
      await click(byText('Call me'));
      await click(byText('Yes, call me'));
      expect(q('cant-pay-limit')).toBeTruthy();
      await click(byText('Close'));
      fake.status = 'error';
      await click(byText('Call me'));
      await click(byText('Yes, call me'));
      expect(document.body.textContent).toContain('Couldn’t send. Try again.');
      expect(fake.tracked).toEqual([]);
   });
});

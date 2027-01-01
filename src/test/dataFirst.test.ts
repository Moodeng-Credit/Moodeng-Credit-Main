import { act, createElement } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

import { behaviourCsv, parseBehaviourExport } from '@/app/admin/loanBehaviourCsv';
import { quickAdminLine } from '@/app/admin/user/userDossierModel';
import { filipinoScreenTranslations } from '@/i18n/screenTranslations';
import { shouldAskForIncomeProof, type IncomeAskInput } from '@/lib/incomeAsk';
import { answerChanges, distinctManilaDays, hoursBetween, manilaDateTime, manilaHourWeekday } from '@/lib/loanBehaviour';
import { isQuickQuestion, nextQuickQuestion, QUICK_OPTIONS, QUICK_QUESTIONS, RATHER_NOT, REPAY_SOURCES } from '@/lib/quickQuestions';
import { saveRepaySource } from '@/lib/repaySource';
import { isRepaidBeforeSecondHalf, REPAY_SOURCE_FIL, REPAY_SOURCE_OPTIONS, REPAY_SOURCE_SUBTITLE, REPAY_SOURCE_TITLE, shouldAskRepaySource } from '@/lib/repaySourceCopy';
import { parseWhyNowCardInfo, peekPendingWhyNow, saveWhyNowAnswer, setPendingWhyNow, takePendingWhyNow } from '@/lib/whyNow';
import {
   parseWhyNowMode,
   QUICK_TITLE,
   quickOptions,
   WHY_NOW_FIL,
   WHY_NOW_MORE_LABEL,
   whyNowAsksQuestion,
   whyNowCardShows
} from '@/lib/whyNowCopy';
import IncomeAskStep from '@/views/dashboard/components/IncomeAskStep';
import WhyNowStep from '@/views/dashboard/components/WhyNowStep';
import RepaySourceCard from '@/views/repay/RepaySourceCard';

import * as shared from '../../supabase/functions/_shared/quickQuestions';

const fixture = (name: string) => readFileSync(`src/test/fixtures/${name}`, 'utf8');

describe('Why now? modes (mirror of why_now_card_info)', () => {
   it('switch values: on = legacy, recent, always, anything else off', () => {
      expect(parseWhyNowMode('on')).toBe('legacy');
      expect(parseWhyNowMode(' ON ')).toBe('legacy');
      expect(parseWhyNowMode('Recent')).toBe('recent');
      expect(parseWhyNowMode('always')).toBe('always');
      for (const v of [null, undefined, '', 'off', 'observe', 'true', 'yes']) expect(parseWhyNowMode(v)).toBe('off');
   });
   it('off never; legacy/recent only within 48h of repaying; always after the first funded loan', () => {
      const facts = (hasFundedLoan: boolean, repaidWithin48h: boolean) => ({ hasFundedLoan, repaidWithin48h });
      expect(whyNowCardShows('off', facts(true, true))).toBe(false);
      expect(whyNowCardShows('legacy', facts(true, true))).toBe(true);
      expect(whyNowCardShows('recent', facts(true, true))).toBe(true);
      expect(whyNowCardShows('recent', facts(true, false))).toBe(false);
      expect(whyNowCardShows('always', facts(true, false))).toBe(true);
   });
   it('a first-time borrower is never asked, in any mode', () => {
      for (const m of ['off', 'legacy', 'recent', 'always'] as const) expect(whyNowCardShows(m, { hasFundedLoan: false, repaidWithin48h: false })).toBe(false);
   });
   it('only recent and always add the quick question (on stays as first shipped)', () => {
      expect(whyNowAsksQuestion('legacy')).toBe(false);
      expect(whyNowAsksQuestion('off')).toBe(false);
      expect(whyNowAsksQuestion('recent')).toBe(true);
      expect(whyNowAsksQuestion('always')).toBe(true);
   });
   it('the server answer: anything unreadable = hidden, no question; a question only when shown', () => {
      expect(parseWhyNowCardInfo({ show: true, question: 'new_debt', mode: 'always' })).toEqual({ show: true, question: 'new_debt' });
      expect(parseWhyNowCardInfo({ show: true, question: null })).toEqual({ show: true, question: null });
      expect(parseWhyNowCardInfo({ show: false, question: 'new_debt' })).toEqual({ show: false, question: null });
      expect(parseWhyNowCardInfo({ show: 'yes', question: 'x' })).toEqual({ show: false, question: null });
      expect(parseWhyNowCardInfo(null)).toEqual({ show: false, question: null });
      expect(parseWhyNowCardInfo({ show: true, question: 'favourite_colour' })).toEqual({ show: true, question: null });
   });
});

describe('Quick question rotation', () => {
   it('the app copy of the pool is the server copy', () => {
      expect([...QUICK_QUESTIONS]).toEqual([...shared.QUICK_QUESTIONS]);
      expect(QUICK_OPTIONS).toEqual(shared.QUICK_OPTIONS);
      expect(RATHER_NOT).toBe(shared.RATHER_NOT);
      expect([...REPAY_SOURCES]).toEqual([...shared.REPAY_SOURCES]);
   });
   it('the migration holds the same lists', () => {
      const sql = readFileSync('supabase/migrations/20261130120500_data_first_capture.sql', 'utf8');
      expect(sql).toContain(`array[${QUICK_QUESTIONS.map((q) => `'${q}'`).join(', ')}]`);
      for (const q of QUICK_QUESTIONS) expect(sql).toMatch(new RegExp(`when '${q}'\\s+then array\\[${QUICK_OPTIONS[q].map((o) => `'${o}'`).join(', ')}\\]`));
      expect(sql).toContain(`source in (${REPAY_SOURCES.map((s) => `'${s}'`).join(', ')})`);
   });
   it('first ever = the first question; never the same twice in a row; wraps after five', () => {
      expect(nextQuickQuestion(null)).toBe('repay_plan');
      let last: string | null = null;
      const order: string[] = [];
      for (let i = 0; i < 11; i++) {
         const q = nextQuickQuestion(last);
         expect(q).not.toBe(last);
         order.push(q);
         last = q;
      }
      expect(new Set(order.slice(0, 5)).size).toBe(5);
      expect(order[5]).toBe(order[0]);
      expect(nextQuickQuestion('not-a-question')).toBe('repay_plan');
      expect(shared.nextQuickQuestion('dependents')).toBe(nextQuickQuestion('dependents'));
   });
   it('every question: 4–5 taps + "I\'d rather not say", all with Filipino', () => {
      for (const q of QUICK_QUESTIONS) {
         const opts = quickOptions(q);
         expect(opts.length).toBeGreaterThanOrEqual(5);
         expect(opts.length).toBeLessThanOrEqual(6);
         expect(opts.at(-1)?.value).toBe(RATHER_NOT);
         for (const en of [QUICK_TITLE[q], ...opts.map((o) => o.label)]) {
            expect(WHY_NOW_FIL[en], en).toBeTruthy();
            expect(filipinoScreenTranslations[en], en).toBe(WHY_NOW_FIL[en]);
         }
      }
      expect(isQuickQuestion('repay_plan')).toBe(true);
   });
});

describe('Why now? card markup', () => {
   it('no question (switch off / on / loading): identical to the branch baseline', () => {
      expect(renderToStaticMarkup(createElement(WhyNowStep, { onNext: () => undefined }))).toBe(fixture('whyNowStep.baseline.html'));
      expect(renderToStaticMarkup(createElement(WhyNowStep, { onNext: () => undefined, question: null }))).toBe(fixture('whyNowStep.baseline.html'));
   });
   it('IncomeAskStep without `fresh`: identical to the branch baseline', () => {
      const html = renderToStaticMarkup(createElement(IncomeAskStep, { language: 'en', required: false, onAdd: () => undefined, onSkip: () => undefined }));
      expect(html).toBe(fixture('incomeAskStep.baseline.html'));
      const fresh = renderToStaticMarkup(createElement(IncomeAskStep, { language: 'en', required: true, fresh: true, onAdd: () => undefined, onSkip: () => undefined }));
      expect(fresh).toContain('Before you send: show your latest income');
      expect(fresh).not.toContain('Not now, send my request');
   });
   it('with a question, panel 1: 5 reasons, note + photo folded behind one link, Next disabled', () => {
      const html = renderToStaticMarkup(createElement(WhyNowStep, { onNext: () => undefined, question: 'next_payday' }));
      expect(html.match(/role="radio"/g)).toHaveLength(5);
      expect(html).toContain(WHY_NOW_MORE_LABEL);
      expect(html).not.toContain('maxLength="200"');
      expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(1);
   });
});

describe('Why now? card with a question (DOM)', () => {
   let host: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());
   const buttonWith = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

   it('reason → Next → one tap on an answer finishes the card with both answers', () => {
      const onNext = vi.fn();
      act(() => root.render(createElement(WhyNowStep, { onNext, question: 'next_payday' })));
      click(buttonWith('Bills are due'));
      click(buttonWith('Next'));
      expect(host.textContent).toContain(QUICK_TITLE.next_payday);
      expect(host.querySelectorAll('[role="radio"]')).toHaveLength(6);
      expect(onNext).not.toHaveBeenCalled();
      click(buttonWith('In 2 weeks'));
      expect(onNext).toHaveBeenCalledTimes(1);
      expect(onNext.mock.calls[0][0]).toMatchObject({ category: 'bills_due', quick: { question: 'next_payday', answer: 'two_weeks' } });
   });
   it('"I\'d rather not say" is an answer, saved as rather_not', () => {
      const onNext = vi.fn();
      act(() => root.render(createElement(WhyNowStep, { onNext, question: 'new_debt' })));
      click(buttonWith('An emergency'));
      click(buttonWith('Next'));
      click(buttonWith("I'd rather not say"));
      expect(onNext.mock.calls[0][0].quick).toEqual({ question: 'new_debt', answer: 'rather_not' });
   });
   it('the note and photo open from the link and ride along', () => {
      const onNext = vi.fn();
      act(() => root.render(createElement(WhyNowStep, { onNext, question: 'dependents' })));
      click(buttonWith(WHY_NOW_MORE_LABEL));
      expect(host.querySelector('input[type="text"]')).not.toBeNull();
      expect(host.textContent).toContain('Add a photo (optional)');
   });
});

describe('the pending answer survives a reopen to send', () => {
   it('peek keeps it (the form reopened from /documents keeps the answer); take hands it over once', () => {
      const answer = { category: 'emergency' as const, note: '', photo: null, quick: { question: 'new_debt' as const, answer: 'none' } };
      setPendingWhyNow(answer);
      expect(peekPendingWhyNow()).toBe(answer);
      expect(peekPendingWhyNow()).toBe(answer);
      expect(takePendingWhyNow()).toBe(answer);
      expect(peekPendingWhyNow()).toBeNull();
   });
   it('the modal keeps it only when reopened to send (autoSubmit)', () => {
      const src = readFileSync('src/views/dashboard/components/LoanRequestModal.tsx', 'utf8');
      expect(src).toContain('const keepWhyNow = autoSubmitAtOpenRef.current && peekPendingWhyNow() !== null;');
      // Or the answer this tab kept over a reload (null when there is none).
      expect(src).toContain('if (!keepWhyNow) setPendingWhyNow(whyBefore);');
   });
});

describe('saveWhyNowAnswer with a quick answer', () => {
   beforeEach(() => rpc.mockReset());
   it('sends the quick answer; a refused quick answer retries once without it (the reason is never lost)', async () => {
      rpc.mockResolvedValueOnce({ data: null, error: { message: 'Same quick question twice in a row' } }).mockResolvedValueOnce({ data: true, error: null });
      const ok = await saveWhyNowAnswer('loan-1', { category: 'emergency', note: '', photo: null, quick: { question: 'new_debt', answer: 'none' } });
      expect(ok).toBe(true);
      expect(rpc.mock.calls[0][1]).toMatchObject({ p_quick_question: 'new_debt', p_quick_answer: 'none' });
      expect(rpc.mock.calls[1][1]).not.toHaveProperty('p_quick_question');
   });
   it('no quick answer: exactly the old 4 arguments', async () => {
      rpc.mockResolvedValueOnce({ data: true, error: null });
      await saveWhyNowAnswer('loan-1', { category: 'bills_due', note: ' x ', photo: null });
      expect(Object.keys(rpc.mock.calls[0][1]).sort()).toEqual(['p_category', 'p_loan_id', 'p_note', 'p_photo_path']);
   });
});

describe('Repay source card', () => {
   const funded = '2026-12-01T02:00:00Z';
   const due = '2026-12-31T00:00:00Z';
   it('early = before the 2nd half (getRewardFromAt), the database definition', () => {
      // Halfway day 2026-12-16 (Manila) → the 2nd half starts 2026-12-15T16:00Z.
      expect(isRepaidBeforeSecondHalf({ fundedAt: funded, dueDate: due, dueTimezone: 'Asia/Manila', paidAt: '2026-12-15T15:59:00Z' })).toBe(true);
      expect(isRepaidBeforeSecondHalf({ fundedAt: funded, dueDate: due, dueTimezone: 'Asia/Manila', paidAt: '2026-12-15T16:00:00Z' })).toBe(false);
      // Never inside the first 48h counted as 2nd half; no dates = not early.
      expect(isRepaidBeforeSecondHalf({ fundedAt: funded, dueDate: '2026-12-02T00:00:00Z', dueTimezone: 'Asia/Manila', paidAt: '2026-12-02T10:00:00Z' })).toBe(true);
      expect(isRepaidBeforeSecondHalf({ fundedAt: null, dueDate: due, paidAt: '2026-12-02T00:00:00Z' })).toBe(false);
      expect(isRepaidBeforeSecondHalf({ fundedAt: funded, dueDate: null, paidAt: '2026-12-02T00:00:00Z' })).toBe(false);
   });
   it('shown only with the switch on (not loading), a full early repayment, not Indonesia', () => {
      const yes = { switchOn: true, fullyRepaid: true, early: true, indonesia: false };
      expect(shouldAskRepaySource(yes)).toBe(true);
      expect(shouldAskRepaySource({ ...yes, switchOn: undefined })).toBe(false);
      expect(shouldAskRepaySource({ ...yes, switchOn: false })).toBe(false);
      expect(shouldAskRepaySource({ ...yes, early: false })).toBe(false);
      expect(shouldAskRepaySource({ ...yes, fullyRepaid: false })).toBe(false);
      expect(shouldAskRepaySource({ ...yes, indonesia: true })).toBe(false);
   });
   it('one screen of six single-tap answers, Filipino for every line', () => {
      const html = renderToStaticMarkup(createElement(RepaySourceCard, { onPick: () => undefined }));
      expect(html.match(/role="radio"/g)).toHaveLength(6);
      expect(html).toContain(REPAY_SOURCE_TITLE);
      expect(html).toContain(REPAY_SOURCE_SUBTITLE);
      for (const en of [REPAY_SOURCE_TITLE, REPAY_SOURCE_SUBTITLE, ...REPAY_SOURCE_OPTIONS.map((o) => o.label)]) {
         expect(filipinoScreenTranslations[en], en).toBe(REPAY_SOURCE_FIL[en]);
      }
      expect(REPAY_SOURCE_OPTIONS.map((o) => o.value)).toEqual([...REPAY_SOURCES]);
   });
   it('a failing save never throws (the paid screen does not wait on it)', async () => {
      rpc.mockReset();
      rpc.mockRejectedValueOnce(new Error('offline'));
      await expect(saveRepaySource('loan-1', 'salary')).resolves.toBe(false);
      rpc.mockResolvedValueOnce({ data: null, error: { message: 'Not an early repayment' } });
      await expect(saveRepaySource('loan-1', 'salary')).resolves.toBe(false);
      rpc.mockResolvedValueOnce({ data: true, error: null });
      await expect(saveRepaySource('loan-1', 'salary')).resolves.toBe(true);
   });

   it('a tap hands the answer back at once, before any save has finished', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      let resolveSave: (v: unknown) => void = () => undefined;
      rpc.mockReset();
      rpc.mockReturnValueOnce(new Promise((r) => (resolveSave = r)));
      const order: string[] = [];
      act(() =>
         root.render(
            createElement(RepaySourceCard, {
               onPick: (s) => {
                  void saveRepaySource('loan-1', s).then(() => order.push('saved'));
                  order.push(`picked ${s}`);
               }
            })
         )
      );
      act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Borrowed elsewhere')?.click());
      expect(order).toEqual(['picked borrowed_elsewhere']);
      resolveSave({ data: null, error: { message: 'down' } });
      act(() => root.unmount());
      host.remove();
   });

   it('the Repay page shows the card before the paid screen and continues after a tap', () => {
      const src = readFileSync('src/views/repay/Repay.tsx', 'utf8');
      const gate = src.indexOf('if (completion.askSource && completion.loanId)');
      expect(gate).toBeGreaterThan(src.indexOf('if (completion) {'));
      // Before both paid screens, the save is not awaited, and the paid screen follows.
      expect(gate).toBeLessThan(src.indexOf('if (!isWaltRepay) {', gate));
      expect(src.slice(gate, gate + 600)).toContain('void saveRepaySource(');
      expect(src.slice(gate, gate + 600)).toContain('askSource: false');
   });
});

describe('Proof freshness', () => {
   const base: IncomeAskInput = {
      signedIn: true,
      verified: true,
      inPhilippines: true,
      joinedAt: '2026-10-01T00:00:00+07:00',
      // The server switch income_ask is on (tiers): it gates every prompt, the freshness one included.
      ceiling: { known: true, source: 'income_proof', answered: true, hasProof: true, incomeAsk: true },
      docStatus: 'approved',
      hasOpenOverdueLoan: false,
      lastAskedAt: null,
      now: Date.parse('2026-12-01T00:00:00Z')
   };
   it('off / not stale: exactly as before (approved proof = nothing to ask)', () => {
      expect(shouldAskForIncomeProof(base)).toEqual({ dashboard: false, loanRequest: false, reason: 'has_evidence' });
      expect(shouldAskForIncomeProof({ ...base, refresh: { stale: false } })).toEqual(shouldAskForIncomeProof(base));
      expect(shouldAskForIncomeProof({ ...base, refresh: null })).toEqual(shouldAskForIncomeProof(base));
   });
   it('stale: light on the dashboard, REQUIRED at the request, whatever the ceiling source (all tiers)', () => {
      for (const source of ['income_proof', 'team', 'ai_evidence', 'sign_up']) {
         for (const hasProof of [true, false]) {
            const d = shouldAskForIncomeProof({ ...base, ceiling: { known: true, source, answered: true, hasProof, incomeAsk: true }, refresh: { stale: true } });
            expect(d).toEqual({ dashboard: true, loanRequest: true, required: true, reason: 'refresh' });
         }
      }
   });
   it('the server switch income_ask gates freshness too: off, missing or an unread ceiling asks nobody', () => {
      const off = shouldAskForIncomeProof({ ...base, ceiling: { known: true, source: 'income_proof', answered: true, hasProof: true, incomeAsk: false }, refresh: { stale: true } });
      expect(off).toEqual({ dashboard: false, loanRequest: false, reason: 'switched_off' });
      expect(shouldAskForIncomeProof({ ...base, ceiling: { known: false }, docStatus: null, refresh: { stale: true } }).reason).toBe('ceiling_unknown');
   });
   it('stale but "Later" tapped this week: no dashboard card, still required at the request', () => {
      const d = shouldAskForIncomeProof({ ...base, refresh: { stale: true }, lastAskedAt: base.now! - 86_400_000 });
      expect(d).toEqual({ dashboard: false, loanRequest: true, required: true, reason: 'refresh' });
   });
   it('exemptions stay: joined before 2026-09-01, overdue (or unknown), unverified, outside PH', () => {
      expect(shouldAskForIncomeProof({ ...base, joinedAt: '2026-08-01T00:00:00+07:00', refresh: { stale: true } }).reason).toBe('joined_early');
      expect(shouldAskForIncomeProof({ ...base, hasOpenOverdueLoan: true, refresh: { stale: true } }).reason).toBe('overdue');
      expect(shouldAskForIncomeProof({ ...base, hasOpenOverdueLoan: undefined, refresh: { stale: true } }).reason).toBe('overdue_unknown');
      expect(shouldAskForIncomeProof({ ...base, verified: false, refresh: { stale: true } }).reason).toBe('unverified');
      expect(shouldAskForIncomeProof({ ...base, inPhilippines: false, refresh: { stale: true } }).reason).toBe('not_ph');
   });
});

describe('Passive signal calculators (Asia/Manila)', () => {
   it('hours between, rounded to 0.1; missing = null', () => {
      expect(hoursBetween('2026-12-01T02:00:00Z', '2026-12-02T14:03:00Z')).toBe(36.1);
      expect(hoursBetween(null, '2026-12-02T14:03:00Z')).toBeNull();
      expect(hoursBetween('2026-12-01T02:00:00Z', undefined)).toBeNull();
   });
   it('local hour and ISO weekday in Manila (UTC+8), across midnight', () => {
      // Mon 2026-11-30 16:30 UTC = Tue 2026-12-01 00:30 Manila.
      expect(manilaHourWeekday('2026-11-30T16:30:00Z')).toEqual({ hour: 0, weekday: 2 });
      // Sun 2026-12-06 15:59 UTC = Sun 23:59 Manila.
      expect(manilaHourWeekday('2026-12-06T15:59:00Z')).toEqual({ hour: 23, weekday: 7 });
      expect(manilaHourWeekday('2026-12-07T01:00:00Z')).toEqual({ hour: 9, weekday: 1 });
      expect(manilaHourWeekday(null)).toBeNull();
      expect(manilaDateTime('2026-11-30T16:30:00Z')).toBe('2026-12-01 00:30');
   });
   it('distinct Manila days inside the loan', () => {
      const t = ['2026-12-01T15:00:00Z', '2026-12-01T17:00:00Z', '2026-12-02T01:00:00Z', '2026-11-20T00:00:00Z'];
      // 12-01 23:00 Manila; 12-02 01:00 and 09:00 Manila (same day) → 2 days; the November one is outside.
      expect(distinctManilaDays(t, '2026-11-30T00:00:00Z', '2026-12-05T00:00:00Z')).toBe(2);
      expect(distinctManilaDays(t, null, '2026-12-05T00:00:00Z')).toBe(0);
   });
   it('answer changes: reason vs the previous request + quick answer vs the same question last time', () => {
      const history = [
         { created_at: '2026-10-01T00:00:00Z', category: 'emergency', quick_question: 'next_payday', quick_answer: 'this_week' },
         { created_at: '2026-11-01T00:00:00Z', category: 'bills_due', quick_question: 'new_debt', quick_answer: 'none' }
      ];
      expect(answerChanges({ created_at: '2026-12-01T00:00:00Z', category: 'bills_due', quick_question: 'next_payday', quick_answer: 'later' }, history)).toBe(1);
      expect(answerChanges({ created_at: '2026-12-01T00:00:00Z', category: 'emergency', quick_question: 'next_payday', quick_answer: 'later' }, history)).toBe(2);
      expect(answerChanges({ created_at: '2026-12-01T00:00:00Z', category: 'bills_due', quick_question: 'dependents', quick_answer: 'kids' }, history)).toBe(0);
      expect(answerChanges({ created_at: '2026-09-01T00:00:00Z', category: 'bills_due' }, history)).toBeNull();
   });
});

describe('Admin export and signals', () => {
   it('CSV: server columns in order, Manila times next to UTC, arrays as JSON, no personal fields', () => {
      const rows = [
         {
            loan_id: 'l1',
            user_id: 'u1',
            requested_at: '2026-11-30T16:30:00Z',
            repaid_at: null,
            auto_approve_reasons: ['asked within 24h of repaying early'],
            quick_answer: 'rather_not',
            outcome: 'open'
         }
      ];
      const csv = behaviourCsv(rows);
      const [header, line] = csv.split('\n');
      expect(header).toBe('loan_id,user_id,requested_at,requested_local,repaid_at,repaid_local,auto_approve_reasons,quick_answer,outcome');
      expect(line).toContain('2026-12-01 00:30');
      expect(line).toContain('asked within 24h of repaying early');
      expect(behaviourCsv([])).toBe('');
   });
   it('export answer parsing: unreadable = no rows', () => {
      expect(parseBehaviourExport({ rows: [{ loan_id: 'x' }], count: 1, truncated: false })).toEqual({ rows: [{ loan_id: 'x' }], count: 1, truncated: false });
      expect(parseBehaviourExport(null)).toEqual({ rows: [], count: 0, truncated: false });
   });
   it('admin quick line', () => {
      expect(quickAdminLine('next_payday', 'two_weeks')).toBe('Next payday: two weeks');
      expect(quickAdminLine('new_debt', 'rather_not')).toBe('New debt: rather not say');
      expect(quickAdminLine(null, null)).toBeNull();
   });
});

describe('Filipino keys never change another screen', () => {
   it('each new key is new to the dictionary or already means the same', () => {
      const src = readFileSync('src/i18n/screenTranslations.ts', 'utf8');
      const newKeys = [...Object.keys(REPAY_SOURCE_FIL), ...QUICK_QUESTIONS.flatMap((q) => [QUICK_TITLE[q], ...quickOptions(q).map((o) => o.label)]), WHY_NOW_MORE_LABEL];
      for (const en of newKeys) {
         // the literal key is not defined a second time with another meaning before the spread
         expect(src.includes(`'${en}':`) || src.includes(`"${en}":`), en).toBe(false);
      }
   });
});

import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// The pace engine's borrower side (spec 6f): my_pace → usable limit + quest, the quest/result cards, the quiz
// steps, Manila times, and the wording rule. Made-up numbers only.

const h = vi.hoisted(() => ({
   rpc: vi.fn(),
   configured: true
}));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => h.configured,
   getSupabaseBrowserClient: () => ({ rpc: h.rpc })
}));

const pace = await import('@/lib/pace');
const { usePace, isPaceKnown, PACE_QUERY_KEY } = await import('@/hooks/usePace');
const { PaceQuestCard, PaceResultCard } = await import('@/views/pace/PaceCards');

beforeEach(() => {
   h.rpc.mockReset();
   h.configured = true;
});

describe('my_pace answer → usable limit', () => {
   it('parses the server shape', () => {
      expect(pace.parsePace({ limit: 25, quest: { id: 'chomp3', kind: 'chomp', available: true, opens_at: null } })).toEqual({
         limit: 25,
         quest: { id: 'chomp3', kind: 'chomp', available: true, opensAt: null }
      });
      expect(pace.parsePace({ limit: '27', quest: null })).toEqual({ limit: 27, quest: null });
      // Unknown quest kinds and broken limits read as "no card" / "no cap", never as a 0 limit.
      expect(pace.parsePace({ limit: 0, quest: { id: 'x', kind: 'other' } })).toEqual({ limit: null, quest: null });
      expect(pace.parsePace({ limit: 'abc' })).toEqual({ limit: null, quest: null });
      expect(pace.parsePace(null)).toBeNull();
      expect(pace.parsePace('nope')).toBeNull();
   });

   it('min(today’s limit, paced limit); no answer = today’s limit', () => {
      expect(pace.capUsableLimit(35, 25)).toBe(25);
      expect(pace.capUsableLimit(20, 25)).toBe(20); // never raises
      expect(pace.capUsableLimit(35, null)).toBe(35);
      expect(pace.capUsableLimit(35, undefined)).toBe(35);
      expect(pace.capUsableLimit(35, Number.NaN)).toBe(35);
      expect(pace.capUsableLimit(35, 0)).toBe(35); // a broken 0 never empties the form
      expect(pace.capUsableLimit(0, 25)).toBe(0); // unverified stays 0
      expect(pace.isPaceCapping(35, 25)).toBe(true);
      expect(pace.isPaceCapping(25, 25)).toBe(false);
      expect(pace.isPaceCapping(35, null)).toBe(false);
   });

   it('the rpc is a plain call (POST), never a GET; failures fall back to null', async () => {
      h.rpc.mockResolvedValueOnce({ data: { limit: 25, quest: null }, error: null });
      await expect(pace.fetchMyPace()).resolves.toEqual({ limit: 25, quest: null });
      expect(h.rpc).toHaveBeenCalledWith('my_pace');
      expect(h.rpc.mock.calls[0]).toHaveLength(1);

      h.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_pace' } });
      await expect(pace.fetchMyPace()).resolves.toBeNull();
      h.rpc.mockRejectedValueOnce(new Error('network'));
      await expect(pace.fetchMyPace()).resolves.toBeNull();
      h.configured = false;
      await expect(pace.fetchMyPace()).resolves.toBeNull();
   });

   it('before the request form opens, my_pace is asked first and its answer sets what is free', async () => {
      const order: string[] = [];
      const refresh = vi.fn(async () => {
         order.push('my_pace');
         return { limit: 25, quest: null };
      });
      const result = await pace.availableAfterFreshPace(refresh, 35, 10);
      order.push('form max');
      expect(order).toEqual(['my_pace', 'form max']);
      expect(result.available).toBe(15);
      // Old database: today's numbers.
      await expect(pace.availableAfterFreshPace(async () => null, 35, 10)).resolves.toMatchObject({ available: 25 });
      await expect(pace.availableAfterFreshPace(() => Promise.reject(new Error('x')), 35, 40)).resolves.toMatchObject({ available: 0 });
   });
});

describe('usePace hook', () => {
   let container: HTMLDivElement;
   let root: Root;
   let client: QueryClient;
   let seen: Array<ReturnType<typeof usePace>> = [];
   const Probe = ({ enabled }: { enabled: boolean }) => {
      seen.push(usePace(enabled));
      return null;
   };
   const mount = async (enabled: boolean) => {
      await act(async () => {
         root.render(createElement(QueryClientProvider, { client }, createElement(Probe, { enabled })));
      });
      await act(async () => {
         await new Promise((r) => setTimeout(r, 0));
      });
   };
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      seen = [];
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   it('calls my_pace on mount; not known until a fresh read answers', async () => {
      h.rpc.mockResolvedValue({ data: { limit: 25, quest: null }, error: null });
      await mount(true);
      expect(h.rpc).toHaveBeenCalledWith('my_pace');
      expect(seen[0].known).toBe(false);
      expect(seen.at(-1)?.known).toBe(true);
      expect(seen.at(-1)?.pace).toEqual({ limit: 25, quest: null });
   });

   it('old database (function missing): known, no pace = today’s behaviour, no error', async () => {
      h.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
      await mount(true);
      expect(seen.at(-1)).toMatchObject({ known: true, pace: null });
   });

   it('cached answer from another screen is asked again on mount (never kept across a repayment)', async () => {
      client.setQueryData(PACE_QUERY_KEY, { limit: 35, quest: null });
      h.rpc.mockResolvedValue({ data: { limit: 25, quest: null }, error: null });
      await mount(true);
      expect(h.rpc).toHaveBeenCalledTimes(1);
      expect(seen.at(-1)?.pace?.limit).toBe(25);
   });

   it('off: no call, counts as known', async () => {
      await mount(false);
      expect(h.rpc).not.toHaveBeenCalled();
      expect(seen.at(-1)).toMatchObject({ known: true, pace: null });
      expect(isPaceKnown(true, false)).toBe(false);
      expect(isPaceKnown(false, false)).toBe(true);
   });

   it('refresh() asks the server again and resolves with the fresh answer', async () => {
      h.rpc.mockResolvedValue({ data: { limit: 25, quest: null }, error: null });
      await mount(true);
      h.rpc.mockResolvedValue({ data: { limit: 27, quest: null }, error: null });
      let fresh: unknown;
      await act(async () => {
         fresh = await seen.at(-1)?.refresh();
      });
      expect(fresh).toEqual({ limit: 27, quest: null });
      expect(h.rpc).toHaveBeenCalledTimes(2);
   });
});

describe('result card words', () => {
   const ok = (earned: number, limit: number) => ({ ok: true as const, earned, limit, nextOpensAt: null });
   it('English', () => {
      expect(pace.paceResultView(ok(2, 27), 'en', 27)).toEqual({
         title: 'You earned +$2. Your limit is now $27.',
         button: { kind: 'request', label: 'Request $27', amount: 27 }
      });
      // 0 earned: no Request, one OK back home.
      expect(pace.paceResultView(ok(0, 25), 'en', 25)).toEqual({ title: 'Done! Your limit is $25.', button: { kind: 'ok', label: 'OK' } });
      expect(pace.paceResultView({ ok: false, reason: 'wrong', right: 2 }, 'en')).toEqual({
         title: 'Not quite. Try again.',
         button: { kind: 'retry', label: 'Try again' }
      });
      expect(pace.paceResultView({ ok: false, reason: 'tries_used' }, 'en')).toEqual({ title: 'Try again tomorrow.', button: { kind: 'ok', label: 'OK' } });
   });
   it('Request asks for what is actually free; nothing free or not known = OK', () => {
      expect(pace.paceResultView(ok(2, 27), 'en', 12).button).toEqual({ kind: 'request', label: 'Request $12', amount: 12 });
      expect(pace.paceResultView(ok(2, 27), 'en', 40).button).toEqual({ kind: 'request', label: 'Request $27', amount: 27 });
      expect(pace.paceResultView(ok(2, 27), 'en', 0).button).toEqual({ kind: 'ok', label: 'OK' });
      expect(pace.paceResultView(ok(2, 27), 'en', null).button).toEqual({ kind: 'ok', label: 'OK' });
   });
   it('credit in use: the request trigger’s rule (open requests of the last 7 days + unpaid funded loans)', () => {
      const now = Date.parse('2026-12-10T00:00:00Z');
      expect(
         pace.creditInUseFrom(
            [
               { loan_amount: 10, loan_status: 'Requested', created_at: '2026-12-08T00:00:00Z' },
               { loan_amount: 15, loan_status: 'Requested', created_at: '2026-11-20T00:00:00Z' }, // expired
               { loan_amount: 20, loan_status: 'Lent', repayment_status: 'Pending' },
               { loan_amount: 25, loan_status: 'Lent', repayment_status: 'Paid' }
            ],
            now
         )
      ).toBe(30);
   });
   it('Filipino', () => {
      expect(pace.paceResultView(ok(2, 27), 'fil', 27).title).toBe('Kumita ka ng +$2. $27 na ang limit mo.');
      expect(pace.paceResultView(ok(2, 27), 'fil', 27).button.label).toBe('Mag-request ng $27');
      expect(pace.paceResultView({ ok: false, reason: 'wrong' }, 'fil').title).toBe('Hindi pa tama. Subukan ulit.');
   });
   it('parses the server answers', () => {
      expect(pace.parseCompleteResult({ ok: true, earned: 2, limit: 27, next_opens_at: '2026-12-03T07:00:00+00:00' })).toEqual({
         ok: true,
         earned: 2,
         limit: 27,
         nextOpensAt: '2026-12-03T07:00:00+00:00'
      });
      expect(pace.parseCompleteResult({ ok: false, reason: 'wrong', right: 2 })).toEqual({ ok: false, reason: 'wrong', right: 2 });
      expect(pace.parseCompleteResult({ ok: false, reason: 'something_new' })).toEqual({ ok: false, reason: 'error' });
      expect(pace.parseCompleteResult(null)).toEqual({ ok: false, reason: 'error' });
   });
   it('the request link carries the amount', () => {
      expect(pace.requestFormHref(27)).toBe('/request-board?applyLoan=1&amount=27');
   });
});

describe('quiz steps', () => {
   const questions = [
      { id: 1, question: 'Q1', options: ['a', 'b', 'c'] },
      { id: 2, question: 'Q2', options: ['a', 'b', 'c'] },
      { id: 3, question: 'Q3', options: ['a', 'b', 'c'] }
   ];
   it('one question per step, then sends all answers in order', () => {
      let s = pace.quizReducer(pace.QUIZ_INITIAL, { type: 'started', start: { ok: true, attempt: 'att', questions } });
      expect(s).toMatchObject({ step: 'question', index: 0 });
      s = pace.quizReducer(s, { type: 'pick', option: 2 });
      s = pace.quizReducer(s, { type: 'pick', option: 9 }); // not an option: ignored
      expect(s).toMatchObject({ step: 'question', index: 1, answers: [2] });
      s = pace.quizReducer(s, { type: 'back' });
      expect(s).toMatchObject({ index: 0, answers: [] });
      s = pace.quizReducer(s, { type: 'pick', option: 0 });
      s = pace.quizReducer(s, { type: 'pick', option: 1 });
      s = pace.quizReducer(s, { type: 'pick', option: 2 });
      expect(s).toEqual({ step: 'sending', attempt: 'att', questions, answers: [0, 1, 2] });
      s = pace.quizReducer(s, { type: 'answered', result: { ok: false, reason: 'wrong', right: 1 } });
      expect(s).toEqual({ step: 'result', result: { ok: false, reason: 'wrong', right: 1 } });
      expect(pace.quizReducer(s, { type: 'restart' })).toEqual(pace.QUIZ_INITIAL);
   });
   it('no quiz to start: straight to the result card', () => {
      expect(pace.quizReducer(pace.QUIZ_INITIAL, { type: 'started', start: { ok: false, reason: 'tries_used' } })).toEqual({
         step: 'result',
         result: { ok: false, reason: 'tries_used' }
      });
   });
   it('parses the start answer', () => {
      expect(pace.parseQuizStart({ ok: true, attempt: 'att', questions: [{ id: 1, question: 'Q', options: ['a', 'b', 'c'] }] })).toEqual({
         ok: true,
         attempt: 'att',
         questions: [{ id: 1, question: 'Q', options: ['a', 'b', 'c'] }]
      });
      expect(pace.parseQuizStart({ ok: false, reason: 'tries_used' })).toEqual({ ok: false, reason: 'tries_used' });
      expect(pace.parseQuizStart({ ok: true, attempt: 'att', questions: [{ question: 'Q', options: [] }] })).toEqual({ ok: false, reason: 'error' });
   });
});

describe('Manila time', () => {
   it('day and time in Manila (UTC+8), any input format the server sends', () => {
      expect(pace.formatManilaDayTime('2026-12-01T07:00:00+00:00')).toBe('Tue 3:00 PM');
      expect(pace.formatManilaDayTime('2026-12-01 07:00:00.123456+00')).toBe('Tue 3:00 PM');
      expect(pace.formatManilaDayTime('2026-12-01T16:30:00Z')).toBe('Wed 12:30 AM');
      expect(pace.formatManilaDayTime('2026-12-01T07:00:00+00:00', 'fil')).toBe('Martes 3:00 PM');
      expect(pace.formatManilaDayTime('nonsense')).toBeNull();
      expect(pace.formatManilaDayTime(null)).toBeNull();
   });
});

describe('cards', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });
   const render = (el: ReturnType<typeof createElement>) => act(() => root.render(el));

   it('quest open: title + one Start button; not open: when, no button; none: nothing', () => {
      render(createElement(PaceQuestCard, { quest: { id: 'quiz', kind: 'quiz', available: true, opensAt: null }, language: 'en' }));
      expect(container.textContent).toContain('Do one thing, earn a higher limit');
      expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Start']);
      render(
         createElement(PaceQuestCard, { quest: { id: 'chomp3', kind: 'chomp', available: false, opensAt: '2026-12-01T07:00:00+00:00' }, language: 'en' })
      );
      expect(container.textContent).toContain('Next one opens Tue 3:00 PM');
      expect(container.querySelectorAll('button')).toHaveLength(0);
      render(createElement(PaceQuestCard, { quest: null, language: 'en' }));
      expect(container.innerHTML).toBe('');
   });

   it('result card: one purple button, no gold, nothing red', () => {
      const onRequest = vi.fn();
      render(createElement(PaceResultCard, { result: { ok: true, earned: 2, limit: 27, nextOpensAt: null }, language: 'en', available: 27, onRequest }));
      const buttons = [...container.querySelectorAll('button')];
      expect(buttons.map((b) => b.textContent)).toEqual(['Request $27']);
      expect(buttons[0].className).toContain('bg-[#6b55f7]');
      expect(container.innerHTML).not.toMatch(/ffb703|ffce1b|red-|#f00|#e5484d/i);
      act(() => buttons[0].click());
      expect(onRequest).toHaveBeenCalledWith(27);
   });

   it('result card with 0 earned: one OK that goes home, no Request', () => {
      const onOk = vi.fn();
      const onRequest = vi.fn();
      render(createElement(PaceResultCard, { result: { ok: true, earned: 0, limit: 25, nextOpensAt: null }, language: 'en', available: 25, onOk, onRequest }));
      const buttons = [...container.querySelectorAll('button')];
      expect(buttons.map((b) => b.textContent)).toEqual(['OK']);
      act(() => buttons[0].click());
      expect(onOk).toHaveBeenCalled();
      expect(onRequest).not.toHaveBeenCalled();
   });
});

describe('wording rule (spec 6f): never limited / slowed / level / pace / fees / wallet / loan shark', () => {
   const banned = /\b(limited|slowed|level|pace|fees?|wallet)\b|loan shark/i;
   const strings = (value: unknown): string[] =>
      typeof value === 'string'
         ? [value]
         : typeof value === 'function'
           ? [String((value as (...a: unknown[]) => unknown)(7, 3))]
           : value && typeof value === 'object'
             ? Object.values(value).flatMap(strings)
             : [];

   it('every borrower string, English and Filipino', () => {
      const all = strings(pace.PACE_COPY);
      expect(all.length).toBeGreaterThan(30);
      for (const text of all) expect(text).not.toMatch(banned);
      for (const lang of ['en', 'fil'] as const) {
         for (const r of [
            { ok: true as const, earned: 2, limit: 27, nextOpensAt: null },
            { ok: true as const, earned: 0, limit: 25, nextOpensAt: null },
            { ok: false as const, reason: 'wrong' as const },
            { ok: false as const, reason: 'tries_used' as const },
            { ok: false as const, reason: 'not_available' as const },
            { ok: false as const, reason: 'error' as const }
         ]) {
            const view = pace.paceResultView(r, lang);
            expect(view.title).not.toMatch(banned);
            expect(view.button.label).not.toMatch(banned);
         }
      }
   });

   it('the twelve quiz questions in the migration', () => {
      const sql = readFileSync('supabase/migrations/20261129160000_pace_quiz_questions.sql', 'utf8');
      const values = sql.slice(sql.indexOf('from (values'), sql.indexOf(') q(question, options, correct)'));
      const rows = [...values.matchAll(/\('((?:[^']|'')+)',\s*'(\[.*?\])'::jsonb,\s*(\d)\)/gs)];
      expect(rows).toHaveLength(12);
      const corrects = rows.map((r) => Number(r[3]));
      expect([0, 1, 2].map((c) => corrects.filter((x) => x === c).length)).toEqual([4, 4, 4]);
      for (const r of rows) {
         const options = JSON.parse(r[2].replace(/''/g, "'")) as string[];
         expect(options).toHaveLength(3);
         expect(`${r[1]} ${options.join(' ')}`).not.toMatch(banned);
      }
   });
});

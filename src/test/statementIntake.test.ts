// Statement step × the income questions and the interviewer (spec 3.11 update):
//   1. a statement that shows money coming in IS the income proof (no separate proof card or ask; its figure is
//      the shown income, the lower of said and shown still applies); one that shows none: the proof is asked;
//   2. "I can't do any of these" at registration: the history is never asked again (not by the interviewer, not
//      by its help rounds);
//   3. the step comes at the proof card, BEFORE the interviewer, for every band — so its betting, other lenders
//      and income feed the interviewer's follow-ups (the band the interviewer never asks the history included).
// Pure engine parts (the same code the server replays) and IntakeFlow with the step stubbed.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import { type IntakeAnswers, type IntakeRead, type IntakeReads, proofRead, statementIncomeRead, visibleCards } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { emptyState, evidenceOf, nextQuestion } from '@/lib/intake/interview';
import { decide } from '@/lib/intake/interviewDecide';
import { whatWouldHelp } from '@/lib/intake/interviewHelp';
import { STATEMENT_NONE_READ } from '@/lib/statement/useStatementGate';

import { evidenceOf as serverEvidenceOf, nextQuestion as serverNextQuestion } from '../../supabase/functions/_shared/intakeInterview';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T = 'a'.repeat(32);
const G1 = `${T}/intake-gcash-1.png`;
const BASE: IntakeAnswers = { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6 }, band: 'u10' } as IntakeAnswers;
const gcashAnswer = { files: [{ path: G1, name: 'statement', mime: 'image/png', size: 1 }] };
const statementRead = (moneyIn: number, monthly: number | null, extra: Partial<IntakeRead> = {}): IntakeRead =>
   ({
      path: G1,
      status: 'read',
      readable: true,
      doc_type: 'gcash_history',
      monthly_php: monthly,
      period_days: 30,
      currency: 'PHP',
      warnings: [],
      statement: true,
      history: {
         lines: 40,
         from: '2026-11-01',
         to: '2026-11-30',
         span_days: 30,
         active_days: 20,
         longest_gap_days: 2,
         stops_early: false,
         missing: false,
         short: false,
         largest_in: moneyIn > 0 ? [{ php: 4000, date: '2026-11-15', text: 'Received from employer' }] : [],
         money_in: moneyIn,
         bet: {
            total: 0,
            shareOfIn: 0,
            days: 0,
            count: 0,
            names: [],
            patterns: { cashin_then_bet: 0, late_night: 0, after_loan: 0 },
            lenderOut: 0,
            lenders: [],
            hold: false,
            holdWhy: []
         }
      },
      ...extra
   }) as IntakeRead;

describe('1. a statement that shows income is the income proof', () => {
   const a: IntakeAnswers = { ...BASE, gcash: gcashAnswer } as IntakeAnswers;
   it('the team card calls it the statement, not the payslip (2026-12-03), on the phone and the server', async () => {
      const said: IntakeAnswers = { ...a, band: 'b25' } as IntakeAnswers;
      const reads: IntakeReads = { gcash: statementRead(8800, 8800) };
      const { evaluateIntake: serverEvaluate } = await import('../../supabase/functions/_shared/intakeEvaluate');
      for (const r of [evaluateIntake(said, reads), serverEvaluate(said, reads)]) {
         expect(r.flags.some((f) => f.startsWith('Said ₱25k+, statement showed'))).toBe(true);
         expect(r.flags.some((f) => /payslip showed/i.test(f))).toBe(false);
         expect(r.callLines.some((l) => l.startsWith('Your statement shows about'))).toBe(true);
      }
   });
   it('shows income: no proof card, its figure is the shown income, the interviewer never asks for a proof', () => {
      const reads: IntakeReads = { gcash: statementRead(8800, 8800) };
      expect(statementIncomeRead(a, reads)?.monthly_php).toBe(8800);
      expect(proofRead(a, reads)?.monthly_php).toBe(8800);
      expect(visibleCards(a, reads).map((c) => c.id)).not.toContain('proof');
      for (const [evOf, next] of [
         [evidenceOf, nextQuestion],
         [serverEvidenceOf, serverNextQuestion]
      ] as const) {
         const e = evOf(a, reads);
         expect(e).toMatchObject({ hasProof: true, readable: true, provenPhp: 8800, hasHistory: true });
         // Walk the interviewer: whatever it asks, it is never "send your income proof" nor the history again.
         const q = next(emptyState(), e);
         expect(!q.done && q.kind === 'photo' ? q.photo : null).not.toBe('proof');
         expect(!q.done && q.kind === 'photo' ? q.photo : null).not.toBe('history');
      }
      expect(whatWouldHelp(decide(emptyState(), evidenceOf(a, reads)), evidenceOf(a, reads)).map((x) => x.item)).not.toContain('proof');
      // The lower of said and shown: said ₱10–14k, shown ₱8,800 → the figure used is the shown one.
      const r = evaluateIntake({ ...a, band: 'b10' } as IntakeAnswers, reads);
      expect(r.shownPhp ?? null).toBe(8800);
   });
   it('shows no income (nothing coming in): the proof card stays, no proof evidence', () => {
      const reads: IntakeReads = { gcash: statementRead(0, null) };
      expect(statementIncomeRead(a, reads)).toBeUndefined();
      expect(visibleCards(a, reads).map((c) => c.id)).toContain('proof');
      expect(evidenceOf(a, reads)).toMatchObject({ hasProof: false, provenPhp: null, hasHistory: true });
   });
   it('a GCash read that did not come from the statement step changes nothing (switch off = as before)', () => {
      const reads: IntakeReads = { gcash: statementRead(8800, 8800, { statement: undefined }) };
      expect(visibleCards(a, reads).map((c) => c.id)).toContain('proof');
      expect(evidenceOf(a, reads).hasProof).toBe(false);
      expect(proofRead(a, reads)).toBeUndefined();
   });
});

describe('1b. payday pay, and a statement figure that does not add up (2026-12-04)', () => {
   // Said ₱25k+, paid on the 15th and 30th; ~₱45k came in over 31 days. Made-up figures.
   const a: IntakeAnswers = { ...BASE, band: 'b25', payday: 'd1530', gcash: gcashAnswer } as IntakeAnswers;
   const busy = (monthly: number, extra: Partial<IntakeRead> = {}) =>
      statementRead(45_000, monthly, { history: { ...statementRead(45_000, monthly).history!, span_days: 31 }, ...extra });
   const both = async () => {
      const server = await import('../../supabase/functions/_shared/intakeCards');
      const serverEval = await import('../../supabase/functions/_shared/intakeEvaluate');
      return [
         { statementIncomeRead, visibleCards, evaluateIntake, statementShownPhp: (await import('@/lib/intake/cards')).statementShownPhp },
         { statementIncomeRead: server.statementIncomeRead, visibleCards: server.visibleCards, evaluateIntake: serverEval.evaluateIntake, statementShownPhp: server.statementShownPhp }
      ];
   };

   it('the deposits on their paydays are the figure, not all the money in', async () => {
      const reads: IntakeReads = { gcash: busy(45_000, { pay_source: 'money_in', payday_php: { d1530: 25_300, end: 8_500 } }) };
      for (const x of await both()) {
         expect(x.statementIncomeRead(a, reads)?.monthly_php).toBe(25_300);
         // Paid at month end: ₱8,500 then, against ₱44k in and ₱25k+ said, doesn't add up (set aside, see below).
         expect(x.statementIncomeRead({ ...a, payday: 'end' } as IntakeAnswers, reads)).toBeUndefined();
         expect(x.statementIncomeRead({ ...a, band: 'b14', payday: 'end' } as IntakeAnswers, reads)?.monthly_php).toBe(8_500);
         // Paid weekly: no payday figure, the read's own.
         expect(x.statementIncomeRead({ ...a, payday: 'week' } as IntakeAnswers, reads)?.monthly_php).toBe(45_000);
         const r = x.evaluateIntake(a, reads);
         expect([r.shownPhp, r.group]).toEqual([25_300, 'g4']);
      }
   });

   it('a real pay line found in the rows still counts when it is more than the payday deposits', async () => {
      const reads: IntakeReads = { gcash: busy(20_000, { pay_source: 'pay_line', payday_php: { d1530: 12_000 } }) };
      for (const x of await both()) expect(x.statementIncomeRead(a, reads)?.monthly_php).toBe(20_000);
   });

   it("a tiny figure beside ₱45k coming in is set aside: proof card asked, never tier 1, the team told why", async () => {
      // A read from before the payday figures (no payday_php): ₱1,170 shown.
      const reads: IntakeReads = { gcash: busy(1_170) };
      for (const x of await both()) {
         expect(x.statementIncomeRead(a, reads)).toBeUndefined();
         expect(x.visibleCards(a, reads).map((c) => c.id)).toContain('proof');
         const r = x.evaluateIntake(a, reads);
         expect(r.shownPhp ?? null).toBeNull();
         expect(r.tier).toBe('b10');
         expect(r.group).toBe('g2');
         expect(r.holds).toContain('incomplete');
         expect(r.flags.some((f) => f.startsWith("Statement figure doesn't add up: ₱1,170 a month, but ₱44,129 came in"))).toBe(true);
         expect(r.flags).not.toContain('Proof could not be read');
         // The statement is still their history (kept in the answers, not dropped).
         expect(x.visibleCards(a, reads).map((c) => c.id)).toContain('gcash');
      }
   });

   it('not set aside when they said about what it shows, or when little comes in', async () => {
      for (const x of await both()) {
         // Said ₱10–14k (₱10,000 is under 2x ₱6,000): the figure stands, lowered to what is shown as always.
         const low = { ...a, band: 'b10' } as IntakeAnswers;
         expect(x.statementIncomeRead(low, { gcash: busy(6_000) })?.monthly_php).toBe(6_000);
         // Under ₱10k a month coming in: nothing to compare with.
         expect(x.statementIncomeRead(a, { gcash: statementRead(8_000, 1_000) })?.monthly_php).toBe(1_000);
      }
   });
});

describe('1c. a statement too thin to be the income proof (2026-12-13)', () => {
   // Said ₱14–20k, paid daily. Made-up figures: two days of money in, read a month after they end.
   const a: IntakeAnswers = { ...BASE, band: 'b14', payday: 'day', gcash: gcashAnswer } as IntakeAnswers;
   const twoDays = (extra: Partial<IntakeRead> = {}) =>
      statementRead(36_000, 36_000, {
         history: { ...statementRead(36_000, 36_000).history!, from: '2026-11-14', to: '2026-11-15', span_days: 2, active_days: 2, short: true, stops_early: true },
         ...extra
      });
   const both = async () => {
      const server = await import('../../supabase/functions/_shared/intakeCards');
      const serverEval = await import('../../supabase/functions/_shared/intakeEvaluate');
      return [
         { statementIncomeRead, visibleCards, evaluateIntake },
         { statementIncomeRead: server.statementIncomeRead, visibleCards: server.visibleCards, evaluateIntake: serverEval.evaluateIntake }
      ];
   };

   it('two days of history: not the proof, the proof card is asked, the team is told why, no "said vs showed" built on it', async () => {
      const reads: IntakeReads = { gcash: twoDays({ thin: { why: 'short', days: 2 } }) };
      for (const x of await both()) {
         expect(x.statementIncomeRead(a, reads)).toBeUndefined();
         expect(x.visibleCards(a, reads).map((c) => c.id)).toContain('proof');
         const r = x.evaluateIntake(a, reads);
         expect(r.shownPhp ?? null).toBeNull();
         expect(r.flags).toContain('Statement covers only 2 days (₱36,000 came in): not a month, not counted as income proof');
         expect(r.flags.some((f) => f.startsWith('Said ₱14–20k'))).toBe(false);
         expect(r.flags).not.toContain('Proof could not be read');
         expect(r.callLines.some((l) => l.includes('a month, not'))).toBe(false);
         // Still their history.
         expect(x.visibleCards(a, reads).map((c) => c.id)).toContain('gcash');
      }
      expect(evidenceOf(a, reads)).toMatchObject({ hasProof: false, provenPhp: null, hasHistory: true });
   });
   it('thin statement, then a real payslip: the payslip is the proof and the statement is still their history (betting hold kept)', async () => {
      const P1 = `${T}/intake-proof-1.png`;
      const withProof = { ...a, proof: { files: [{ path: P1, name: 'payslip', mime: 'image/png', size: 1 }] } } as IntakeAnswers;
      const thin = twoDays({ thin: { why: 'short', days: 2 } });
      const betting = { ...thin, history: { ...thin.history!, bet: { ...thin.history!.bet, total: 9_000, count: 12, days: 2, names: ['BingoPlus'], hold: true, holdWhy: ['betting on many days'] } } } as IntakeRead;
      const proof = { path: P1, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 15_000, period_days: 30, currency: 'PHP', warnings: [] } as IntakeRead;
      for (const x of await both()) {
         const reads: IntakeReads = { gcash: betting, proof };
         expect(x.visibleCards(withProof, reads).map((c) => c.id)).toContain('gcash');
         const r = x.evaluateIntake(withProof, reads);
         expect(r.shownPhp).toBe(15_000);
         expect(r.flags.some((f) => f.startsWith('Statement covers only'))).toBe(false);
         // The same history without the thin stamp holds for the same reasons: nothing is lost by the stamp.
         const plain = x.evaluateIntake(withProof, { gcash: { ...betting, thin: undefined }, proof });
         expect(r.holds).toEqual(plain.holds);
         expect(r.holds.length).toBeGreaterThan(0);
      }
   });
   it('a history that ended weeks before it was sent: not the proof, said so', async () => {
      const reads: IntakeReads = { gcash: statementRead(18_000, 18_000, { thin: { why: 'old', days: 28 } }) };
      for (const x of await both()) {
         expect(x.statementIncomeRead(a, reads)).toBeUndefined();
         expect(x.evaluateIntake(a, reads).flags).toContain('Statement ends 28 days before it was sent: too old, not counted as income proof');
      }
   });
   it('a read from before the rule (no stamp) is unchanged, and a full month is still the proof', async () => {
      for (const x of await both()) {
         expect(x.statementIncomeRead(a, { gcash: twoDays() })?.monthly_php).toBe(36_000);
         expect(x.statementIncomeRead(a, { gcash: statementRead(18_000, 18_000) })?.monthly_php).toBe(18_000);
      }
   });
   it('payments between midnight and 6 AM with no name: one question for the call, never a flag or a hold', async () => {
      const base = statementRead(18_000, 18_000);
      const reads: IntakeReads = { gcash: { ...base, history: { ...base.history!, night_pays: { count: 9, total: 7_200, nights: 2 } } } };
      const plain = { gcash: base };
      for (const x of await both()) {
         const r = x.evaluateIntake(a, reads);
         expect(r.callLines).toContain('Your history shows 9 payments between midnight and 6 AM (₱7,200) — what are they for?');
         expect(r.flags).toEqual(x.evaluateIntake(a, plain).flags);
         expect(r.holds).toEqual(x.evaluateIntake(a, plain).holds);
      }
   });
});

describe('2. no statement at registration: the history is never asked again', () => {
   it('the interviewer and its help rounds skip the history once it is with a person', () => {
      const P = `${T}/intake-proof-1.jpg`;
      const a: IntakeAnswers = {
         ...BASE,
         proof: { files: [{ path: P, name: 'p.jpg', mime: 'image/jpeg', size: 1 }] },
         gcash: { files: [], skipped: true }
      } as IntakeAnswers;
      const proof = {
         path: P,
         status: 'read',
         readable: true,
         doc_type: 'payslip',
         monthly_php: 7500,
         period_days: 30,
         currency: 'PHP',
         warnings: []
      } as IntakeRead;
      const before = nextQuestion(emptyState(), evidenceOf(a, { proof }));
      expect(!before.done && before.kind === 'photo' ? before.photo : null).toBe('history');
      const reads: IntakeReads = { proof, gcash: STATEMENT_NONE_READ };
      for (const [evOf, next] of [
         [evidenceOf, nextQuestion],
         [serverEvidenceOf, serverNextQuestion]
      ] as const) {
         const e = evOf(a, reads);
         expect(e.historyToPerson).toBe(true);
         const q = next(emptyState(), e);
         expect(!q.done && q.kind === 'photo' ? q.photo : null).not.toBe('history');
      }
      const e = evidenceOf(a, reads);
      expect(whatWouldHelp(decide(emptyState(), e), e).map((x) => x.item)).not.toContain('history');
      const plain = evidenceOf(a, { proof });
      expect(whatWouldHelp(decide(emptyState(), plain), plain).map((x) => x.item)).toContain('history');
   });
});

// ── IntakeFlow with the step stubbed: where it comes, what it hands on ──
const step = vi.hoisted(() => ({ result: null as unknown, mounted: 0 }));
const seenByInterview = vi.hoisted(() => ({ answers: null as unknown, reads: null as unknown }));
vi.mock('@/components/statement/StatementStep', () => ({
   default: ({ onDone }: { onDone: (r: unknown) => void }) => {
      step.mounted++;
      return h('button', { 'data-testid': 'stub-statement', onClick: () => onDone(step.result) }, 'statement');
   }
}));
vi.mock('@/app/screen/intake/InterviewFlow', () => ({
   default: ({ answers, reads }: { answers: unknown; reads: unknown }) => {
      seenByInterview.answers = answers;
      seenByInterview.reads = reads;
      return h('div', { 'data-testid': 'stub-interview' }, 'interview');
   }
}));
const files = vi.hoisted(() => ({ saveIntakeCard: vi.fn(), uploadIntakeFiles: vi.fn(), readIntakeCard: vi.fn() }));
vi.mock('@/lib/intake/api', () => ({ ...files, READ_TIMEOUT_MS: 20_000 }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
const gate = vi.hoisted(() => ({
   state: {
      required: true,
      stale: true,
      last_at: null,
      reason: 'never',
      source_hint: null,
      min_days: 28,
      refresh_days: 30,
      open_id: null,
      test: false
   } as unknown
}));
vi.mock('@/lib/statement/api', () => ({ fetchStatementState: vi.fn(async () => gate.state), fetchProofStatus: vi.fn(async () => null) }));

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => act(async () => root.render(el));
const settle = async (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   step.mounted = 0;
   seenByInterview.answers = null;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});
/** Every card before the proof answered (invented). */
const UP_TO_PROOF = (band: string): IntakeAnswers =>
   ({
      work: 'job',
      payday: 'd1530',
      wait: 'days',
      worktime: { type: 'full', days: 6 },
      band,
      side: { has: 'no' }
   }) as unknown as IntakeAnswers;

describe('3. the step comes at the proof card, before the interviewer, for every band', () => {
   it('a band the interviewer never asks the history of (₱20–25k): the step replaces the proof card and its read reaches the interview', async () => {
      const read = statementRead(22_000, 22_000, {
         history: {
            ...statementRead(22_000, 22_000).history!,
            bet: { ...statementRead(1, 1).history!.bet, total: 3200, days: 9, names: ['BingoPlus'], hold: true }
         }
      });
      step.result = { status: 'complete', statementId: 's', paths: [G1], intakeRead: read };
      await mount(
         h(IntakeFlow, {
            token: T,
            boot: { answers: UP_TO_PROOF('b20') as IntakeAnswers, reads: {} },
            locale: 'en',
            interview: true,
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         })
      );
      await settle();
      expect(container.querySelector('[data-testid=stub-statement]')).not.toBeNull();
      expect(container.textContent).not.toContain('payslip');
      await act(async () => (container.querySelector('[data-testid=stub-statement]') as HTMLElement).click());
      await settle();
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'gcash', { files: [expect.objectContaining({ path: G1 })] });
      // The proof card is skipped (the statement is the proof); the questions go on after it.
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(container.textContent).not.toContain('Show your payslips');
      expect(container.textContent?.length).toBeGreaterThan(10);
      expect(step.mounted).toBe(1);
      // Its betting reaches the interviewer's evidence, so it drives the betting follow-up.
      const e = evidenceOf({ ...UP_TO_PROOF('b20'), gcash: gcashAnswer } as IntakeAnswers, { gcash: read } as IntakeReads);
      expect(e.provenPhp).toBe(22_000);
      expect(e.bet?.total).toBe(3200);
   });
   it('statement with no income → the proof card is still asked next', async () => {
      step.result = { status: 'partial', statementId: 's', paths: [G1], intakeRead: statementRead(0, null) };
      await mount(
         h(IntakeFlow, {
            token: T,
            boot: { answers: UP_TO_PROOF('u10') as IntakeAnswers, reads: {} },
            locale: 'en',
            interview: true,
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         })
      );
      await settle();
      await act(async () => (container.querySelector('[data-testid=stub-statement]') as HTMLElement).click());
      await settle();
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(container.textContent).toContain('Show your payslips');
   });
   it('"I can\'t do any of these": the GCash card is answered for a person and marked; never shown again', async () => {
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      await mount(
         h(IntakeFlow, {
            token: T,
            boot: { answers: UP_TO_PROOF('u10') as IntakeAnswers, reads: {} },
            locale: 'en',
            interview: true,
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         })
      );
      await settle();
      await act(async () => (container.querySelector('[data-testid=stub-statement]') as HTMLElement).click());
      await settle();
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'gcash', { files: [], skipped: true });
      expect(step.mounted).toBe(1);
   });
   it('switch off: the proof card as before, no step', async () => {
      gate.state = {
         required: false,
         stale: false,
         last_at: null,
         reason: null,
         source_hint: null,
         min_days: 28,
         refresh_days: 30,
         open_id: null,
         test: false
      };
      await mount(
         h(IntakeFlow, {
            token: T,
            boot: { answers: UP_TO_PROOF('b20') as IntakeAnswers, reads: {} },
            locale: 'en',
            interview: true,
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         })
      );
      await settle();
      expect(step.mounted).toBe(0);
      expect(container.textContent).toContain('Show your payslips');
   });
});

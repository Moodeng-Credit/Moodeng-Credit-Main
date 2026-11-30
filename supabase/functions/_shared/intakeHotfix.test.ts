// Hotfix 2026-12-01, the server's copies (vitest runs the full matrix: src/test/intakeHotfix.test.ts):
//   1. a statement given at the proof card counts as the proof with history_all off (was held "incomplete");
//   2. a photo sent at an interview photo question replays against that question (was skipped → a person);
//   3. a refused camera saved as the failed recording, then the words: both replay, the words count.
// Every fixture is made up.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import type { IntakeAnswers, IntakeRead, IntakeReads } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { applyAnswer, beforePhotos, evidenceOf, nextQuestion, seedState } from './intakeInterview.ts';
import { type Loaded, replay, type StepRow } from './intakeInterviewServer.ts';

const TOKEN = 'c'.repeat(32);
const file = (card: string) => ({ files: [{ path: `${TOKEN}/intake-${card}-1.png`, name: 'x.png', mime: 'image/png', size: 1 }] });
const history = (monthly: number, statement: boolean): IntakeRead => ({
   path: `${TOKEN}/intake-gcash-1.png`,
   status: 'read',
   readable: true,
   doc_type: 'gcash_history',
   monthly_php: monthly,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...(statement ? { statement: true as const } : {}),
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
      largest_in: [{ php: 8000, date: '2026-11-15', text: 'Received' }],
      money_in: monthly,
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
   }
});
const BASE: IntakeAnswers = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b14',
   side: { has: 'no', from: [], amount: null },
   debts: { has: 'no', who: [], monthly: null, late: null },
   purpose: { v: 'food' },
   payback: 'payday'
};
const row = (i: number, qid: string, kind: string, raw: string | null, option: string | null): StepRow => ({
   channel: 'app',
   seq: i,
   qid,
   kind,
   fact: null,
   raw,
   option_id: option,
   ms: null,
   video_path: null,
   retakes: null,
   server: null,
   created_at: new Date(Date.UTC(2026, 11, 1, 15, 0, i)).toISOString()
});
const loaded = (answers: IntakeAnswers, reads: IntakeReads, steps: StepRow[]): Loaded => ({
   ps: {
      id: 'p',
      user_id: 'u',
      token: TOKEN,
      status: 'open',
      name: 'Test Applicant',
      team_decision: null,
      intake_flow: true,
      answers,
      reads
   },
   iv: null,
   steps,
   contact: null,
   extra: {}
});

Deno.test('hotfix 1: statement at the proof card, ₱14–20k, history_all off: the proof, not held', () => {
   const r = evaluateIntake({ ...BASE, gcash: file('gcash') }, { gcash: history(17_000, true) });
   assert(!r.holds.includes('incomplete'), r.holds.join(','));
   assert(!r.holds.includes('no_read'), r.holds.join(','));
   assertEquals(r.shownPhp, 17_000);
});

Deno.test('hotfix 2: a history photo at photo:history replays against it (no skipped step)', () => {
   const cards: IntakeAnswers = { ...BASE, proof: file('proof') };
   const cardReads: IntakeReads = {
      proof: { ...history(17_000, false), path: `${TOKEN}/intake-proof-1.png`, doc_type: 'payslip', history: undefined }
   };
   const ev = evidenceOf(cards, cardReads);
   const q = nextQuestion(seedState(cards, ev), ev, 'en');
   assertEquals(q.done ? null : q.id, 'photo:history');
   // Final answers hold the photo (saved as the GCash card's answer).
   const r = replay(
      loaded({ ...cards, gcash: file('gcash') }, { ...cardReads, gcash: history(17_000, false) }, [
         row(1, 'photo:history', 'photo', null, 'photo_read')
      ])
   );
   assertEquals(r.skipped, 0);
   assert(r.state.photoAsked.includes('history'));
   assert(r.ev.hasHistory);
   // Before the step the GCash card is taken out; the other cards stay.
   const b = beforePhotos({ ...cards, gcash: file('gcash') }, { ...cardReads, gcash: history(1, false) }, ['photo:history']);
   assertEquals(b.answers, cards);
   assertEquals(b.reads, cardReads);
});

Deno.test('hotfix 3: refusal saved as the failed recording, then the words: both replay, the words count', () => {
   const cards: IntakeAnswers = { ...BASE, band: 'u10', proof: file('proof'), bill: file('bill'), gcash: file('gcash') };
   const reads: IntakeReads = {
      proof: { ...history(8000, false), path: `${TOKEN}/intake-proof-1.png`, doc_type: 'payslip', history: undefined },
      gcash: history(8000, false)
   };
   const ev = evidenceOf(cards, reads);
   const q = nextQuestion(seedState(cards, ev), ev, 'en');
   assert(!q.done && q.kind === 'video' && !q.allowType);
   const text = 'Nagtitinda ako ng pagkain, 8000 kada buwan';
   const r = replay(loaded(cards, reads, [row(1, q.id, 'video', null, null), row(2, q.id, 'video', text, null)]));
   assertEquals(r.skipped, 0);
   assertEquals(r.state.last?.typedFallback, true);
   assertEquals(r.state.last?.raw, text);
   // The phone applies the same: '' (the server's rebuild of a step with nothing in it), then the words.
   let s = seedState(cards, ev);
   s = applyAnswer(s, ev, { kind: 'text', text: '' });
   s = applyAnswer(s, ev, { kind: 'text', text });
   assertEquals(s, r.state);
});

Deno.test('found while walking: a recent payslip in their own name — the server asks the same questions as the phone', () => {
   // ₱20–25k (no "people" card), a clean payslip in the account's name. The phone has no account name, so it
   // asks "is this proof yours?" and then the household; the server used to skip the first → step dropped → a person.
   const cards: IntakeAnswers = { ...BASE, band: 'b20', side: undefined, proof: file('proof') };
   const reads: IntakeReads = {
      proof: {
         ...history(22_500, false),
         path: `${TOKEN}/intake-proof-1.png`,
         doc_type: 'payslip',
         history: undefined,
         holder_name: 'Test Applicant',
         age_months: 0
      }
   };
   const phoneEv = evidenceOf(cards, reads);
   let s = seedState(cards, phoneEv);
   const steps: StepRow[] = [];
   for (let i = 1; i <= 12; i += 1) {
      const q = nextQuestion(s, phoneEv, 'en');
      if (q.done) break;
      steps.push(row(i, q.id, q.kind, null, q.options[0].id));
      s = applyAnswer(s, phoneEv, { kind: 'option', id: q.options[0].id });
   }
   assertEquals(
      steps.map((x) => x.qid),
      ['fact:proof_own', 'fact:household']
   );
   const l = { ...loaded(cards, reads, steps), extra: { accountName: 'Test Applicant', desperation: {} } };
   const r = replay(l);
   assertEquals(r.skipped, 0);
   assertEquals(r.state, s);
   // The decision still compares the names (the proof is theirs and recent).
   assertEquals(r.decideEv.own, true);
});

// Hotfix 2026-12-01 (registration live for everyone with the switches as they are tonight: intake on,
// interview on, history_all OFF, statement_required test):
//   1. a statement given at the proof card that shows income is the income proof whatever history_all says
//      (it was dropped above the lowest band, so the proof card came back unanswered and the evaluator held them);
//   2. a photo sent at an interview photo question is logged against THAT question on the phone, and the
//      server's replay (and the phone's own resume) matches it — no skipped step, no "a person reads the steps";
//   3. a refused camera, then a typed answer: the first typed answer counts (it was lost and had to be typed twice).
// Both copies (phone and server) are run. Every fixture is made up.
import { describe, expect, it } from 'vitest';

import * as appCards from '@/lib/intake/cards';
import * as appEval from '@/lib/intake/evaluate';
import * as I from '@/lib/intake/interview';
import type { IntakeAnswers, IntakeRead, IntakeReads, UploadValue } from '@/lib/intake/cards';
import type { InterviewState, Question, RawAnswer } from '@/lib/intake/interview';
import { NOT_RECORDED, phoneSteps, resumeState, type SavedStep } from '@/lib/intake/interviewUi';
import { STATEMENT_NONE_READ } from '@/lib/statement/useStatementGate';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';
import * as S from '../../supabase/functions/_shared/intakeInterview';
import { decide as srvDecide } from '../../supabase/functions/_shared/intakeInterviewDecide';
import { type Loaded, replay, type StepRow } from '../../supabase/functions/_shared/intakeInterviewServer';

const COPIES = [
   ['phone', appCards, appEval],
   ['server', srvCards, srvEval]
] as const;

const TOKEN = 'b'.repeat(32);
const up = (card: string, n = 1): UploadValue => ({
   files: Array.from({ length: n }, (_, i) => ({ path: `${TOKEN}/intake-${card}-${i + 1}.png`, name: 'x.png', mime: 'image/png', size: 1 }))
});
const NOBET = {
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
};
/** The statement step's read of a 30-day history (statement: true), showing `monthly` coming in. */
export const statementRead = (monthly: number): IntakeRead => ({
   path: `${TOKEN}/intake-gcash-1.png`,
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
      largest_in: [{ php: Math.round(monthly / 2), date: '2026-11-15', text: 'Received from employer' }],
      money_in: monthly,
      bet: NOBET
   }
});
export const payslipRead = (monthly: number): IntakeRead => ({
   path: `${TOKEN}/intake-proof-1.png`,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: monthly,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   // A clean, recent payslip in their own name (the account is "Test Applicant").
   holder_name: 'Test Applicant',
   age_months: 0
});

/** Answers for every card a job applicant in this band sees (proof / bill / gcash left to the caller). */
export const jobAnswers = (band: appCards.BandId): IntakeAnswers => ({
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band,
   ...(band === 'u10' || band === 'b10' || band === 'b14' ? { side: { has: 'no', from: [], amount: null } } : {}),
   rent: { mode: 'none', amount: null },
   bills: { none: false, amount: 1500 },
   late: { v: 'no', amount: null },
   debts: { has: 'no', who: [], monthly: null, late: null },
   people: 'few',
   purpose: { v: 'food' },
   payback: 'payday',
   backup: 'wait'
});
const MID: Record<appCards.BandId, number> = { u10: 8_000, b10: 12_000, b14: 17_000, b20: 22_500, b25: 30_000 };
const OFF: IntakeReads = {}; // history_all off: no rules stamped
const ON: IntakeReads = { rules: { history30: true } };

describe('1. a statement given at the proof card counts as the proof whatever history_all says', () => {
   for (const [copy, cards, ev] of COPIES) {
      for (const band of appCards.BAND_IDS) {
         for (const [sw, rules] of [
            ['off', OFF],
            ['on', ON]
         ] as const) {
            it(`${copy}: band ${band}, history_all ${sw}: not held as incomplete, the statement is the proof`, () => {
               const a: IntakeAnswers = { ...jobAnswers(band), gcash: up('gcash'), bill: up('bill') };
               const reads: IntakeReads = { ...rules, gcash: statementRead(MID[band]) };
               // The phone never shows the proof card (the statement stands in for it).
               expect(cards.visibleCards(a, reads).map((c) => c.id)).not.toContain('proof');
               // Filtering to the visible answers keeps the statement (idempotent), so nothing reopens.
               const vis = cards.visibleAnswers(a, reads);
               expect(cards.visibleAnswers(vis, reads)).toEqual(vis);
               expect(cards.firstOpenCard(vis, reads)?.id ?? null).toBe(cards.firstOpenCard(a, reads)?.id ?? null);
               const r = ev.evaluateIntake(a, reads);
               expect(r.holds).not.toContain('incomplete');
               expect(r.holds).not.toContain('no_read');
               expect(r.shownPhp).toBe(MID[band]);
               expect(r.shown).toBe(band);
            });
            it(`${copy}: band ${band}, history_all ${sw}: a payslip AND a statement (lower): the payslip stays the proof, nothing held for it`, () => {
               const a: IntakeAnswers = { ...jobAnswers(band), proof: up('proof'), gcash: up('gcash'), bill: up('bill') };
               const reads: IntakeReads = { ...rules, proof: payslipRead(MID[band]), gcash: statementRead(Math.round(MID[band] / 3)) };
               expect(cards.visibleCards(a, reads).map((c) => c.id)).toContain('proof');
               const r = ev.evaluateIntake(a, reads);
               expect(r.holds).not.toContain('incomplete');
               expect(r.holds).not.toContain('no_read');
               expect(r.holds).not.toContain('unproven');
               expect(r.shownPhp).toBe(MID[band]);
            });
            it(`${copy}: band ${band}, history_all ${sw}: an unreadable payslip AND a statement: the statement is the proof`, () => {
               const a: IntakeAnswers = { ...jobAnswers(band), proof: up('proof'), gcash: up('gcash'), bill: up('bill') };
               const reads: IntakeReads = {
                  ...rules,
                  proof: { ...payslipRead(0), status: 'unreadable', readable: false, monthly_php: null },
                  gcash: statementRead(MID[band])
               };
               const r = ev.evaluateIntake(a, reads);
               expect(r.holds).not.toContain('incomplete');
               expect(r.holds).not.toContain('no_read');
               expect(r.shownPhp).toBe(MID[band]);
            });
         }
      }
      it(`${copy}: money from family, statement at the proof card: kept as the proof`, () => {
         const a: IntakeAnswers = {
            work: 'family',
            famwho: 'children',
            famoften: 'month',
            famwhen: 'start',
            band: 'b10',
            rent: { mode: 'none', amount: null },
            bills: { none: false, amount: 1000 },
            late: { v: 'no', amount: null },
            debts: { has: 'no', who: [], monthly: null, late: null },
            bill: up('bill'),
            people: 'few',
            purpose: { v: 'food' },
            payback: 'payday',
            backup: 'wait',
            gcash: up('gcash')
         };
         const r = ev.evaluateIntake(a, { gcash: statementRead(12_000) });
         expect(r.holds).not.toContain('incomplete');
         expect(r.holds).not.toContain('no_read');
         expect(r.shownPhp).toBe(12_000);
      });
      it(`${copy}: a statement that shows no income does not stand in: the proof card is asked (unchanged)`, () => {
         const a: IntakeAnswers = { ...jobAnswers('b14'), gcash: up('gcash') };
         const none = {
            ...statementRead(17_000),
            monthly_php: null,
            history: { ...statementRead(1).history!, money_in: 0, largest_in: [] }
         };
         expect(cards.firstOpenCard(a, { gcash: none })?.id).toBe('proof');
      });
   }
});

// ── 2 and 3: the interview, walked the way InterviewFlow does it, then replayed by the server and resumed ──
type Ask = Extract<Question, { done: false }>;
/** What a sitting does at a photo question: 'photo' = sends one (read), 'none' = "I don't have one", 'stmt_none' = the statement step's "I can't". */
type PhotoMove = 'photo' | 'none' | 'stmt_none';
type Walk = {
   state: InterviewState;
   answers: IntakeAnswers;
   reads: IntakeReads;
   steps: StepRow[];
   asked: string[];
};
const at = (i: number) => new Date(Date.UTC(2026, 11, 1, 15, 0, i)).toISOString();
/** The reads a photo sent in the interview gets (the same reader as the cards). */
const photoRead = (qid: string, band: appCards.BandId): { card: 'gcash' | 'bill' | 'proof'; read: IntakeRead } | null => {
   if (qid === 'photo:history') return { card: 'gcash', read: { ...statementRead(MID[band]), statement: undefined } };
   if (qid === 'photo:bill')
      return {
         card: 'bill',
         read: {
            ...payslipRead(0),
            path: `${TOKEN}/intake-bill-1.png`,
            doc_type: 'bill',
            monthly_php: null,
            amount_due: 900,
            months_late: 0
         }
      };
   if (qid === 'photo:proof') return { card: 'proof', read: payslipRead(MID[band]) };
   return null;
};
/**
 * One sitting on the phone, exactly as InterviewFlow.answer applies it (phoneSteps, the question's own
 * evidence, the photo's evidence after it): every fact by its first button, every video by "camera refused,
 * typed instead", every photo question by `move`.
 */
const walk = (
   answers: IntakeAnswers,
   reads: IntakeReads,
   band: appCards.BandId,
   move: (qid: string) => PhotoMove,
   statementAsProof = false,
   old = false
): Walk => {
   let a = answers;
   let r = reads;
   let ev = I.evidenceOf(a, r);
   let state = I.seedState(a, ev);
   const steps: StepRow[] = [];
   const asked: string[] = [];
   for (let n = 0; n < 30; n += 1) {
      const q = I.nextQuestion(state, ev, 'en');
      if (q.done) break;
      asked.push(q.id);
      let raw: RawAnswer;
      let after = ev;
      if (q.kind === 'photo') {
         const m = move(q.id);
         const got = photoRead(q.id, band);
         if (m === 'photo' && got) {
            const read = statementAsProof && got.card === 'gcash' ? statementRead(MID[band]) : got.read;
            a = { ...a, [got.card]: { files: [{ path: read.path, name: 'x', mime: 'image/png', size: 1 }] } };
            r = { ...r, [got.card]: read };
            raw = { kind: 'photo', ok: true };
         } else if (m === 'stmt_none' && q.id === 'photo:history') {
            r = { ...r, gcash: STATEMENT_NONE_READ };
            raw = { kind: 'option', id: 'none' };
         } else raw = { kind: 'option', id: 'none' };
         after = I.evidenceOf(a, r);
      } else if (q.kind === 'video') raw = { kind: 'text', text: 'Nagtitinda ako ng pagkain, 8000 kada buwan, kinsenas at katapusan' };
      else if (q.kind === 'unit') raw = { kind: 'option', id: 'month' };
      else raw = { kind: 'option', id: q.options[0].id };
      for (const s of phoneSteps(state, ev, q, raw, null)) {
         steps.push({
            channel: 'app',
            seq: state.asked + 1,
            qid: s.ask.id,
            kind: s.ask.kind,
            fact: s.ask.fact,
            raw: s.raw.kind === 'text' ? s.raw.text || null : null,
            option_id: s.raw.kind === 'option' ? s.raw.id : s.raw.kind === 'photo' ? (s.raw.ok ? 'photo_read' : 'photo_unread') : null,
            ms: null,
            video_path: null,
            retakes: null,
            server: null,
            created_at: at(steps.length)
         });
         // `old`: tonight's bundle, which worked the question out with the photo already on file.
         state = old ? I.applyAnswer(state, after, s.raw) : I.applyAnswer(state, after, s.raw, undefined, ev);
      }
      ev = after;
   }
   return { state, answers: a, reads: r, steps, asked };
};
const loaded = (w: Walk): Loaded => ({
   ps: {
      id: 'ps',
      user_id: 'u',
      token: TOKEN,
      status: 'open',
      name: 'Test Applicant',
      team_decision: null,
      intake_flow: true,
      answers: w.answers,
      reads: w.reads
   },
   iv: { state: null, result: null, messenger: null, finished_at: null },
   steps: w.steps,
   contact: null,
   // As the server loads it (intakeInterviewWire: the account's name, to compare with the name on the proof).
   extra: { accountName: 'Test Applicant', desperation: {} }
});
const saved = (w: Walk): SavedStep[] =>
   w.steps.map((s) => ({
      seq: s.seq,
      qid: s.qid,
      kind: s.kind,
      fact: s.fact,
      raw: s.raw,
      option_id: s.option_id,
      ms: s.ms,
      video: false,
      retakes: null,
      pub: null
   }));
/** The phone, the server's replay and the phone's resume agree, and no step was dropped. */
const agree = (w: Walk) => {
   const r = replay(loaded(w));
   expect(r.skipped).toBe(0);
   expect(r.state.flags).not.toContain('replay_gap');
   expect(r.state).toEqual(w.state);
   const back = resumeState(w.answers, w.reads, saved(w));
   expect(back.used).toBe(w.steps.length);
   expect(back.state).toEqual(w.state);
   return r;
};
const afterCards = (band: appCards.BandId, x: Partial<IntakeAnswers> = {}, rd: IntakeReads = {}): [IntakeAnswers, IntakeReads] => [
   { ...jobAnswers(band), proof: up('proof'), ...x },
   { proof: payslipRead(MID[band]), ...rd }
];

describe('2. a photo sent at an interview photo question is logged against that question', () => {
   it('history photo (₱14–20k, history_all off): photo:history is logged and the server replays it (no skipped step)', () => {
      const [a, r] = afterCards('b14');
      const w = walk(a, r, 'b14', () => 'photo');
      expect(w.asked).toContain('photo:history');
      const hist = w.steps.find((s) => s.qid === 'photo:history');
      expect(hist?.option_id).toBe('photo_read');
      expect(w.state.photoAsked).toContain('history');
      expect(w.state.flags).not.toContain('no_history');
      agree(w);
   });
   it('lowest band: history then bill photo, both logged, phone = server = resume', () => {
      const [a, r] = afterCards('u10');
      const w = walk(a, r, 'u10', () => 'photo');
      expect(w.asked.filter((x) => x.startsWith('photo:'))).toEqual(['photo:history', 'photo:bill']);
      expect(w.state.photoAsked).toEqual(['history', 'bill']);
      agree(w);
   });
   it('a payslip at the cards, then a (lower) statement at the history question: the payslip stays the proof, no step skipped', () => {
      for (const band of ['b10', 'b14'] as const) {
         const [a, r] = afterCards(band);
         const w = walk(a, r, band, () => 'photo', true);
         expect(w.asked).toContain('photo:history');
         agree(w);
         const fin = srvEval.evaluateIntake(w.answers, w.reads);
         expect(fin.holds).not.toContain('incomplete');
         expect(fin.shownPhp).toBe(MID[band]);
      }
   });
   it('a statement sent at the history question that shows income (no proof at the cards): it changes the route, still no skipped step', () => {
      const a: IntakeAnswers = { ...jobAnswers('b20'), proof: { files: [], skipped: true } };
      const w = walk(a, {}, 'b20', () => 'photo', true);
      expect(w.asked).toContain('photo:history');
      agree(w);
   });
   it('"I can\'t" at the statement step inside the interview: logged as no history, not skipped', () => {
      const [a, r] = afterCards('b14');
      const w = walk(a, r, 'b14', (q) => (q === 'photo:history' ? 'stmt_none' : 'none'));
      expect(w.state.flags).toContain('no_history');
      agree(w);
   });
   it('"I don\'t have one" at every photo question: unchanged, no skipped step', () => {
      const [a, r] = afterCards('u10');
      const w = walk(a, r, 'u10', () => 'none');
      expect(w.state.flags).toEqual(expect.arrayContaining(['no_history', 'no_bill']));
      agree(w);
   });
   it('the "last thing" proof photo is logged against photo:proof', () => {
      const a: IntakeAnswers = { ...jobAnswers('b10'), proof: { files: [], skipped: true }, bill: up('bill'), gcash: up('gcash') };
      const r: IntakeReads = { gcash: { ...statementRead(1), statement: undefined, monthly_php: null } };
      const w = walk(a, r, 'b10', () => 'photo');
      agree(w);
      if (w.asked.includes('photo:proof')) expect(w.state.photoAsked).toContain('proof');
   });
   it('"I don\'t have one" at the history and bill questions, then both given in the help rounds: the replay still matches every step', () => {
      const [a, r] = afterCards('u10');
      const w = walk(a, r, 'u10', () => 'none');
      const later: Walk = {
         ...w,
         answers: { ...w.answers, gcash: up('gcash'), bill: up('bill') },
         reads: {
            ...w.reads,
            gcash: { ...statementRead(8000), statement: undefined },
            bill: { ...payslipRead(0), path: `${TOKEN}/intake-bill-1.png`, doc_type: 'bill', monthly_php: null }
         }
      };
      const rp = replay(loaded(later));
      expect(rp.skipped).toBe(0);
      expect(rp.ev.hasHistory && rp.ev.hasBill).toBe(true);
   });
   it('the other account (photo:other_account) and its "help us understand" answer are taken out until its step', () => {
      const a: IntakeAnswers = { ...jobAnswers('b20'), mismatch: { v: 'other_account', files: up('extra').files } };
      const b = I.beforePhotos(a, { extra: payslipRead(5000) }, ['photo:other_account']);
      expect(b.answers.mismatch).toBeUndefined();
      expect(b.reads.extra).toBeUndefined();
      expect(S.beforePhotos(a, { extra: payslipRead(5000) }, ['photo:other_account'])).toEqual(b);
   });
});

describe('3. camera refused, typed instead: the first typed answer counts', () => {
   const [a, r] = afterCards('u10', { bill: up('bill'), gcash: up('gcash') }, { gcash: { ...statementRead(8000), statement: undefined } });
   const ev = I.evidenceOf(a, r);
   const start = I.seedState(a, ev);
   const q = I.nextQuestion(start, ev, 'en') as Ask;
   const text = 'Nagtitinda ako ng pagkain, 8000 kada buwan';
   it('the first video question takes no words yet (nothing failed that the engine heard of)', () => {
      expect(q.kind).toBe('video');
      expect(q.allowType).toBe(false);
   });
   it('the refusal is saved first as the failed recording, then the words answer the re-ask, and they count', () => {
      const list = phoneSteps(start, ev, q, { kind: 'text', text });
      expect(list.map((s) => [s.ask.id, s.raw.kind === 'text' ? s.raw.text : s.raw.kind])).toEqual([
         [q.id, ''],
         [q.id, text]
      ]);
      let s = start;
      for (const x of list) s = I.applyAnswer(s, ev, x.raw);
      expect(s.last?.typedFallback).toBe(true);
      expect(s.last?.raw).toBe(text);
      expect(s.vids[q.video!]?.ok).toBe(true);
      // The next question is not the same video again (they do not type it twice).
      expect(I.nextQuestion(s, ev, 'en')).not.toMatchObject({ id: q.id });
   });
   it('a whole sitting answered that way: phone = server replay = resume, no skipped step', () => {
      const w = walk(a, r, 'u10', () => 'photo');
      // The refusals: video steps saved with nothing in them (no words, no option, no recording).
      expect(w.steps.filter((x) => x.kind === 'video' && x.raw === null && x.option_id === null).length).toBeGreaterThan(0);
      agree(w);
   });
   it("rows saved by tonight's bundle (the same words typed twice) still replay with no skipped step", () => {
      const old: StepRow[] = [1, 2].map((seq) => ({
         channel: 'app',
         seq,
         qid: q.id,
         kind: 'video',
         fact: null,
         raw: text,
         option_id: null,
         ms: null,
         video_path: null,
         retakes: null,
         server: null,
         created_at: at(seq)
      }));
      const rp = replay(loaded({ state: start, answers: a, reads: r, steps: old, asked: [] }));
      expect(rp.skipped).toBe(0);
      expect(rp.state.vids[q.video!]?.ok).toBe(true);
   });
   it('a recording that could not be uploaded is applied as the server rebuilds it (no video counted on the phone only)', () => {
      expect(phoneSteps(start, ev, q, { kind: 'video', read: null, retakes: 1 }, null)).toEqual([
         { ask: q, raw: { ...NOT_RECORDED, ms: undefined } }
      ]);
   });
});

// ── the whole registration with tonight's switches (intake on, interview on, history_all off) ──
// Every band × work × what was given at the proof card × what they do at the interview's photo questions.
// Bug signals (never their answers): "incomplete" with every card answered, "proof could not be read" with a
// usable figure on file, a replay that skips a step.
describe('walk-through: nobody is held or sent to a person because of our bug', () => {
   type Given = 'payslip' | 'statement' | 'unreadable' | 'none';
   const WORKS = ['job', 'sell', 'family'] as const;
   const GIVEN: Given[] = ['payslip', 'statement', 'unreadable', 'none'];
   const cardsFor = (work: (typeof WORKS)[number], band: appCards.BandId, given: Given): [IntakeAnswers, IntakeReads] => {
      const base: IntakeAnswers =
         work === 'job'
            ? jobAnswers(band)
            : work === 'sell'
              ? { ...jobAnswers(band), work: 'sell', payday: undefined, worktime: undefined, sales: MID[band] }
              : {
                   ...jobAnswers(band),
                   work: 'family',
                   famwho: 'children',
                   famoften: 'month',
                   famwhen: 'start',
                   payday: undefined,
                   worktime: undefined,
                   side: undefined
                };
      const reads: IntakeReads = {};
      let a: IntakeAnswers = { ...base };
      if (given === 'payslip') {
         a = { ...a, proof: up('proof') };
         reads.proof = payslipRead(MID[band]);
      } else if (given === 'unreadable') {
         a = { ...a, proof: up('proof') };
         reads.proof = { ...payslipRead(0), status: 'unreadable', readable: false, monthly_php: null };
      } else if (given === 'statement') {
         a = { ...a, gcash: up('gcash') };
         reads.gcash = statementRead(MID[band]);
      } else a = { ...a, proof: { files: [], skipped: true } };
      // The rest of the cards they see: a bill and (lowest band) the GCash history when shown, "I don't have one" else.
      for (let i = 0; i < 6; i += 1) {
         const open = srvCards.firstOpenCard(a, reads);
         if (!open) break;
         if (open.id === 'bill') a = { ...a, bill: up('bill') };
         else if (open.id === 'gcash') a = { ...a, gcash: { files: [], skipped: true } };
         else if (open.id === 'mismatch') a = { ...a, mismatch: { v: 'proof_right' } };
         else throw new Error(`fixture misses card ${open.id}`);
      }
      return [a, reads];
   };
   const rows: string[] = [];
   for (const work of WORKS)
      for (const band of appCards.BAND_IDS)
         for (const given of GIVEN)
            for (const move of ['photo', 'none'] as const) {
               it(`${work} ${band} ${given} / interview photos: ${move}`, () => {
                  const [a, reads] = cardsFor(work, band, given);
                  expect(srvCards.firstOpenCard(a, reads)).toBeNull();
                  const end = srvEval.evaluateIntake(a, reads);
                  const endApp = appEval.evaluateIntake(a, reads);
                  expect(endApp).toEqual(end);
                  expect(end.holds).not.toContain('incomplete');
                  if (given === 'payslip' || given === 'statement') expect(end.holds).not.toContain('no_read');
                  const w = walk(a, reads, band, () => move);
                  const r = agree(w);
                  // The server evaluates what is saved AFTER the interview (its photos are card answers too).
                  const fin = srvEval.evaluateIntake(w.answers, w.reads);
                  expect(fin.holds).not.toContain('incomplete');
                  if (given === 'payslip' || given === 'statement') expect(fin.holds).not.toContain('no_read');
                  if (given === 'payslip' || given === 'statement') expect(fin.shownPhp).toBe(MID[band]);
                  const d = srvDecide(S.closeInterview(r.state, 'complete'), r.decideEv);
                  // Given at the cards → never "missing" for the interview's decision.
                  if (given === 'statement') expect(d.personWhy.join(' ')).not.toMatch(/history|not proven|no readable proof/i);
                  if (given === 'payslip') expect(d.personWhy.join(' ')).not.toMatch(/not proven|no readable proof/i);
                  rows.push(
                     `${work} ${band} ${given} ${move}: holds=[${end.holds.join(',')}] asked=[${w.asked.join(' ')}] flags=[${r.state.flags.join(',')}] → ${d.route} ${d.personWhy.join(' | ')}`
                  );
               });
            }
   it('(the table)', () => {
      if (process.env.HOTFIX_TABLE) console.log(rows.join('\n'));
      expect(rows.length).toBe(WORKS.length * 5 * GIVEN.length * 2);
   });
});

describe('rows saved tonight by the old bundle (a photo applied to the question after it) still replay', () => {
   for (const band of appCards.BAND_IDS)
      for (const [name, a, r] of [
         ['payslip', ...afterCards(band)],
         ['no proof', { ...jobAnswers(band), proof: { files: [], skipped: true } }, {}],
         ['statement in the interview', { ...jobAnswers(band), proof: { files: [], skipped: true } }, {}, true]
      ] as Array<[string, IntakeAnswers, IntakeReads, boolean?]>)
         for (const move of ['photo', 'none', 'stmt_none'] as const) {
            const stmt = name === 'statement in the interview';
            it(`${band} ${name}, photo questions: ${move}`, () => {
               const w = walk(a, r, band, () => move, stmt, true);
               const rp = replay(loaded(w));
               // No step dropped (no "a person reads the steps"). Where the later steps fit both readings the photo
               // is read as the question it was saved against (the old phone logged it one further on).
               expect(rp.skipped).toBe(0);
               expect(rp.state.flags).not.toContain('replay_gap');
               expect(resumeState(w.answers, w.reads, saved(w)).state).toEqual(rp.state);
            });
         }
});

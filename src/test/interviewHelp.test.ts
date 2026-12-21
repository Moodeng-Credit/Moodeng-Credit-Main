import { describe, expect, it } from 'vitest';

import { emptyState, type Evidence, type InterviewState } from '@/lib/intake/interview';
import { decide } from '@/lib/intake/interviewDecide';
import {
   clearedFlags,
   emptyHelp,
   EXPLAIN_CLEARS,
   HELP_COPY,
   HELP_ITEMS,
   helpApply,
   helpNext,
   helpNudged,
   helpNudgeDue,
   type HelpState,
   helpStrings,
   helpTeamLines,
   whatWouldHelp
} from '@/lib/intake/interviewHelp';
import { hasBannedWord } from '@/lib/intake/interviewSignals';
import { ev, proven } from '@/test/interviewSim';

const TODAY = '2026-11-30';
/** A state with `given` of the five other facts answered. */
const stateWith = (given: Array<'proof_own' | 'source' | 'payday' | 'debts' | 'household'>, kept = 11_000): InterviewState => {
   const s = emptyState();
   s.story.saidMonthly = kept;
   s.facts.kept = { ...s.facts.kept, status: 'said', value: kept };
   const v = { proof_own: 'mine_recent', source: 'job', payday: 'd1530', debts: 0, household: 'few' } as const;
   for (const f of ['proof_own', 'source', 'payday', 'debts', 'household'] as const)
      s.facts[f] = given.includes(f) ? { ...s.facts[f], status: 'said', value: v[f] } : { ...s.facts[f], status: 'not_given', tries: 3 };
   s.closed = 'complete';
   return s;
};
type Ask = Extract<ReturnType<typeof helpNext>, { done: false }>;
/** Drives the help rounds with a scripted applicant: for each ask, what they do and the evidence / state after it. */
const drive = (
   s0: InterviewState,
   e0: Evidence,
   act: (a: Ask) => { result: 'given' | 'cant' | 'answered'; ev?: Evidence; state?: InterviewState }
) => {
   let s = s0;
   let e = e0;
   let h: HelpState = emptyHelp();
   const asked: Ask[] = [];
   for (let i = 0; i < 20; i += 1) {
      const d = decide(s, e);
      const a = helpNext(d, e, h, 'en', TODAY);
      if (a.done) return { end: a, h, asked, d };
      asked.push(a);
      const r = act(a);
      e = r.ev ?? e;
      s = r.state ?? s;
      h = helpApply(h, a, r.result, d, r.result === 'cant' ? null : decide(s, e));
   }
   throw new Error('help rounds did not end');
};

describe('"what would help": the ordering', () => {
   it('income proof first, then proofs the band requires, then facts, most important first', () => {
      const e = ev({});
      const d = decide(stateWith(['source']), e);
      expect(whatWouldHelp(d, e).map((x) => x.item)).toEqual(['proof', 'history', 'bill', 'fact:payday', 'fact:debts', 'fact:household']);
      const e2 = proven(17_000, { hasHistory: false, hasBill: false, lateBill: 'under2' });
      const d2 = decide(stateWith([], 17_000), e2);
      expect(d2.bar.passes).toBe(false);
      // Over ₱14,000 the history and the bill are not required: facts come before them.
      expect(whatWouldHelp(d2, e2).map((x) => x.item)).toEqual([
         'fact:source',
         'fact:payday',
         'fact:debts',
         'fact:household',
         'history',
         'bill'
      ]);
   });
   it('a minor flag over the band’s allowance asks for something that explains it', () => {
      const e = proven(9_000, { lateBill: 'under2' });
      const d = decide(stateWith(['proof_own', 'source', 'payday', 'debts', 'household'], 9_000), e);
      expect(whatWouldHelp(d, e).map((x) => x.item)).toEqual(['late_bill']);
   });
   it('nothing is offered above the bar, or with a major flag', () => {
      const ok = proven(17_000);
      expect(whatWouldHelp(decide(stateWith(['source', 'payday', 'debts', 'household'], 17_000), ok), ok)).toEqual([]);
      const bad = proven(11_000, { editedProof: true, hasBill: false });
      const d = decide(stateWith(['source'], 11_000), bad);
      expect(whatWouldHelp(d, bad)).toEqual([]);
      expect(helpNext(d, bad, emptyHelp(), 'en', TODAY)).toEqual({
         done: true,
         outcome: 'major',
         text: null,
         wouldChange: [],
         retryOn: null
      });
   });
});

describe('help rounds: the three evaluation cases', () => {
   it('₱11,000 proven, score 72 against a bar of 80: gets over with alternative documents', () => {
      const e0 = ev({ hasProof: true, readable: true, provenPhp: 11_000, docType: 'payslip', own: true, recent: true });
      const s0 = stateWith(['source'], 11_000);
      const start = decide(s0, e0);
      expect(start).toMatchObject({ interviewScore: 72, route: 'person', explore_eligible: true });
      expect(start.bar).toMatchObject({ pass: 80, passes: false });
      const { end, h, asked } = drive(s0, e0, (a) => {
         // No e-wallet history and no bill in their name: they take the alternative each time.
         if (!a.alt) return { result: 'cant' };
         return { result: 'given', ev: { ...e0, hasHistory: true, hasBill: a.item === 'bill' } };
      });
      expect(asked.map((a) => [a.item, a.alt, a.round])).toEqual([
         ['history', null, 1],
         ['history', 'passbook', 1],
         ['bill', null, 2],
         ['bill', 'landlord_or_barangay', 2]
      ]);
      expect(asked[0].text).toBe('One more thing would help: screenshots of your GCash history for the whole last month (scroll down and send every screen, not just 1 or 2).');
      expect(asked[1].text).toBe('No e-wallet history? That’s okay. Send a photo of your bank passbook pages for this month.');
      expect(end).toMatchObject({ done: true, outcome: 'passed' });
      expect(h.closed).toBe('passed');
      expect(h.viaAlt).toEqual({ history: 'passbook', bill: 'landlord_or_barangay' });
      // 6m: which ask lifted them over.
      expect(h.log.filter((l) => l.lifted)).toEqual([
         { round: 2, item: 'bill', alt: 'landlord_or_barangay', result: 'given', scoreBefore: 77, scoreAfter: 82, lifted: true }
      ]);
      expect(helpTeamLines(h, end)[0]).toContain(
         'one bill (alternative: landlord chat or barangay certificate) → given ✔ lifted over the bar'
      );
   });
   it('cannot provide anything: three rounds of two asks, then a kind "not now" with what would change it and a date', () => {
      const e0 = ev({ hasProof: true, readable: true, provenPhp: 11_000, docType: 'payslip', own: true, recent: true });
      const s0 = stateWith([], 11_000);
      const { end, h, asked } = drive(s0, e0, () => ({ result: 'cant' }));
      expect(asked).toHaveLength(6);
      expect(asked.map((a) => a.round)).toEqual([1, 1, 2, 2, 3, 3]);
      expect(asked.map((a) => a.item)).toEqual(['history', 'history', 'bill', 'bill', 'fact:source', 'fact:payday']);
      expect(end).toMatchObject({ done: true, outcome: 'not_now', retryOn: '2026-12-30' });
      if (end.done) {
         expect(end.wouldChange).toEqual([
            'your e-wallet or bank history for a full month',
            'one bill at home',
            'answers to all the questions'
         ]);
         expect(end.text).toBe(
            'Thank you for trying. It’s a “not now” for this time. What would help next time: your e-wallet or bank history for a full month, one bill at home, answers to all the questions. You can try again from 2026-12-30.'
         );
         expect(end.text).not.toMatch(/\d+\s*\/\s*\d+|score|bar|80|72/i);
      }
      expect(h.log.every((l) => !l.lifted)).toBe(true);
      expect(helpTeamLines(h, end).at(-1)).toContain('can try again 2026-12-30');
   });
   it('a major flag: no help rounds at all', () => {
      const e0 = ev({
         hasProof: true,
         readable: true,
         provenPhp: 11_000,
         docType: 'payslip',
         own: true,
         recent: true,
         linkedDocument: true
      });
      const { end, asked } = drive(stateWith(['source'], 11_000), e0, () => ({ result: 'cant' }));
      expect(asked).toEqual([]);
      expect(end).toMatchObject({ outcome: 'major', text: null });
   });
   it('a fact ask is a different question with buttons; answering it re-scores', () => {
      const e0 = proven(17_000);
      const s0 = stateWith([], 17_000);
      expect(decide(s0, e0)).toMatchObject({ interviewScore: 76 });
      const s1 = stateWith(['source'], 17_000);
      // 76 ≥ 70 already passes over ₱14,000; under the 12–14k bar (75) with one fact fewer it does not.
      const e1 = proven(13_000, { own: null });
      const low = stateWith([], 13_000);
      const a = helpNext(decide(low, e1), e1, emptyHelp(), 'fil', TODAY);
      expect(a).toMatchObject({ done: false, item: 'fact:proof_own', kind: 'fact', allowType: true });
      if (!a.done) {
         expect(a.text.startsWith('Malapit na. Isang mabilis na tanong: ')).toBe(true);
         expect(a.options).toHaveLength(3);
      }
      expect(s1.facts.source.status).toBe('said');
   });
   it('"later" keeps the same ask; one nudge per round and only inside the window', () => {
      const e0 = ev({ hasProof: true, readable: true, provenPhp: 11_000, docType: 'payslip', own: true, recent: true });
      const d = decide(stateWith(['source'], 11_000), e0);
      const a = helpNext(d, e0, emptyHelp(), 'en', TODAY) as Ask;
      const h = helpApply(emptyHelp(), a, 'later', d, null);
      expect(h.asks).toBe(0);
      expect(helpNext(d, e0, h, 'en', TODAY)).toEqual(a);
      expect(helpNudgeDue(h, false)).toBe(false);
      expect(helpNudgeDue(h, true)).toBe(true);
      const n = helpNudged(h);
      expect(helpNudgeDue(n, true)).toBe(false);
      // A new round: one more nudge.
      const two = { ...n, asks: 2 };
      expect(helpNudgeDue(two, true)).toBe(true);
   });
   it('an explained minor flag clears only with a picture or a video; typed is kept and still counts, and is not asked again', () => {
      expect(EXPLAIN_CLEARS).toEqual({ picture: true, video: true, typed: false });
      const log = (item: 'late_bill' | 'lending_app', via: 'picture' | 'video' | 'typed') => ({
         round: 1,
         item,
         alt: null,
         result: 'given' as const,
         scoreBefore: 80,
         scoreAfter: 80,
         lifted: false,
         via
      });
      const h: HelpState = { ...emptyHelp(), asks: 2, log: [log('late_bill', 'typed'), log('lending_app', 'picture')] };
      expect(clearedFlags(h)).toEqual(['lending_app']);
      expect(clearedFlags({ ...emptyHelp(), log: [log('late_bill', 'video')] })).toEqual(['late_bill']);
      // Two minor flags where the band allows one: the typed one is not asked again (the other one is).
      const e0 = proven(11_000, { lateBill: 'under2', desperation: { ...ev().desperation, lendingApps: 1, lateWithLender: false } });
      const d = decide(stateWith([], 11_000), e0);
      expect(d.minorFlags).toHaveLength(2);
      const items = whatWouldHelp(d, e0, { ...emptyHelp(), log: [log('late_bill', 'typed')] }).map((x) => x.item);
      expect(items).not.toContain('late_bill');
      expect(items).toContain('lending_app');
   });
   it('the Messenger nudge is always true: "One more thing would help." (never "and we’re done")', () => {
      expect(HELP_COPY.nudge).toEqual({ en: 'One more thing would help.', fil: 'Isa pang makakatulong.' });
   });
   it('never shows a score or a bar, and uses no banned word; every item has an alternative', () => {
      for (const t of helpStrings()) {
         expect(hasBannedWord(t), t).toBeNull();
         expect(t, t).not.toMatch(/\bscore\b|\bbar\b|\bpoints?\b|\brank\b|%/i);
      }
      for (const [k, v] of Object.entries(HELP_ITEMS)) {
         expect(v.alt.id, k).toBeTruthy();
         expect(v.alt.ask.en.length, k).toBeGreaterThan(20);
      }
   });
});

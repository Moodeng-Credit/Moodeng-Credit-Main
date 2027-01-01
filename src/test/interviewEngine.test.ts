import { describe, expect, it } from 'vitest';

import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import {
   type AiRead,
   applyAnswer,
   closeInterview,
   emptyState,
   type Evidence,
   evidenceOf,
   FACT_COPY,
   FACTS,
   type InterviewState,
   limitsOf,
   MAX_AI,
   needsAi,
   nextQuestion,
   NO_EVIDENCE,
   type Question,
   type RawAnswer,
   reopenFact,
   seedState,
   usedPhp
} from '@/lib/intake/interview';
import { barFor, blocksAuto, decide, DEFAULT_BARS, teamCardLines, tierOfPhp, toBars } from '@/lib/intake/interviewDecide';
import { ev, proven, videoRead } from '@/test/interviewSim';

type Ask = Extract<Question, { done: false }>;
const ask = (s: InterviewState, e: Evidence, lang: 'en' | 'fil' = 'en') => {
   const q = nextQuestion(s, e, lang);
   if (q.done) throw new Error(`done: ${q.why}`);
   return q as Ask;
};
const text = (t: string, numbered = false): RawAnswer => ({ kind: 'text', text: t, numbered });
const tap = (id: string): RawAnswer => ({ kind: 'option', id });
const full = ev({ hasHistory: true, hasBill: true });
/** Past the video route: a proven tier-4 applicant has no base videos, so the plain fact questions show. */
const t4 = proven(22_000);
const file = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const read = (card: string, php: number | null, x: Record<string, unknown> = {}) => ({
   path: `t/intake-${card}-1.jpg`,
   status: 'read' as const,
   readable: true,
   doc_type: 'payslip',
   monthly_php: php,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...x
});

describe('tiers follow the spec edges', () => {
   it.each([
      [0, 1],
      [9_999, 1],
      [10_000, 2],
      [14_000, 2],
      [14_001, 3],
      [20_000, 3],
      [20_001, 4],
      [25_000, 4],
      [25_001, 5]
   ])('₱%i → tier %i', (php, tier) => expect(tierOfPhp(php)).toBe(tier));
});

describe('the interview starts from what the income cards already answered', () => {
   const answers: IntakeAnswers = {
      work: 'job',
      payday: 'd1530',
      worktime: { type: 'full', days: 6 },
      band: 'b20',
      proof: file('proof'),
      debts: { has: 'no', who: [], monthly: null, late: null },
      purpose: { v: 'food' },
      payback: 'payday'
   };
   const reads: IntakeReads = { proof: read('proof', 22_400) };
   it('a clean proof and answered cards: two short taps, then done', () => {
      const e = evidenceOf(answers, reads);
      let s = seedState(answers, e);
      expect(s.facts.source.value).toBe('job');
      expect(s.facts.payday.value).toBe('d1530');
      expect(s.facts.debts.value).toBe(0);
      const q1 = ask(s, e);
      expect(q1.fact).toBe('proof_own');
      expect(q1.progress).toEqual({ n: 1, of: 2 });
      s = applyAnswer(s, e, tap('mine_recent'));
      const q2 = ask(s, e);
      expect(q2.fact).toBe('household');
      s = applyAnswer(s, e, tap('few'));
      expect(nextQuestion(s, e)).toEqual({ done: true, why: 'complete' });
      const d = decide(s, e);
      expect(d).toMatchObject({ tier: 4, basis: 'proven', route: 'auto_ok', confidence: 'high', questions: 2, usedPhp: 22_400 });
      expect(d.summary[0]).toBe('Keeps about ₱22,400 a month (payslip).');
      expect(d.facts.kept.status).toBe('proven');
      expect(d.facts.source.status).toBe('proven');
      expect(d.facts.household.status).toBe('said');
      expect(blocksAuto(d)).toBe(false);
   });
   it('the reader already knows the proof is theirs and recent: that question is not asked', () => {
      const e = evidenceOf(answers, reads, { own: true, recent: true });
      const s = seedState({ ...answers, people: 'few' }, e);
      expect(nextQuestion(s, e)).toEqual({ done: true, why: 'complete' });
   });
   it('the "help us understand" card already answered is not asked again', () => {
      const a: IntakeAnswers = { ...answers, work: 'sell', band: 'b25', sales: 40_000, mismatch: { v: 'sales', kept: 11_000 } };
      const e = evidenceOf(a, { proof: read('proof', 11_773, { doc_type: 'bank_statement' }) });
      const s = seedState(a, e);
      expect(s.story.saidMonthly).toBe(11_000);
      expect(s.contras.said_vs_shown?.status).toBe('resolved');
      const d = decide(s, e);
      expect(d).toMatchObject({ tier: 2, usedPhp: 11_000, provenPhp: 11_773 });
      expect(d.summary[2]).toBe('Said ₱40,000 — that was sales.');
   });
   it('no proof: said income cannot place above tier 2', () => {
      const a: IntakeAnswers = { work: 'job', band: 'b25', proof: { files: [], skipped: true } };
      const e = evidenceOf(a, {});
      const d = decide(seedState(a, e), e);
      expect(d).toMatchObject({ tier: 2, basis: 'said_capped', route: 'person' });
      expect(d.personWhy[0]).toBe('Income is said only, not proven');
   });
});

describe('three wordings per fact, then on', () => {
   it('ask → simpler with an example → buttons only → not given', () => {
      let s = emptyState();
      s.story.saidMonthly = 22_000;
      s.facts.kept = { ...s.facts.kept, status: 'said', value: 22_000 };
      s.facts.proof_own = { ...s.facts.proof_own, status: 'said', value: 'mine_recent' };
      const q1 = ask(s, t4);
      expect(q1).toMatchObject({ fact: 'source', level: 1, allowType: true, text: FACT_COPY.source[0].en });
      expect(q1.options).toHaveLength(5);
      s = applyAnswer(s, t4, text('ha?'));
      const q2 = ask(s, t4);
      expect(q2).toMatchObject({ fact: 'source', level: 2, text: FACT_COPY.source[1].en });
      expect(q2.text).toContain('Example');
      s = applyAnswer(s, t4, text('basta'));
      const q3 = ask(s, t4);
      expect(q3).toMatchObject({ fact: 'source', level: 3, allowType: false });
      expect(q3.options.at(-1)).toEqual({ id: 'unsure', label: 'I’m not sure' });
      s = applyAnswer(s, t4, text('???'));
      expect(s.facts.source).toMatchObject({ status: 'not_given', tries: 3 });
      expect(ask(s, t4).fact).toBe('payday');
      // The three texts are three different sentences in both languages.
      for (const f of FACTS.filter((x) => x !== 'gap')) {
         const c = FACT_COPY[f as 'kept'];
         expect(new Set(c.map((t) => t.en)).size).toBe(3);
         expect(new Set(c.map((t) => t.fil)).size).toBe(3);
      }
   });
   it('"I don’t know" goes straight to buttons; "I’m not sure" there is accepted', () => {
      let s = applyAnswer(emptyState(), full, text('ewan ko po'));
      const q = ask(s, full);
      expect(q).toMatchObject({ fact: 'kept', level: 3, allowType: false });
      s = applyAnswer(s, full, tap('unsure'));
      expect(s.facts.kept).toMatchObject({ status: 'not_given', explicit: true });
   });
   it('"I’d rather not" is taken at once', () => {
      const s = applyAnswer(emptyState(), full, text('secret'));
      expect(s.facts.kept).toMatchObject({ status: 'not_given', explicit: true, tries: 1 });
   });
   it('a small figure with no unit is asked back, once', () => {
      let s = applyAnswer(emptyState(), full, text('550'));
      const q = ask(s, full);
      expect(q).toMatchObject({ kind: 'unit', text: 'Is ₱550 for one day, one week, or one month?' });
      s = applyAnswer(s, full, text('arawan'));
      expect(s.story.saidMonthly).toBe(12_100);
      // An unclear unit: read as a month (the low reading) and flagged.
      let u = applyAnswer(emptyState(), full, text('800'));
      u = applyAnswer(u, full, text('ha?'));
      expect(u.story.saidMonthly).toBe(800);
      expect(u.flags).toContain('unit_unclear');
   });
   it('half an answer is kept as "said" when nothing better comes', () => {
      let s = emptyState();
      s.story.saidMonthly = 22_000;
      s.facts.kept.status = 'said';
      for (const f of ['proof_own', 'source', 'payday'] as const) s.facts[f].status = 'said';
      expect(ask(s, t4).fact).toBe('debts');
      s = applyAnswer(s, t4, text('meron po'));
      expect(s.facts.debts).toMatchObject({ status: null, partial: 'yes', tries: 1 });
      s = applyAnswer(s, t4, text('basta meron'));
      s = applyAnswer(s, t4, text('oo'));
      expect(s.facts.debts).toMatchObject({ status: 'said', value: 'yes' });
   });
});

describe('caps: nobody is stuck, nobody is asked forever', () => {
   const garbage = (start: InterviewState, e: Evidence, reply: (q: Ask) => RawAnswer, ai?: AiRead) => {
      let s = start;
      const shown: Ask[] = [];
      for (let i = 0; i < 40; i += 1) {
         const q = nextQuestion(s, e, 'en');
         if (q.done) return { s, shown, why: q.why };
         shown.push(q);
         s = applyAnswer(s, e, reply(q), ai && needsAi(s, e, reply(q)) ? ai : undefined);
      }
      throw new Error('stuck');
   };
   it('proven tier 4, every answer unreadable: at most 8 questions, with one "one last thing"', () => {
      const { s, shown } = garbage(emptyState(), t4, () => text('asdf qwe'));
      expect(shown.length).toBeLessThanOrEqual(8);
      expect(limitsOf(s, t4).total).toBe(8);
      expect(shown.filter((q) => q.last)).toHaveLength(1);
      expect(shown.at(-1)!.text.startsWith('One last thing and we’re done. ')).toBe(true);
      // Every fact got its first ask before any re-ask used the room.
      expect(new Set(shown.map((q) => q.fact))).toEqual(new Set(['source', 'payday', 'debts', 'household']));
   });
   it('cold start, unreadable answers: the key fact gets all three wordings; ends within the cap', () => {
      const { s, shown } = garbage(emptyState(), full, (q) => (q.kind === 'video' ? { kind: 'video', read: null } : text('asdf qwe')));
      expect(shown.slice(0, 3).map((q) => [q.fact, q.level])).toEqual([
         ['kept', 1],
         ['kept', 2],
         ['kept', 3]
      ]);
      expect(shown.length).toBeLessThanOrEqual(12);
      expect(decide(s, full)).toMatchObject({ tier: null, route: 'person', basis: 'none' });
   });
   it('the AI is asked at most four times, and a failing AI just moves to the next wording', () => {
      const { s } = garbage(emptyState(), t4, () => text('medyo mahirap sabihin eh'), { failed: true });
      expect(s.ai).toBe(MAX_AI);
      expect(needsAi(s, t4, text('medyo mahirap sabihin eh'))).toBe(false);
      const one = applyAnswer(emptyState(), full, text('medyo mahirap sabihin eh'), { failed: true });
      expect(one.facts.kept.tries).toBe(1);
      expect(ask(one, full).level).toBe(2);
   });
   it('the AI is not asked when the parser reads it, for emoji, or for a numbered reply', () => {
      expect(needsAi(emptyState(), full, text('12k'))).toBe(false);
      expect(needsAi(emptyState(), full, text('🙏'))).toBe(false);
      expect(needsAi(emptyState(), full, text('ewan'))).toBe(false);
      expect(needsAi(emptyState(), full, text('2', true))).toBe(false);
      expect(needsAi(emptyState(), full, text('minimum lang po sa NCR'))).toBe(true);
   });
   it('the AI classifies; an answer to a different question is kept for that fact', () => {
      let s = applyAnswer(emptyState(), full, text('minimum lang po sa NCR'), {
         fact: 'kept',
         value: 15_000,
         answered: true,
         off_topic: false,
         note: ''
      });
      expect(s.story.saidMonthly).toBe(15_000);
      expect(s.last).toMatchObject({ how: 'ai', parsed: 15_000 });
      s = emptyState();
      s.story.saidMonthly = 22_000;
      s.facts.kept.status = 'said';
      s.facts.proof_own.status = 'said';
      s = applyAnswer(s, t4, text('tuwing a-trenta po dumadating'), {
         fact: 'payday',
         value: 'end',
         answered: true,
         off_topic: false,
         note: ''
      });
      expect(s.facts.payday).toMatchObject({ status: 'said', value: 'end', via: 'ai' });
      expect(s.facts.source.tries).toBe(1);
      // A value that does not fit the fact is thrown away.
      const bad = applyAnswer(emptyState(), full, text('medyo mahirap sabihin eh'), {
         fact: 'kept',
         value: 'lots',
         answered: true,
         off_topic: false,
         note: ''
      });
      expect(bad.story.saidMonthly).toBeNull();
   });
   it('after a silence the same question comes back', () => {
      const s = applyAnswer(emptyState(), full, text('ha?'));
      expect(nextQuestion(s, full, 'fil')).toEqual(nextQuestion(s, full, 'fil'));
      expect(ask(s, full, 'fil')).toMatchObject({ fact: 'kept', level: 2 });
      expect(nextQuestion(closeInterview(s, 'silence'), full)).toEqual({ done: true, why: 'closed' });
      expect(decide(closeInterview(s, 'silence'), full).ended).toBe('silence');
   });
   it('fuzz: any mix of answers ends within the cap and gives a decision', () => {
      let seed = 7;
      const rnd = (n: number) => {
         seed = (seed * 1103515245 + 12345) % 2147483648;
         return seed % n;
      };
      const junk = [
         '',
         '🙏',
         'ok',
         'oo',
         'hindi',
         'ewan',
         'secret',
         'same',
         '12',
         '500',
         '12k',
         '40,000',
         'benta',
         'cash',
         'foreman ako',
         '3 months',
         'kinsenas',
         'asawa at 2 anak',
         'wala',
         'x'.repeat(400),
         '9',
         '1',
         'ay mali 15k pala sweldo ko',
         'KAILANGAN KO NA NGAYON'
      ];
      const evs: Evidence[] = [
         NO_EVIDENCE,
         full,
         t4,
         proven(8_000),
         proven(30_000),
         proven(11_773, { lumpPhp: 100_000 }),
         ev({ hasProof: true, readable: true, provenPhp: null, lumpPhp: 100_000 }),
         proven(13_000, {
            bet: {
               total: 3_200,
               shareOfIn: 0.2,
               days: 9,
               count: 9,
               names: ['BingoPlus'],
               patterns: { cashin_then_bet: 0, late_night: 0, after_loan: 0 },
               lenderOut: 0,
               lenders: [],
               hold: true,
               holdWhy: []
            }
         })
      ];
      for (let run = 0; run < 400; run += 1) {
         const e = evs[rnd(evs.length)];
         let s = emptyState();
         if (rnd(2)) {
            s.story.saidMonthly = [8_000, 18_000, 40_000][rnd(3)];
            s.facts.kept.status = 'said';
         }
         let shown = 0;
         for (;;) {
            const q = nextQuestion(s, e, rnd(2) ? 'en' : 'fil');
            if (q.done) break;
            shown += 1;
            expect(shown).toBeLessThanOrEqual(12);
            expect(
               q.options.length + (q.allowType ? 1 : 0) + (q.allowVideo ? 1 : 0) + (q.allowPhoto ? 1 : 0),
               `${q.id}: a way forward`
            ).toBeGreaterThan(0);
            const k = rnd(10);
            const raw: RawAnswer =
               k < 4
                  ? text(junk[rnd(junk.length)], rnd(2) === 1)
                  : k < 6 && q.options.length
                    ? tap(q.options[rnd(q.options.length)].id)
                    : k < 7
                      ? tap('nope')
                      : k < 8
                        ? {
                             kind: 'video',
                             read: rnd(2)
                                ? null
                                : videoRead({
                                     answers: rnd(2) === 1,
                                     months: rnd(8),
                                     role: rnd(3) ? null : 'foreman',
                                     amounts: [
                                        {
                                           php: 500 * (1 + rnd(40)),
                                           per: (['day', 'week', 'month', null] as const)[rnd(4)],
                                           what: (['pay', 'sales', 'debt'] as const)[rnd(3)]
                                        }
                                     ],
                                     show: rnd(2) ? { visible: 'office', matches: rnd(2) === 1 } : null
                                  })
                          }
                        : k < 9
                          ? { kind: 'photo', ok: rnd(2) === 1 }
                          : text('medyo mahirap sabihin eh');
            const ai: AiRead | undefined = needsAi(s, e, raw)
               ? rnd(2)
                  ? { failed: true }
                  : {
                       fact: FACTS[rnd(FACTS.length)],
                       value: rnd(2) ? 12_000 : 'job',
                       answered: rnd(2) === 1,
                       off_topic: rnd(3) === 0,
                       note: ''
                    }
               : undefined;
            const next = applyAnswer(s, e, raw, ai);
            expect(next.asked).toBe(s.asked + 1);
            s = next;
         }
         expect(s.ai).toBeLessThanOrEqual(MAX_AI);
         expect(s.follows).toBeLessThanOrEqual(3);
         expect(s.videos).toBeLessThanOrEqual(7);
         const d = decide(s, e);
         expect(['auto_ok', 'person']).toContain(d.route);
         expect(d.rank_score).toBeGreaterThanOrEqual(0);
         expect(d.rank_score).toBeLessThanOrEqual(100);
         if (d.majorFlags.length) expect(d.explore_eligible).toBe(false);
         expect(d.summary).toHaveLength(3);
      }
   });
});

describe('Messenger: numbered replies', () => {
   it('"2" picks the second option; on the amount question a number is still an amount', () => {
      let s = emptyState();
      s.story.saidMonthly = 22_000;
      s.facts.kept.status = 'said';
      s.facts.proof_own.status = 'said';
      s = applyAnswer(s, t4, text('2', true));
      expect(s.facts.source).toMatchObject({ status: 'said', value: 'sell' });
      expect(s.last).toMatchObject({ how: 'buttons' });
      const k = applyAnswer(emptyState(), full, text('3', true));
      expect(k.story.saidMonthly).toBe(14_001);
      const typed = applyAnswer(emptyState(), full, text('12', true));
      expect(typed.story.saidMonthly).toBe(12_000);
   });
});

describe('changing an answer', () => {
   it('a correction typed while another fact is asked is taken, and that fact is asked again', () => {
      let s = emptyState();
      s.story.saidMonthly = 25_000;
      s.facts.kept = { ...s.facts.kept, status: 'said', value: 25_000 };
      s.facts.proof_own.status = 'said';
      const before = ask(s, proven(26_000));
      s = applyAnswer(s, proven(26_000), text('ay mali, 22k pala sweldo ko'));
      expect(s.story.saidMonthly).toBe(22_000);
      expect(s.flags).toContain('changed_answer');
      expect(s.changed).toBe(1);
      expect(ask(s, proven(26_000))).toMatchObject({ fact: before.fact, level: 1 });
   });
   it('Back in the app reopens one fact without using a question', () => {
      let s = applyAnswer(emptyState(), full, text('12k'));
      s = reopenFact(s, 'kept');
      expect(s.asked).toBe(1);
      expect(ask(s, full).fact).toBe('kept');
      s = applyAnswer(s, full, text('9k'));
      expect(decide(s, full).tier).toBe(1);
   });
});

describe('the decision', () => {
   const finish = (e: Evidence) => {
      let s = emptyState();
      for (let i = 0; i < 12; i += 1) {
         const q = nextQuestion(s, e);
         if (q.done) break;
         s = applyAnswer(
            s,
            e,
            q.kind === 'video' ? { kind: 'video', read: videoRead({ pattern: 'd1530', work: 'office' }) } : tap(q.options[0].id)
         );
      }
      return s;
   };
   it.each([
      [9_999, 'under ₱10,000', 85, true, 0],
      [10_000, '₱10,000–12,000', 80, true, 1],
      [12_000, '₱10,000–12,000', 80, true, 1],
      [12_001, '₱12,000–14,000', 75, false, 1],
      [14_000, '₱12,000–14,000', 75, false, 1],
      [14_001, '₱14,000–20,000', 70, false, null],
      [20_000, '₱14,000–20,000', 70, false, null],
      [20_001, 'over ₱20,000', 65, false, null]
   ] as Array<[number, string, number, boolean, number | null]>)('₱%i → %s: pass %i', (php, band, pass, allProofs, minorAllowed) => {
      expect(barFor(php)).toMatchObject({ band, pass, allProofs, minorAllowed });
      const e = proven(php);
      expect(decide(finish(e), e).bar).toMatchObject({ band, pass });
   });
   it('bars come from a settings row; a broken row falls back to the defaults', () => {
      expect(toBars(null)).toBe(DEFAULT_BARS);
      expect(toBars([{ pass: 'x' }, { pass: 2 }])).toBe(DEFAULT_BARS);
      const custom = toBars([
         { band: 'low', upTo: 11_000, pass: 90, allProofs: true, minorAllowed: 0 },
         { band: 'rest', upTo: null, pass: 60 }
      ]);
      expect(barFor(11_000, custom).pass).toBe(90);
      expect(barFor(11_001, custom)).toMatchObject({ pass: 60, minorAllowed: null });
      const e = proven(10_500);
      expect(decide(finish(e), e, custom).bar).toMatchObject({ band: 'low', pass: 90 });
      // Nothing proven: the strictest bar.
      expect(decide(emptyState(), full).bar.pass).toBe(85);
   });
   it('a clean applicant passes their bar; rank = interview score + data completeness', () => {
      const e = proven(13_000);
      const d = decide(finish(e), e);
      expect(d).toMatchObject({
         interviewScore: 100,
         completeness: 100,
         rank_score: 100,
         learned_score: null,
         explore_eligible: false,
         route: 'auto_ok'
      });
      expect(d.bar.passes).toBe(true);
      // No history and no bill on file: completeness drops, rank follows.
      const thin = decide(finish(e), { ...e, hasHistory: false, hasBill: false });
      expect(thin.completeness).toBe(53);
      expect(thin.interviewScore).toBe(90);
      expect(thin.rank_score).toBe(79);
   });
   it('lying down in the video changes nothing about the decision (George 2026-12-27)', () => {
      const e = proven(13_000);
      const s = finish(e);
      const d = decide({ ...s, video: { ...s.video, lyingDown: true } }, e);
      expect(d).toEqual(decide(s, e));
      expect(d.route).toBe('auto_ok');
   });
   it('minor flags: allowed up to the band’s number', () => {
      const one = proven(11_000, { lateBill: 'under2' });
      expect(decide(finish(one), one)).toMatchObject({ minorFlags: ['a bill late under 2 months'], majorFlags: [], route: 'auto_ok' });
      const two = proven(11_000, { lateBill: 'under2', desperation: { lendingApps: 1, lateWithLender: false } });
      const d2 = decide(finish(two), two);
      expect(d2.minorFlags).toHaveLength(2);
      expect(d2).toMatchObject({ route: 'person', explore_eligible: true });
      expect(d2.bar.passes).toBe(false);
      expect(d2.personWhy.join(' ')).toContain('Below the bar for ₱10,000–12,000: 100/80, 2 minor flags');
      // The same two minor flags over ₱14,000: not counted against them.
      const mid = proven(17_000, { lateBill: 'under2', desperation: { lendingApps: 1, lateWithLender: false } });
      expect(decide(finish(mid), mid)).toMatchObject({ route: 'auto_ok' });
      // Under ₱10,000: no flag at all is allowed.
      const low = proven(9_000, { lateBill: 'under2' });
      expect(decide(finish(low), low)).toMatchObject({ route: 'person', explore_eligible: true });
      // Small betting under the hold line is minor.
      const bet = proven(17_000, {
         bet: {
            total: 300,
            shareOfIn: 0.02,
            days: 2,
            count: 2,
            names: ['Lotto'],
            patterns: { cashin_then_bet: 0, late_night: 0, after_loan: 0 },
            lenderOut: 0,
            lenders: [],
            hold: false,
            holdWhy: []
         }
      });
      const sBet = finish(bet);
      expect(decide(sBet, bet).minorFlags).toEqual(['small betting (₱300)']);
   });
   it('major flags always stop an automatic ✅, whatever the score, and are never explore-eligible', () => {
      const cases: Array<[string, Evidence]> = [
         ['edited proof', proven(22_000, { editedProof: true })],
         ['linked account', proven(22_000, { linkedDocument: true })],
         ['bill over 2 months late', proven(22_000, { lateBill: 'over2' })],
         [
            'betting over the line',
            proven(22_000, {
               bet: {
                  total: 6_000,
                  shareOfIn: 0.3,
                  days: 3,
                  count: 3,
                  names: ['OKBet'],
                  patterns: { cashin_then_bet: 0, late_night: 0, after_loan: 0 },
                  lenderOut: 0,
                  lenders: [],
                  hold: true,
                  holdWhy: []
               }
            })
         ]
      ];
      for (const [name, e] of cases) {
         const d = decide(finish(e), e);
         expect(d.majorFlags.length, name).toBeGreaterThan(0);
         expect(d, name).toMatchObject({ route: 'person', explore_eligible: false });
         expect(d.bar.passes, name).toBe(false);
      }
      // An unresolved contradiction.
      const e = ev({
         hasProof: true,
         readable: true,
         provenPhp: 22_000,
         lumpPhp: 100_000,
         hasHistory: true,
         hasBill: true,
         own: true,
         recent: true
      });
      let s = emptyState();
      s.story.saidMonthly = 22_000;
      s.facts.kept.status = 'said';
      s = applyAnswer(applyAnswer(s, e, tap('unsure')), e, tap('unsure'));
      const d = decide(closeInterview(s, 'silence'), e);
      expect(d.majorFlags.join(' ')).toContain('Does not add up');
      expect(d.explore_eligible).toBe(false);
   });
   it('under ₱10,000 proven: bar 85, every proof, no flag; a pass still goes to a person', () => {
      const e = proven(8_000);
      const s = finish(e);
      const d = decide(s, e);
      expect(d).toMatchObject({ tier: 1, tierName: 'NO LOAN', route: 'person' });
      expect(d.bar).toEqual({ band: 'under ₱10,000', pass: 85, allProofs: true, minorAllowed: 0, passes: true });
      expect(d.personWhy).toEqual(['Under ₱10,000: passes the strict bar — a person confirms']);
      expect(blocksAuto(d)).toBe(true);
      expect(limitsOf(s, e).videoCeiling).toBe(7);
      // A proof missing = below the bar.
      const noBill = decide(s, { ...e, hasBill: false });
      expect(noBill.bar.passes).toBe(false);
      expect(noBill.explore_eligible).toBe(true);
   });
   it('over ₱25,000 proven: tier 4, as the ladder places an AI-read proof; only a person gives tier 5', () => {
      const s = emptyState();
      const d = decide(s, proven(31_000));
      expect(d).toMatchObject({ tier: 4, tierName: 'GROWTH', route: 'person' });
      expect(d.personWhy).toContain('Shows over ₱25,000 — a person can move them to tier 5');
   });
   it('"The proof is right" keeps what they said first beside the papers’ figure; the tier follows the papers as before', () => {
      const e = { ...proven(9_000), hasHistory: true, hasBill: true };
      const answers = (v?: 'proof_right'): IntakeAnswers => ({ work: 'job', payday: 'd1530', band: 'b20', ...(v ? { mismatch: { v } } : {}) });
      const LINE = 'Said: ₱20,001 · Papers: ₱9,000 · Agreed the papers are right';
      // On the income card, and as the answer to the interview's own question.
      const card = seedState(answers('proof_right'), e);
      let asked = seedState(answers(), e);
      for (let i = 0; i < 20 && asked.facts.gap.status === null; i += 1) {
         const q = ask(asked, e);
         asked = applyAnswer(asked, e, q.contra === 'said_vs_shown' ? tap('proof_right') : q.options.length ? tap(q.options[0].id) : text('ok'));
      }
      for (const s of [card, asked]) {
         expect(s.story).toMatchObject({ saidMonthly: 9_000, saidFirst: 20_001 });
         const d = decide(s, e);
         expect(d).toMatchObject({ tier: 1, usedPhp: 9_000, saidPhp: 9_000, agreed: LINE });
         expect(teamCardLines(d).filter((l) => l.startsWith(LINE))).toHaveLength(1);
         // No rule reads it: without it, everything but the line is the same.
         const { saidFirst: _, ...story } = s.story;
         const { agreed, summary, ...rest } = decide({ ...s, story }, e);
         const { agreed: with_, summary: lines, ...same } = d;
         expect(rest).toEqual(same);
         expect([agreed, summary[0], summary[1]]).toEqual([null, lines[0], lines[1]]);
         expect(with_).toBe(LINE);
      }
   });
   it('the line is there also when something else does not add up', () => {
      const e = proven(9_000);
      const s = seedState({ work: 'job', payday: 'd1530', band: 'b20', mismatch: { v: 'proof_right' } }, e);
      s.contras.pay_pattern = { tries: 1, status: 'unresolved', line: 'Something else', answer: null };
      const lines = teamCardLines(decide(s, e)).join('\n');
      expect(lines).toContain('Does not add up: Something else');
      expect(lines).toContain('Said: ₱20,001 · Papers: ₱9,000 · Agreed the papers are right.');
   });
   it('the lower of said and shown; said ≥ 2× shown after the card = a person', () => {
      const s = emptyState();
      s.story.saidMonthly = 12_000;
      s.facts.kept.status = 'said';
      expect(decide(s, proven(22_000))).toMatchObject({ tier: 2, usedPhp: 12_000, basis: 'proven' });
      s.story.saidMonthly = 40_000;
      s.facts.gap = { ...s.facts.gap, status: 'said', value: 'cash' };
      s.contras.said_vs_shown = { tries: 1, status: 'resolved', line: '', answer: 'cash' };
      const d = decide(s, proven(11_773, { docType: 'bank_statement' }));
      expect(d).toMatchObject({ tier: 2, usedPhp: 11_773, route: 'person' });
      expect(d.personWhy).toContain('Said at least twice what the proof shows (₱40,000 vs ₱11,773)');
      expect(d.summary).toEqual([
         'Keeps about ₱11,773 a month (bank statement).',
         'Payday, household and debts not given.',
         'Said ₱40,000 — says the rest is cash (not counted).'
      ]);
      expect(d.falsehoods[0].code).toBe('said_twice_shown');
   });
   it('never shows the applicant a tier: no question text or option names one', () => {
      const s = emptyState();
      for (const e of [full, t4, proven(8_000)]) {
         const q = ask(s, e);
         expect(`${q.text} ${q.sub ?? ''} ${q.options.map((o) => o.label).join(' ')}`).not.toMatch(
            /tier|STARTER|CORE|GROWTH|PRIME|NO LOAN/i
         );
      }
   });
   it('the team card: summary, 🎲 🧾 🌡, one combined video block, then a line per video', () => {
      const s = emptyState();
      s.story.saidMonthly = 12_000;
      s.facts.kept.status = 'said';
      const lines = teamCardLines(decide(s, proven(12_000)), [
         {
            qid: 'video:v_work',
            question: 'Tell us about a normal work day',
            english: 'Packs orders in a warehouse, paid by the agency.\nSpeaks freely.',
            lang: 'tl',
            seconds: 24,
            answers: true,
            url: 'https://example.test/v/1'
         },
         {
            qid: 'video:v_pay',
            question: 'How and when do you get paid?',
            english: 'Paid every 15th and 30th, about ₱6,000 each.\nSpeaks freely.',
            lang: 'tl',
            seconds: 19,
            answers: true,
            url: 'https://example.test/v/2'
         }
      ]);
      expect(lines[0]).toBe('🗣 Income interview: tier 2 STARTER (proven) · confidence medium · 0 questions');
      expect(lines.slice(4, 7).map((l) => l.slice(0, 2))).toEqual(['🎲', '🧾', '🌡']);
      expect(lines[7]).toBe('📊 rank 74 · bar 80 · score 76 · minor: 0 · explore-eligible');
      const combined = lines.findIndex((l) => l.startsWith('🎥'));
      expect(lines[combined]).toBe('🎥 2 videos · 43s spoken · tl');
      const per = lines.findIndex((l) => l.startsWith('▶️'));
      expect(per - combined).toBeLessThanOrEqual(5);
      expect(lines[per]).toContain('https://example.test/v/1');
      expect(lines.filter((l) => l.startsWith('▶️'))).toHaveLength(2);
   });
});

describe('business / pass-through wallet (2026-12-13)', () => {
   const wallet = {
      days: 30,
      payments_in: 90,
      senders: 30,
      two_way: 12,
      in_php: 160_000,
      out_php: 150_000,
      back_forth_php: 100_000,
      business: true,
      passing: true,
      interview: true
   };
   const file = { path: 't/intake-gcash-1.pdf', name: 's', mime: 'application/pdf', size: 1 };
   const a: IntakeAnswers = {
      work: 'sell',
      band: 'b20',
      sales: 24_000,
      people: 'few',
      payday: 'day',
      debts: { has: 'no' },
      gcash: { files: [file] }
   };
   const read = {
      card: 'gcash',
      path: file.path,
      readable: true,
      monthly_php: 162_133,
      clean_php: 58_000,
      wallet,
      statement: true
   } as unknown as IntakeReads['gcash'];
   const reads = { gcash: read } as IntakeReads;
   const e = evidenceOf(a, reads, {});
   const start = () => seedState(a, e);
   const toWallet = () => {
      let s = start();
      for (let i = 0; i < 6; i += 1) {
         const q = ask(s, e);
         if (q.contra === 'wallet_turnover') return { s, q };
         s = applyAnswer(s, e, q.kind === 'photo' ? tap('none') : tap(q.options[0]?.id ?? 'unsure'));
      }
      throw new Error('the wallet question was not asked');
   };
   it('the evidence carries the wallet and the most they said (their sales, else the top of their band)', () => {
      expect(e.wallet).toEqual({ inPhp: 160_000, outPhp: 150_000, days: 30, saidTop: 25_000 });
      expect(evidenceOf({ ...a, band: 'b25', sales: undefined }, reads, {}).wallet?.saidTop).toBe(50_000);
      expect(
         evidenceOf(a, { gcash: { ...read, wallet: { ...wallet, business: false, passing: false } } } as IntakeReads, {}).wallet
      ).toBeNull();
      expect(evidenceOf(a, { gcash: { ...read, wallet: undefined } } as IntakeReads, {}).wallet).toBeNull();
      // A read saved before the interview could ask (no marker): an interview under way is left as it is.
      expect(evidenceOf(a, { gcash: { ...read, wallet: { ...wallet, interview: undefined } } } as IntakeReads, {}).wallet).toBeNull();
   });
   it('asks what the money is; "my business sales" settles it and leaves their figures alone', () => {
      const { s, q } = toWallet();
      expect(q.text).toBe('In the history you sent, about ₱160,000 came in and about ₱150,000 went out in 30 days. What is this money?');
      const used = usedPhp(s, e);
      const after = applyAnswer(s, e, tap('sales'));
      expect(after.contras.wallet_turnover).toMatchObject({ status: 'resolved', answer: 'business sales; keeps less' });
      expect(after.flags).toContain('business_wallet');
      expect(teamCardLines(decide(closeInterview(after, 'complete'), e, DEFAULT_BARS)).join('\n')).toContain(
         'Wallet money explained: business sales; keeps less.'
      );
      expect([usedPhp(after, e), after.story.saidMonthly, after.story.lumpExcluded]).toEqual([used, s.story.saidMonthly, false]);
      const next = nextQuestion(after, e);
      expect(next.done || next.contra !== 'wallet_turnover').toBe(true);
      // Typed in Filipino: read by the same words as the other follow-ups.
      expect(applyAnswer(s, e, text('benta po yan ng tindahan ko')).contras.wallet_turnover?.status).toBe('resolved');
      expect(applyAnswer(s, e, text('padala lang po yan ng mga kapitbahay')).contras.wallet_turnover?.answer).toBe(
         'other people’s money passing through'
      );
   });
   it('"it is all my income" and no clear answer go to a person, and are not counted as a lie', () => {
      const { s } = toWallet();
      const mine = applyAnswer(s, e, tap('keep'));
      expect(mine.contras.wallet_turnover).toMatchObject({ status: 'unresolved', answer: 'it is all their own income' });
      const d = decide(closeInterview(mine, 'complete'), e, DEFAULT_BARS);
      expect(d.unresolved.some((u) => u.startsWith('Wallet: ₱160,000 in'))).toBe(true);
      expect(d.majorFlags.some((m) => m.startsWith('Does not add up: Wallet:'))).toBe(true);
      expect(blocksAuto(d)).toBe(true);
      const unsure = applyAnswer(applyAnswer(s, e, tap('unsure')), e, tap('unsure'));
      expect(unsure.contras.wallet_turnover?.status).toBe('unresolved');
      // Settled = nothing held against them for it.
      const ok = decide(closeInterview(applyAnswer(s, e, tap('sales')), 'complete'), e, DEFAULT_BARS);
      expect(ok.unresolved.some((u) => u.startsWith('Wallet:'))).toBe(false);
      expect(d.falsehoods.length).toBe(ok.falsehoods.length);
   });
});

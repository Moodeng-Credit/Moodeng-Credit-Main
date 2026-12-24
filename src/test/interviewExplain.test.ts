// Engine 2 and 3 of the income interview (George, 2026-12-24): they explain what we read wrong, and we ask on until it
// makes sense. Everyone here is made up.
import { describe, expect, it } from 'vitest';

import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import {
   applyAnswer,
   applicantStrings,
   type Evidence,
   evidenceOf,
   type ExplainRead,
   type InterviewState,
   MAX_EXTRA,
   MAX_TURNS,
   needsAi,
   needsExplain,
   nextQuestion,
   OPEN_QID,
   type Question,
   type RawAnswer,
   seedState,
   UI_COPY
} from '@/lib/intake/interview';
import { decide, DEFAULT_BARS } from '@/lib/intake/interviewDecide';
import { hasBannedWord } from '@/lib/intake/interviewSignals';
import { resumeState, type SavedStep } from '@/lib/intake/interviewUi';
import { videoRead } from '@/test/interviewSim';

type Ask = Extract<Question, { done: false }>;
const file = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const ANSWERS = (over: Partial<IntakeAnswers> = {}): IntakeAnswers => ({
   work: 'job',
   payday: 'changes',
   worktime: { type: 'full', days: 6 },
   band: 'b20',
   people: 'few',
   proof: file('proof'),
   gcash: file('gcash'),
   bill: file('bill'),
   debts: { has: 'no', who: [], monthly: null, late: null },
   ...over
});
// Two paydays a month (the 5th and the 20th), ₱11,000 each; we first read only half of it.
const PAY_ROWS = ['2026-09-05', '2026-09-20', '2026-10-05', '2026-10-20', '2026-11-05', '2026-11-20'].map((d) => ({ d, php: 11_000 }));
const READS = (php = 11_000): IntakeReads => ({
   proof: {
      path: 't/intake-proof-1.jpg',
      status: 'read',
      readable: true,
      doc_type: 'bank_statement',
      monthly_php: php,
      period_days: 90,
      currency: 'PHP',
      warnings: [],
      pay_rows: PAY_ROWS,
      pay_seen: [{ from: '2026-09-01', to: '2026-11-30' }]
   } as IntakeReads['proof']
});
const NOT_RIGHT = ANSWERS({ mismatch: { v: 'not_right' } as IntakeAnswers['mismatch'] });
const text = (t: string): RawAnswer => ({ kind: 'text', text: t });
const tap = (id: string): RawAnswer => ({ kind: 'option', id });
const read = (over: Partial<ExplainRead> = {}): ExplainRead => ({ reason: 'other', pick: null, ask: null, choices: [], fix: null, ...over });
const ask = (s: InterviewState, e: Evidence) => {
   const q = nextQuestion(s, e, 'en');
   if (q.done) throw new Error(`done: ${q.why}`);
   return q as Ask;
};
const ev = evidenceOf(NOT_RIGHT, READS());
const go = (s: InterviewState, raw: RawAnswer, x?: ExplainRead) => applyAnswer(s, ev, raw, undefined, ev, x);

describe('"That’s not right, let me explain" on the card', () => {
   it('engine 2: the first thing we do is ask what we got wrong, in their own words', () => {
      const q = ask(seedState(NOT_RIGHT, ev, 2), ev);
      expect([q.id, q.kind, q.contra, q.options, q.allowType]).toEqual(['follow:said_vs_shown:t2', 'follow', 'said_vs_shown', [], true]);
      expect(q.text).toBe(UI_COPY.whatWrong.en);
      // The pay we read is in front of them, so they can point at what is missing.
      expect(q.sub).toMatch(/^Money in we saw: .*Nov 20 ₱11,000\. Any language is okay\.$/);
   });
   it('engine 1 (a page from before): the usual question is asked, nothing breaks', () => {
      const s = seedState(NOT_RIGHT, ev);
      expect(s.thread).toBeUndefined();
      expect(JSON.stringify(s)).not.toContain('engine');
   });
   it('the money we saw is shown with the question, so they can point at it', () => {
      const e = evidenceOf(ANSWERS(), READS());
      const s = seedState(ANSWERS(), e, 2);
      let q = nextQuestion(s, e, 'en');
      let cur = s;
      for (let i = 0; i < 12 && !q.done && q.contra !== 'said_vs_shown'; i += 1) {
         cur = applyAnswer(cur, e, q.kind === 'video' ? { kind: 'video', read: videoRead({ english: '', transcript: 'ok' }) } : tap(q.options[0]?.id ?? 'none'), undefined, e);
         q = nextQuestion(cur, e, 'en');
      }
      expect(q.done).toBe(false);
      expect((q as Ask).contra).toBe('said_vs_shown');
      expect((q as Ask).sub).toMatch(/^Money in we saw: .*₱11,000/);
      expect((q as Ask).options.map((o) => o.id)).toContain('not_right');
   });
});

describe('asking on until it makes sense', () => {
   it('several questions on one subject, each one our AI’s next question with its tap answers', () => {
      let s = seedState(NOT_RIGHT, ev, 2);
      s = go(s, text('I have another job'), read({ reason: 'other_account', ask: 'Which app does the second pay come into?', choices: ['Maya', 'My bank'] }));
      const q3 = ask(s, ev);
      expect([q3.id, q3.text, q3.options]).toEqual([
         'follow:said_vs_shown:t3',
         'Which app does the second pay come into?',
         [
            { id: 'c1', label: 'Maya' },
            { id: 'c2', label: 'My bank' }
         ]
      ]);
      s = go(s, tap('c1'), read({ reason: 'other_account', ask: 'About how much comes in there a month?' }));
      const q4 = ask(s, ev);
      expect([q4.id, q4.options]).toEqual(['follow:said_vs_shown:t4', []]);
      s = go(s, text('around 9k'), read({ reason: 'other_account' }));
      expect(s.contras.said_vs_shown).toMatchObject({ status: 'unresolved' });
      const next = nextQuestion(s, ev, 'en');
      expect(next.done || !next.id.startsWith('follow:said_vs_shown')).toBe(true);
   });
   it('it ends: never more than four on one subject, also when our AI always wants another', () => {
      let s = seedState(NOT_RIGHT, ev, 2);
      let n = 0;
      for (let q = nextQuestion(s, ev, 'en'); !q.done && q.id.startsWith('follow:said_vs_shown'); q = nextQuestion(s, ev, 'en')) {
         n += 1;
         s = go(s, text(`answer ${n}`), read({ reason: 'unclear', ask: `And then what, part ${n}?` }));
         if (n > 20) break;
      }
      expect(n).toBeLessThanOrEqual(MAX_TURNS - 1);
      expect(s.extra ?? 0).toBeLessThanOrEqual(MAX_EXTRA);
   });
   it('"I don’t know": the same thing once more with answers to tap, then no pushing', () => {
      const s = go(seedState(NOT_RIGHT, ev, 2), text('ewan ko po'));
      const q = ask(s, ev);
      expect([q.id, q.text, q.options.map((o) => o.id)]).toEqual([
         'follow:said_vs_shown:t3',
         UI_COPY.whichOne.en,
         ['missed', 'proof_right', 'sales', 'cash', 'other_account']
      ]);
      expect(nextQuestion(s, ev, 'fil')).toMatchObject({ text: UI_COPY.whichOne.fil });
      // Still open for a person until they say something.
      expect(s.contras.said_vs_shown).toMatchObject({ status: 'unresolved', answer: 'it is not right' });
      const left = go(s, text('di ko alam'));
      expect(left.contras.said_vs_shown).toMatchObject({ status: 'unresolved', answer: 'it is not right' });
      const next = nextQuestion(left, ev, 'en');
      expect(next.done || !next.id.startsWith('follow:said_vs_shown')).toBe(true);
   });
   it('would rather not say: not asked again', () => {
      for (const t of ['ayoko po sabihin', 'private']) {
         const s = go(seedState(NOT_RIGHT, ev, 2), text(t));
         const q = nextQuestion(s, ev, 'en');
         expect(q.done || !q.id.startsWith('follow:said_vs_shown')).toBe(true);
         expect(s.contras.said_vs_shown).toMatchObject({ status: 'unresolved' });
      }
   });
   it('the answers to tap work like on the first question; "you missed some of my pay" goes to our AI', () => {
      const s = go(seedState(NOT_RIGHT, ev, 2), text('ewan ko po'));
      // The lower figure is right: settled, our AI is not needed.
      expect(needsExplain(s, ev, tap('proof_right'))).toBe(false);
      expect(go(s, tap('proof_right')).contras.said_vs_shown).toMatchObject({ status: 'resolved', answer: 'proof_right' });
      // "Cash" without our AI (it is down): kept as the first question keeps it.
      const first = seedState(ANSWERS(), ev, 2);
      expect(needsExplain(first, ev, tap('cash'))).toBe(needsExplain(s, ev, tap('cash')));
      expect(go(s, tap('cash')).contras.said_vs_shown?.answer).toBe('cash');
      // "You missed some": our AI asks which days; without it, a person looks.
      expect(needsExplain(s, ev, tap('missed'))).toBe(true);
      const asked = go(s, tap('missed'), read({ reason: 'paydays', ask: 'Which days are you paid?' }));
      expect(ask(asked, ev)).toMatchObject({ id: 'follow:said_vs_shown:t4', text: 'Which days are you paid?' });
      expect(go(s, tap('missed')).contras.said_vs_shown).toMatchObject({ status: 'unresolved' });
      const found = go(asked, text('5 and 20'), read({ reason: 'paydays', fix: { php: 22_000, days: [5, 20] } }));
      expect(found.contras.said_vs_shown).toMatchObject({ status: 'resolved' });
   });
   it('our AI down: the words are taken, nothing loops', () => {
      const s = go(seedState(NOT_RIGHT, ev, 2), text('my pay is on the 5th and the 20th'), read({ failed: true, reason: 'unclear' }));
      expect(s.thread).toBeNull();
      expect(s.contras.said_vs_shown?.status).toBe('unresolved');
   });
   it('which answers our AI looks at', () => {
      const s = seedState(NOT_RIGHT, ev, 2);
      expect(needsExplain(s, ev, text('paid on the 5th and 20th'))).toBe(true);
      expect(needsExplain(s, ev, text('idk'))).toBe(false);
      expect(needsExplain(s, ev, tap('skip'))).toBe(false);
      expect(needsExplain(s, ev, { kind: 'video', read: videoRead({ transcript: 'tuwing 5 at 20' }) })).toBe(true);
      expect(needsExplain(s, ev, { kind: 'video', read: null })).toBe(false);
      expect(needsAi(s, ev, text('paid on the 5th and 20th'))).toBe(false);
      expect(needsExplain(seedState(NOT_RIGHT, ev), ev, text('paid on the 5th and 20th'))).toBe(false);
   });
});

describe('the pay found on the paydays they told us', () => {
   const fixed = go(seedState(NOT_RIGHT, ev, 2), text('sahod ko tuwing 5 at 20'), read({ reason: 'paydays', fix: { php: 22_000, days: [5, 20] } }));
   it('the gap is gone, nothing more is asked about it', () => {
      expect(fixed.story.shownFix).toBe(22_000);
      expect(fixed.contras.said_vs_shown?.status).toBe('resolved');
      const q = nextQuestion(fixed, ev, 'en');
      expect(q.done || q.contra !== 'said_vs_shown').toBe(true);
   });
   it('a person still decides, and sees both figures', () => {
      const d = decide(fixed, ev, DEFAULT_BARS);
      expect(d.route).toBe('person');
      expect(d.personWhy.join(' | ')).toContain('paid on day 5 and 20');
      expect(d.personWhy.join(' | ')).toContain('₱22,000');
      expect(d.personWhy.join(' | ')).toContain('₱11,000');
   });
   it('proof that is not theirs proves nothing, whatever they explain', () => {
      const none = { ...ev, provenPhp: null };
      const d = decide(fixed, none, DEFAULT_BARS);
      expect(d.provenPhp ?? null).toBeNull();
   });
   it('explaining is never "changed their story"', () => expect(fixed.changed ?? 0).toBe(seedState(NOT_RIGHT, ev, 2).changed ?? 0));
});

describe('words alone', () => {
   it('never clear the gap and never reject: a person reads what they said', () => {
      const s = go(seedState(NOT_RIGHT, ev, 2), text('the rest is cash'), read({ reason: 'cash' }));
      const d = decide(s, ev, DEFAULT_BARS);
      expect(d.route).toBe('person');
      expect(d.personWhy.join(' | ')).toMatch(/cash/i);
      expect(d.personWhy.join(' | ')).not.toMatch(/did not answer|unanswered/i);
   });
});

describe('the open question at the end (engine 3)', () => {
   const finish = (engine: 2 | 3) => {
      const a = ANSWERS({ band: 'b10' });
      const e = evidenceOf(a, READS(12_000));
      let s = seedState(a, e, engine);
      const ids: string[] = [];
      for (let q = nextQuestion(s, e, 'en'); !q.done && ids.length < 30; q = nextQuestion(s, e, 'en')) {
         ids.push(q.id);
         const raw: RawAnswer =
            q.id === OPEN_QID
               ? tap('skip')
               : q.kind === 'video'
                 ? { kind: 'video', read: videoRead({ transcript: 'ok', english: 'ok' }) }
                 : q.options.length
                   ? tap(q.options[0].id)
                   : tap('none');
         s = applyAnswer(s, e, raw, undefined, e);
      }
      return { ids, s, end: nextQuestion(s, e, 'en') };
   };
   it('comes last, once, and "nothing to ask" ends it', () => {
      const { ids, end } = finish(3);
      expect(ids.filter((x) => x === OPEN_QID)).toEqual([OPEN_QID]);
      expect(ids.at(-1)).toBe(OPEN_QID);
      expect(end.done).toBe(true);
   });
   it('engine 2 has none', () => expect(finish(2).ids).not.toContain(OPEN_QID));
});

describe('a reload in the middle', () => {
   const step = (seq: number, qid: string, over: Partial<SavedStep>): SavedStep => ({
      seq,
      qid,
      kind: 'follow',
      fact: null,
      raw: null,
      option_id: null,
      ms: 1,
      video: false,
      retakes: null,
      pub: null,
      ...over
   });
   const first = step(1, 'follow:said_vs_shown:t2', {
      raw: 'another account',
      pub: { explain: read({ reason: 'other_account', ask: 'Which account is it?', choices: ['Maya', 'BPI'] }) }
   });
   it('goes on at the same question with the same words', () => {
      const r = resumeState(NOT_RIGHT, READS(), [first], 2);
      const q = ask(r.state, r.ev);
      expect([r.used, r.unread, q.id, q.text, q.options.length]).toEqual([1, null, 'follow:said_vs_shown:t3', 'Which account is it?', 2]);
   });
   it('reloaded while she was still looking: that answer is named, so the look is finished first', () => {
      expect(resumeState(NOT_RIGHT, READS(), [{ ...first, pub: null }], 2).unread).toBe(1);
      expect(resumeState(NOT_RIGHT, READS(), [{ ...first, pub: null }], 1).unread).toBeNull();
   });
   it('her look reached the server but not the phone: the server follows what the phone did', () => {
      // The phone went on without it, to the next question.
      const alone = resumeState(NOT_RIGHT, READS(), [{ ...first, pub: null }], 2);
      const next = ask(alone.state, alone.ev);
      const after = step(2, next.id, { kind: next.kind, option_id: next.options[0]?.id ?? 'none', fact: next.fact });
      const r = resumeState(NOT_RIGHT, READS(), [first, after], 2);
      expect(r.used).toBe(2);
   });
});

it('every new word they can see is clean, in both languages', () => {
   const all = applicantStrings();
   for (const t of [UI_COPY.notRight, UI_COPY.whatWrong, UI_COPY.ownWords, UI_COPY.weSaw]) expect(all).toContain(t.en);
   for (const t of all) expect([t, hasBannedWord(t)]).toEqual([t, null]);
});

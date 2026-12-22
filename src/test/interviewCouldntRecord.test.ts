// 3.10 addendum 2 (owner-approved 2026-11-30): for tiers 1–2 a video question answered only by typing does not
// satisfy the video ask — no auto ✅, the status note "couldn't record", a person decides. Typed text is kept.
import { describe, expect, it } from 'vitest';

import { applyAnswer, emptyState, type Evidence, type InterviewState, nextQuestion, type RawAnswer } from '@/lib/intake/interview';
import { COULDNT_RECORD, decide, NO_SHOW_VIDEO } from '@/lib/intake/interviewDecide';
import { proven, videoRead } from '@/test/interviewSim';

/** Answers every question; `fail` = the video ids whose first recording does not work (then they type). */
const run = (e: Evidence, fail: string[] = []) => {
   let s: InterviewState = emptyState();
   const failed = new Set<string>();
   for (let i = 0; i < 30; i += 1) {
      const q = nextQuestion(s, e, 'en');
      if (q.done) break;
      let raw: RawAnswer;
      if (q.kind === 'video' && q.video && fail.includes(q.video) && !failed.has(q.video)) {
         failed.add(q.video);
         raw = { kind: 'video', read: null, retakes: 0 };
      } else if (q.kind === 'video' && q.video && failed.has(q.video)) raw = { kind: 'text', text: 'cashier sa grocery, sahod kinsenas' };
      else if (q.kind === 'video') raw = { kind: 'video', read: videoRead({ work: 'cashier', pattern: 'd1530' }), retakes: 0 };
      else if (q.kind === 'photo') raw = { kind: 'option', id: 'none' };
      else raw = { kind: 'option', id: q.options[0]?.id ?? 'unsure' };
      s = applyAnswer(s, e, raw);
   }
   return s;
};

describe('couldn’t record (tiers 1–2)', () => {
   it('a tier 2 video question answered only by typing: person, status note, typed text kept', () => {
      const s = run(proven(12_000), ['v_work']);
      expect(s.video.typed).toBe(1);
      expect(s.flags).toContain('typed_instead_of_video');
      const d = decide(s, proven(12_000));
      expect(d.route).toBe('person');
      expect(d.personWhy).toContain(COULDNT_RECORD);
      expect(d.flags).toContain('couldnt_record');
      // Not a major flag: the help rounds and the "explore" slot stay open.
      expect(d.majorFlags).not.toContain(COULDNT_RECORD);
   });
   it('tier 1 too', () => {
      const d = decide(run(proven(8_000), ['v_pay']), proven(8_000));
      expect([d.route, d.personWhy.includes(COULDNT_RECORD)]).toEqual(['person', true]);
   });
   it('every video really recorded (also one that first failed, then recorded): no note', () => {
      const d = decide(run(proven(12_000)), proven(12_000));
      expect(d.personWhy).not.toContain(COULDNT_RECORD);
      expect(d.flags).not.toContain('couldnt_record');
   });
   it('tier 3 and up: typing after a failed recording is not this rule', () => {
      const s = run(proven(17_000), ['v_workpay']);
      expect(s.video.typed).toBe(1);
      expect(decide(s, proven(17_000)).personWhy).not.toContain(COULDNT_RECORD);
   });
});

// RULE (George 2026-12-22, docs/VIDEO_RULE.md): no video that shows where they earn = a person asks for it before a yes.
describe('the "show us where you earn" video never came', () => {
   /** Every answer given; the show-me video is sent `misses` times with nothing usable, then properly. */
   const runShow = (misses: number) => {
      const e = proven(12_000);
      let s: InterviewState = emptyState();
      let asked = 0;
      for (let i = 0; i < 40; i += 1) {
         const q = nextQuestion(s, e, 'en');
         if (q.done) break;
         let raw: RawAnswer;
         if (q.kind === 'video' && q.video === 'v_show') {
            raw = { kind: 'video', read: asked < misses ? null : videoRead({ work: 'cashier' }), retakes: 0 };
            asked += 1;
         } else if (q.kind === 'video')
            // One base video never works, so not everything is settled early and the show-me video is really asked.
            raw = { kind: 'video', read: q.video === 'v_costs' ? null : videoRead({ work: 'cashier', pattern: 'd1530' }), retakes: 0 };
         else if (q.kind === 'photo') raw = { kind: 'option', id: 'none' };
         else raw = { kind: 'option', id: q.options[0]?.id ?? 'unsure' };
         s = applyAnswer(s, e, raw);
      }
      return { d: decide(s, e), asked };
   };
   it('never sent: a person decides, with the reason; not a major flag', () => {
      const { d, asked } = runShow(99);
      expect(asked).toBeGreaterThan(0);
      expect([d.route, d.personWhy.includes(NO_SHOW_VIDEO), d.majorFlags.includes(NO_SHOW_VIDEO)]).toEqual(['person', true, false]);
   });
   it('sent: no note', () => {
      const { d, asked } = runShow(0);
      expect(asked).toBe(1);
      expect(d.personWhy).not.toContain(NO_SHOW_VIDEO);
   });
});

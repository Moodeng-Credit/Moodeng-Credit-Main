// "I couldn't hear you, record again" (George, 2026-12-16): our AI listened to a recorded answer and made out no
// words. The same question once more, then typing; on a phone we cannot hear, typing is offered at once on the next
// videos. Nobody is ever kept on a question, and reads saved before this change replay exactly as they did.
import { describe, expect, it } from 'vitest';

import { linesOf, notHeardOf } from '@/app/screen/intake/interviewCards/look';
import {
   applyAnswer,
   emptyState,
   type Evidence,
   type InterviewState,
   limitsOf,
   MAX_VIDEO_TRIES,
   micFails,
   nextQuestion,
   type Question,
   type RawAnswer,
   VIDEO_COPY
} from '@/lib/intake/interview';
import { resumeState, type SavedStep } from '@/lib/intake/interviewUi';
import { proven, videoRead } from '@/test/interviewSim';

type Ask = Extract<Question, { done: false }>;
const LOW = proven(12_000);
const unheard: RawAnswer = { kind: 'video', read: videoRead({ answers: false, heard: false, transcript: '', seconds: 0 }), retakes: 0 };
const heard: RawAnswer = { kind: 'video', read: videoRead({ work: 'cashier', pattern: 'd1530' }), retakes: 0 };
const notRead: RawAnswer = { kind: 'video', read: null, retakes: 0 };
const typed: RawAnswer = { kind: 'text', text: 'cashier sa grocery, sahod kinsenas' };
const ask = (s: InterviewState, e: Evidence = LOW) => nextQuestion(s, e, 'en') as Ask;
/** Answers everything that is not a video until the next one is asked. */
const toVideo = (s0: InterviewState, e: Evidence = LOW): InterviewState => {
   let s = s0;
   for (let i = 0; i < 12; i += 1) {
      const q = nextQuestion(s, e, 'en');
      if (q.done || q.kind === 'video') return s;
      s = applyAnswer(s, e, { kind: 'option', id: q.kind === 'photo' ? 'none' : (q.options[0]?.id ?? 'unsure') });
   }
   return s;
};

describe('a recording with no words in it', () => {
   const start = toVideo(emptyState());
   it('once: the same question in the same words, one more recording, never counted as a wrong answer', () => {
      const q1 = ask(start);
      expect([q1.kind, q1.video, notHeardOf(q1, start)]).toEqual(['video', 'v_work', null]);
      const s = applyAnswer(start, LOW, unheard);
      const q2 = ask(s);
      expect([q2.id, q2.text, q2.allowVideo]).toEqual([q1.id, q1.text, true]);
      expect(notHeardOf(q2, s)).toBe('again');
      expect(linesOf(q2, q2.text, 'en', 'again').map((l) => l.text)).toEqual([
         'I couldn’t hear you. Turn off the TV, hold the phone close and record again.',
         VIDEO_COPY.v_work[0].en
      ]);
      expect(s.last?.parsed).toBe('not heard');
   });
   it('then heard: done, as any answer', () => {
      const s = applyAnswer(applyAnswer(start, LOW, unheard), LOW, heard);
      expect(s.vids.v_work).toMatchObject({ done: true, ok: true, unheard: 1 });
      expect([s.video.typed, micFails(s)]).toEqual([0, false]);
   });
   it('twice: only typing is left for it, and typing ends it', () => {
      const s = applyAnswer(applyAnswer(start, LOW, unheard), LOW, unheard);
      const q = ask(s);
      expect([q.id, q.allowVideo, q.allowType, notHeardOf(q, s)]).toEqual(['video:v_work', false, true, 'type']);
      const after = applyAnswer(s, LOW, typed);
      expect(after.vids.v_work).toMatchObject({ done: true, ok: true });
      expect(after.story.workKind).not.toBeNull();
      expect([after.video.typed, after.flags.includes('typed_instead_of_video')]).toEqual([1, true]);
      // Words we cannot use, nothing at all, "not sure", or even another recording: it is over too.
      const last: RawAnswer[] = [
         { kind: 'text', text: 'hahaha' },
         { kind: 'text', text: '' },
         { kind: 'text', text: 'ewan ko' },
         unheard,
         notRead,
         heard
      ];
      for (const raw of last) expect(applyAnswer(s, LOW, raw).vids.v_work?.done).toBe(true);
   });
   it('a phone we could not hear twice: the next video offers typing at once, and asks for one recording at most', () => {
      const s = toVideo(applyAnswer(applyAnswer(applyAnswer(start, LOW, unheard), LOW, unheard), LOW, typed));
      const q = ask(s);
      expect([q.id, q.allowVideo, q.allowType, notHeardOf(q, s)]).toEqual(['video:v_pay', true, true, null]);
      // Typed straight away: done, also when we cannot use the words.
      expect(applyAnswer(s, LOW, { kind: 'text', text: 'hmm' }).vids.v_pay?.done).toBe(true);
      // Recorded again with no words: typing only.
      const t = applyAnswer(s, LOW, unheard);
      expect([ask(t).id, ask(t).allowVideo, notHeardOf(ask(t), t)]).toEqual(['video:v_pay', false, 'type']);
      expect(applyAnswer(t, LOW, typed).vids.v_pay?.done).toBe(true);
   });
   it('not heard, then not read (our AI down, or the upload failed): they can type it', () => {
      for (const raw of [notRead, { kind: 'text', text: '' } as RawAnswer]) {
         const s = applyAnswer(applyAnswer(start, LOW, unheard), LOW, raw);
         expect([ask(s).id, notHeardOf(ask(s), s)]).toEqual(['video:v_work', 'type']);
      }
      // Our AI down both times (nobody listened): today's way, on to the next question.
      const down = applyAnswer(applyAnswer(start, LOW, notRead), LOW, notRead);
      expect(down.vids.v_work).toEqual({ tries: 2, done: true, ok: false, failed: true });
   });
   it('the show-me video: asked once more, never typed, then on', () => {
      let s = start;
      for (let i = 0; i < 12; i += 1) {
         const q = nextQuestion(s, LOW, 'en');
         if (q.done || q.video === 'v_show') break;
         s = applyAnswer(
            s,
            LOW,
            q.kind === 'video' ? heard : { kind: 'option', id: q.kind === 'photo' ? 'none' : (q.options[0]?.id ?? 'unsure') }
         );
      }
      const s1 = nextQuestion(s, LOW, 'en');
      if (s1.done || s1.video !== 'v_show') return; // answered early: nothing to check on this path
      const once = applyAnswer(s, LOW, unheard);
      expect([ask(once).video, ask(once).allowType, notHeardOf(ask(once), once)]).toEqual(['v_show', false, 'again']);
      expect(applyAnswer(once, LOW, unheard).vids.v_show?.done).toBe(true);
   });
   it('never stuck: every way of not being heard ends within the limit, each question at most 3 times', () => {
      const ways: RawAnswer[][] = [
         [unheard],
         [unheard, notRead],
         [notRead, unheard],
         [unheard, unheard, typed],
         [unheard, { kind: 'text', text: '' }],
         [unheard, heard]
      ];
      for (const php of [8_000, 12_000, 17_000, 22_400, 30_000])
         for (const way of ways) {
            const e = proven(php);
            let s = emptyState();
            const seen: Record<string, number> = {};
            let n = 0;
            for (; n < 40; n += 1) {
               const q = nextQuestion(s, e, 'en');
               if (q.done) break;
               const at = (seen[q.id] = (seen[q.id] ?? 0) + 1);
               if (q.kind === 'video') {
                  expect(at).toBeLessThanOrEqual(MAX_VIDEO_TRIES + 1);
                  // Always something to do: record, or type.
                  expect(q.allowVideo || q.allowType).toBe(true);
                  s = applyAnswer(s, e, q.allowVideo ? way[(at - 1) % way.length] : typed);
               } else s = applyAnswer(s, e, { kind: 'option', id: q.kind === 'photo' ? 'none' : (q.options[0]?.id ?? 'unsure') });
            }
            expect(nextQuestion(s, e, 'en').done).toBe(true);
            expect(s.asked).toBeLessThanOrEqual(limitsOf(s, e).total);
         }
   });
   it('a read saved before this change (no mark) replays as it did: the simpler wording, then on', () => {
      const old: RawAnswer = { kind: 'video', read: videoRead({ answers: false, transcript: '', seconds: 0 }), retakes: 0 };
      const s = applyAnswer(start, LOW, old);
      expect(s.vids.v_work).toEqual({ tries: 1, done: false, ok: false, failed: false });
      expect([ask(s).text, ask(s).allowType, notHeardOf(ask(s), s)]).toEqual([VIDEO_COPY.v_work[1].en, false, null]);
      expect(applyAnswer(s, LOW, old).vids.v_work).toEqual({ tries: 2, done: true, ok: false, failed: false });
   });
   it('after a reload they come back to the same step', () => {
      const reads = {
         proof: {
            path: 'x',
            status: 'read',
            readable: true,
            doc_type: 'payslip',
            monthly_php: 12_000,
            period_days: 30,
            currency: 'PHP',
            warnings: []
         }
      } as never;
      const answers = { work: 'job', band: 'b10', proof: { files: [] } } as never;
      const steps: SavedStep[] = [];
      let { state, ev } = resumeState(answers, reads, steps);
      for (let i = 0; i < 12; i += 1) {
         const q = nextQuestion(state, ev, 'en');
         if (q.done) break;
         const base = { seq: i + 1, qid: q.id, kind: q.kind, fact: q.fact, ms: 1, retakes: 0 };
         const step: SavedStep =
            q.kind === 'video' && q.allowVideo
               ? { ...base, raw: null, option_id: null, video: true, pub: { read: unheard.kind === 'video' ? unheard.read : null } }
               : q.kind === 'video'
                 ? { ...base, raw: 'cashier sa grocery', option_id: null, video: false, pub: null }
                 : { ...base, raw: null, option_id: q.kind === 'photo' ? 'none' : (q.options[0]?.id ?? 'unsure'), video: false, pub: null };
         steps.push(step);
         const again = resumeState(answers, reads, steps);
         expect(again.used).toBe(steps.length);
         state = again.state;
         ev = again.ev;
      }
      expect(steps.filter((x) => x.qid === 'video:v_work').map((x) => x.video)).toEqual([true, true, false]);
      expect(nextQuestion(state, ev, 'en').done).toBe(true);
   });
});

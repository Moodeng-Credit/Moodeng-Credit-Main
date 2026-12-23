import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import { nextQuestion } from '@/lib/intake/interview';
import { decide } from '@/lib/intake/interviewDecide';
import {
   afterCards,
   interviewClipPath,
   PHOTO_CARD,
   progressText,
   rawFromStep,
   resumeState,
   type SavedStep
} from '@/lib/intake/interviewUi';

const TOKEN = 'a'.repeat(32);
const file = (card: string) => ({ files: [{ path: `${TOKEN}/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const ANSWERS: IntakeAnswers = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b20',
   proof: file('proof'),
   debts: { has: 'no', who: [], monthly: null, late: null }
};
const READS: IntakeReads = {
   proof: {
      path: `${TOKEN}/intake-proof-1.jpg`,
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 22_400,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   }
};
const step = (seq: number, qid: string, x: Partial<SavedStep>): SavedStep => ({
   seq,
   qid,
   kind: qid.split(':')[0],
   fact: null,
   raw: null,
   option_id: null,
   ms: 1000,
   video: false,
   retakes: null,
   pub: null,
   ...x
});

describe('the switch: off = today’s flow', () => {
   it('skips unless the server says the interview is on for this pre-screening', () => {
      expect(afterCards({ on: false })).toBe('skip');
      expect(afterCards({ on: false, status: 'done' })).toBe('skip');
      expect(afterCards(null)).toBe('skip');
      expect(afterCards({})).toBe('skip');
      expect(afterCards({ on: true, steps: [] }, true)).toBe('skip'); // the call failed
      expect(afterCards({ on: 'yes' } as unknown as { on: boolean })).toBe('skip');
      expect(afterCards({ on: true, steps: [] })).toBe('run');
   });
   it('the income cards only show the interview after the last card, and finish as before when it calls back', () => {
      const src = readFileSync('src/app/screen/intake/IntakeFlow.tsx', 'utf8');
      // The only changes to the copied file are marked hooks.
      expect(src.match(/HOOK income interview|HOOK: income interview/g)?.length).toBe(6);
      // Loaded only when it is on (its styles and art come with it).
      expect(src).toContain("const InterviewFlow = lazyPage(() => import('@/app/screen/intake/InterviewFlow'));");
      // "Not yet" applicants never get the interview.
      // (the phone knows "Not yet" from the answers alone; the end itself comes from the server)
      expect(src).toContain('const notYet = notYetReason(visibleAnswers(answers, reads));');
      expect(src).toContain('const noInterview = !token || !interview || notYet !== null;');
      // Off is instant: the page reads the flag from the start reply it already has and never mounts the interview.
      const page = readFileSync('src/app/screen/page.tsx', 'utf8');
      expect(page).toContain('setInterviewOn(res.interview === true);');
      expect(page).toContain('interview={interviewOn}');
      expect(page).toContain('recorder={AnswerRecorder}');
      expect(src).toContain('if (nav.done && (interviewed || noInterview)) onFinish({ notYet: notYet !== null, notYetReason: notYet }, { answers, reads });');
      expect(src).toContain('if (nav.done && token && !noInterview && !interviewed)');
      const flow = readFileSync('src/app/screen/intake/InterviewFlow.tsx', 'utf8');
      expect(flow).toContain("if (afterCards(r, r === null) === 'skip') {");
      // Nothing team-only is ever rendered.
      expect(flow).not.toMatch(/decide\(|teamCardLines|rank_score|\.tier\b|interviewScore/);
   });
});

describe('resuming where they left off', () => {
   it('rebuilds the state from their saved steps: the next question is the one after the last answered', () => {
      const none = resumeState(ANSWERS, READS, []);
      expect(nextQuestion(none.state, none.ev)).toMatchObject({ id: 'fact:proof_own' });
      const one = resumeState(ANSWERS, READS, [step(1, 'fact:proof_own', { option_id: 'mine_recent' })]);
      expect([one.used, one.state.asked]).toEqual([1, 1]);
      expect(nextQuestion(one.state, one.ev)).toMatchObject({ id: 'fact:household', progress: { n: 2, of: 2 } });
      const two = resumeState(ANSWERS, READS, [
         step(2, 'fact:household', { raw: 'asawa at 2 anak' }),
         step(1, 'fact:proof_own', { option_id: 'mine_recent' })
      ]);
      expect(nextQuestion(two.state, two.ev)).toEqual({ done: true, why: 'complete' });
      expect(decide(two.state, two.ev).facts.household.value).toBe('many');
   });
   it('uses the AI read the server stored, skips steps that no longer fit, and ignores help asks', () => {
      const ai = resumeState(ANSWERS, READS, [
         step(1, 'fact:proof_own', {
            raw: 'yung galing sa hr namin',
            pub: { ai: { fact: 'proof_own', value: 'mine_recent', answered: true, off_topic: false, note: '' } }
         })
      ]);
      expect(ai.state.facts.proof_own).toMatchObject({ status: 'said', value: 'mine_recent', via: 'ai' });
      const odd = resumeState(ANSWERS, READS, [step(1, 'fact:kept', { raw: '90k' }), step(101, 'help:bill', { option_id: 'cant' })]);
      expect([odd.used, odd.state.story.saidMonthly]).toEqual([0, 22_400]);
   });
   it('raw answers by kind', () => {
      expect(rawFromStep(step(1, 'fact:kept', { raw: '12k', ms: 5 }))).toEqual({ kind: 'text', text: '12k', ms: 5 });
      expect(rawFromStep(step(1, 'fact:source', { option_id: 'job' }))).toEqual({ kind: 'option', id: 'job', ms: 1000 });
      expect(rawFromStep(step(1, 'photo:history', { option_id: 'photo_read' }))).toEqual({ kind: 'photo', ok: true, ms: 1000 });
      expect(rawFromStep(step(1, 'video:v_work', { video: true, retakes: 2 }))).toEqual({
         kind: 'video',
         read: null,
         retakes: 2,
         ms: 1000
      });
   });
});

describe('small pieces', () => {
   it('progress, upload cards, clip paths', () => {
      expect(progressText('{n} of about {of}', 2, 5)).toBe('2 of about 5');
      expect(progressText('{n} sa mga {of}', 2, 5)).toBe('2 sa mga 5');
      expect(PHOTO_CARD).toEqual({ proof: 'proof', history: 'gcash', bill: 'bill', other_account: 'extra' });
      expect(interviewClipPath(TOKEN, 'v_work', 'video/webm', 'id1')).toBe(`${TOKEN}/interview-v_work-id1.webm`);
      expect(interviewClipPath(TOKEN, '../x', 'video/mp4', 'id1')).toBe(`${TOKEN}/interview-x-id1.mp4`);
   });
});

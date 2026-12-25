import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
   claimStuckNote,
   interviewProblemOf,
   isInterviewScreen,
   noteInterviewStep,
   reportSignupStuck,
   resetSignupStuck,
   RETRY_AFTER_MS,
   SAME_AGAIN_MS,
   SCREEN_SETTLE_MS
} from '@/lib/signupStuck';

const supa = vi.hoisted(() => {
   const state = { signedIn: true };
   return {
      state,
      rpc: vi.fn(async () => ({ data: true, error: null })),
      getSession: vi.fn(async () => ({ data: { session: state.signedIn ? { user: { id: 'borrower-a' } } : null } }))
   };
});

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: supa.rpc, auth: { getSession: supa.getSession } })
}));

const settle = async () => {
   await Promise.resolve();
   await Promise.resolve();
   await Promise.resolve();
};

beforeEach(() => {
   vi.useFakeTimers();
   resetSignupStuck();
   supa.rpc.mockClear();
   supa.getSession.mockClear();
   supa.state.signedIn = true;
});
afterEach(() => vi.useRealTimers());

describe('signup stuck notes for the team', () => {
   it('knows a screen from an event', () => {
      expect(isInterviewScreen('intro')).toBe(true);
      expect(isInterviewScreen('q:job_photo1')).toBe(true);
      expect(isInterviewScreen('intake:proof')).toBe(true);
      for (const yes of [
         'interview:video:v_work',
         'interview:fact:household',
         'interview:follow:said_vs_shown',
         'interview:follow:said_vs_shown:t2',
         'video',
         'first_loan',
         'papers_agreement',
         'q:freetime_money',
         'q:gaming'
      ])
         expect(isInterviewScreen(yes)).toBe(true);
      for (const not of [
         'loading',
         'resume',
         'signup',
         'facebook',
         'waiting',
         'sending',
         'mic_test',
         'record_problem',
         'sound_test',
         '',
         'intake:gcash:read',
         'interview:start',
         'interview:back',
         'interview:done',
         'interview:video_fallback',
         'interview:video_fail',
         'interview:video_silent',
         'papers_agreement_signed',
         'intake_end',
         'intake_end:held',
         'intake_remind_later'
      ])
         expect(isInterviewScreen(not)).toBe(false);
   });

   it('names camera and sound problems', () => {
      expect(interviewProblemOf('record_problem', { reason: 'denied' })).toBe('camera_denied');
      expect(interviewProblemOf('record_problem', { reason: 'timeout' })).toBe('camera_timeout');
      expect(interviewProblemOf('record_problem', { reason: 'picker_blocked' })).toBe('picker_blocked');
      expect(interviewProblemOf('record_problem', {})).toBe('camera_problem');
      expect(interviewProblemOf('clip_unheard_again', { heard: false })).toBe('not_heard');
      expect(interviewProblemOf('clip_unheard_again', { heard: true })).toBeNull();
      expect(interviewProblemOf('sound_test', { result: 'none' })).toBe('sound_none');
      expect(interviewProblemOf('sound_test', { result: 'hard' })).toBe('sound_hard');
      expect(interviewProblemOf('sound_test', { result: 'ok' })).toBeNull();
      expect(interviewProblemOf('q:job')).toBeNull();
   });

   it('names them in the follow-up interview too, which has its own event names', () => {
      const fail = (reason?: string) => interviewProblemOf('interview:video_fail', { reason });
      expect(fail('denied')).toBe('camera_denied');
      expect(fail('timeout')).toBe('camera_timeout');
      for (const other of ['no_recorder', 'no_camera', 'busy', 'empty', 'preview', 'error', undefined])
         expect(fail(other)).toBe('camera_problem');
      expect(interviewProblemOf('interview:video_silent', { tries: 1 })).toBe('not_heard');
      expect(interviewProblemOf('interview:video_unheard', { tries: 1 })).toBe('not_heard');
      expect(interviewProblemOf('interview:video_unheard_again', { heard: false })).toBe('not_heard');
      expect(interviewProblemOf('interview:video_unheard_again', { heard: true })).toBeNull();
      expect(interviewProblemOf('interview:video_heard')).toBeNull();
      expect(interviewProblemOf('interview:video:v_work')).toBeNull();
   });

   it('names a follow-up interview that would not load', () => {
      expect(interviewProblemOf('interview:start_failed')).toBe('questions_not_loaded');
      expect(interviewProblemOf('interview:start_skipped', { fails: 3 })).toBe('questions_skipped');
      expect(interviewProblemOf('interview:start', { resumed: 0 })).toBeNull();
   });

   it('sends a note that did not get through once more, never an old screen', async () => {
      supa.rpc.mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
      noteInterviewStep('interview:start_failed');
      reportSignupStuck('interview', 'screen', 'q:job');
      await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS * 4);
      const reasons = (supa.rpc.mock.calls as unknown as Array<[string, Record<string, unknown>]>).map(([, a]) => a.p_reason);
      expect(reasons).toEqual(['questions_not_loaded', 'screen', 'questions_not_loaded']);
      supa.rpc.mockResolvedValue({ data: true, error: null });
   });

   it('does not send the same note twice within 30 seconds', () => {
      expect(claimStuckNote('contact', 'not_opened', 'connect', 1_000)).toBe(true);
      expect(claimStuckNote('contact', 'not_opened', 'connect', 1_000 + SAME_AGAIN_MS - 1)).toBe(false);
      expect(claimStuckNote('contact', 'bounced', 'connect', 2_000)).toBe(true);
      expect(claimStuckNote('contact', 'not_opened', 'connect', 1_000 + SAME_AGAIN_MS)).toBe(true);
   });

   it('tells a screen again when they go back to it', () => {
      expect(claimStuckNote('interview', 'screen', 'q:job', 1_000)).toBe(true);
      expect(claimStuckNote('interview', 'screen', 'q:job', 2_000)).toBe(false);
      expect(claimStuckNote('interview', 'screen', 'q:job_photo1', 5_000)).toBe(true);
      expect(claimStuckNote('interview', 'screen', 'q:job', 9_000)).toBe(true);
   });

   it('a failing server call is swallowed', async () => {
      supa.rpc.mockRejectedValueOnce(new Error('offline'));
      supa.getSession.mockRejectedValueOnce(new Error('no session'));
      expect(() => reportSignupStuck('contact', 'not_opened', 'connect')).not.toThrow();
      expect(() => reportSignupStuck('contact', 'timeout', 'connect')).not.toThrow();
      await settle();
   });

   it('tells the server once, with the phone it happened on', async () => {
      reportSignupStuck('contact', 'not_opened', 'connect');
      reportSignupStuck('contact', 'not_opened', 'connect');
      await settle();
      expect(supa.rpc).toHaveBeenCalledTimes(1);
      const [name, args] = supa.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
      expect(name).toBe('report_signup_stuck');
      expect(args).toMatchObject({ p_step: 'contact', p_reason: 'not_opened', p_detail: 'connect' });
      expect(String(args.p_browser)).toContain(' · ');
   });

   it('stays silent for someone who is not signed in', async () => {
      supa.state.signedIn = false;
      reportSignupStuck('contact', 'timeout', 'connect');
      await settle();
      expect(supa.rpc).not.toHaveBeenCalled();
   });

   it('writes the interview screen only once they have stayed on it', async () => {
      noteInterviewStep('intake:side');
      vi.advanceTimersByTime(500);
      noteInterviewStep('intake:band');
      vi.advanceTimersByTime(500);
      noteInterviewStep('q:job_photo1');
      vi.advanceTimersByTime(SCREEN_SETTLE_MS - 1);
      await settle();
      expect(supa.rpc).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      await settle();
      expect(supa.rpc).toHaveBeenCalledTimes(1);
      expect((supa.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]).toMatchObject({
         p_step: 'interview',
         p_reason: 'screen',
         p_detail: 'q:job_photo1'
      });
   });

   it('tells a camera problem at once and ignores events that are not screens', async () => {
      noteInterviewStep('mic_test', { group: 'a' });
      noteInterviewStep('waiting');
      vi.advanceTimersByTime(SCREEN_SETTLE_MS);
      await settle();
      expect(supa.rpc).not.toHaveBeenCalled();
      noteInterviewStep('record_problem', { reason: 'denied' });
      await settle();
      expect(supa.rpc).toHaveBeenCalledTimes(1);
      expect((supa.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]).toMatchObject({
         p_step: 'interview',
         p_reason: 'camera_denied',
         p_detail: null
      });
   });
});

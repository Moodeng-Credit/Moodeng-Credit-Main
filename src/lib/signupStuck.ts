import { describeBrowser } from '@/lib/attribution';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Where a person got stuck while signing up, told to the server so the team can see it (database function
// report_signup_stuck, table signup_stuck_reports). Before this the reason lived only in PostHog.
//
// Called at the moment the person is stuck (Messenger did not open, reminders will not turn on, a camera
// problem) and when they reach a new interview screen. Never when the app starts. It is a note for the team
// only: nothing here changes what the person can do, and a failed call is ignored.
export type StuckStep = 'contact' | 'reminders' | 'interview';

/** The same note is not sent twice within this long. */
export const SAME_AGAIN_MS = 30_000;
/** They must stay on an interview screen this long before it counts as "the screen they are on". */
export const SCREEN_SETTLE_MS = 2_500;
/** A note that did not get through is sent once more after this long. */
export const RETRY_AFTER_MS = 30_000;

const lastSent = new Map<string, { detail: string | null; at: number }>();
let screenTimer: ReturnType<typeof setTimeout> | null = null;

/** For tests. */
export const resetSignupStuck = () => {
   lastSent.clear();
   if (screenTimer !== null) clearTimeout(screenTimer);
   screenTimer = null;
};

/** True when this exact note may go out now (and remembers that it did). Pure but for the clock. */
export const claimStuckNote = (step: StuckStep, reason: string, detail: string | null, now = Date.now()): boolean => {
   // One slot per kind of note, as on the server. The detail is compared with the LAST one sent, so going
   // back to an earlier interview screen is told again.
   const key = `${step}|${reason}`;
   const last = lastSent.get(key);
   if (last && last.detail === detail && now - last.at < SAME_AGAIN_MS) return false;
   lastSent.set(key, { detail, at: now });
   return true;
};

export const reportSignupStuck = (step: StuckStep, reason: string, detail: string | null = null): void => {
   if (!claimStuckNote(step, reason, detail)) return;
   const send = async (last: boolean) => {
      let failed = false;
      try {
         const client = getSupabaseBrowserClient();
         // The function only takes notes from a signed-in person: skip the call for everyone else.
         const { data } = await client.auth.getSession();
         if (!data.session) return;
         const { browser, os } = describeBrowser();
         const { error } = await client.rpc('report_signup_stuck', {
            p_step: step,
            p_reason: reason,
            p_detail: detail,
            p_browser: `${os} · ${browser}`
         });
         failed = Boolean(error);
      } catch {
         // A note for the team must never break the page.
         failed = true;
      }
      // Often the connection itself is the problem: once more, a little later. Not for a screen (an old one must
      // not replace the screen they are on by then).
      if (failed && !last && reason !== 'screen') setTimeout(() => void send(true), RETRY_AFTER_MS);
   };
   void send(false);
};

// The prescreen_step names that are a screen a person can be stopped on. Everything else (a photo was read,
// a sound test result, signed, sent, …) also goes through prescreen_step but is not a screen: a photo read in
// the background must not replace the screen they are really on.
const SCREENS =
   /^(?:intro|video|proof|first_loan|papers_agreement|q:\w+|intake:\w+|interview:(?:fact|follow|photo|video):\w+(?::t\d+)?|interview:open\w*)$/;

/** Is this prescreen_step a screen a person can be stopped on? Pure. */
export const isInterviewScreen = (step: string): boolean => SCREENS.test(step);

/** The problem a prescreen_step event stands for, or null. Pure. */
export const interviewProblemOf = (step: string, props: Record<string, unknown> = {}): string | null => {
   // The follow-up interview records with its own cards (interviewCards/useClip.ts), under its own event names.
   if (step === 'record_problem' || step === 'interview:video_fail') {
      const reason = String(props.reason ?? '');
      return reason === 'denied'
         ? 'camera_denied'
         : reason === 'timeout'
           ? 'camera_timeout'
           : reason === 'picker_blocked'
             ? 'picker_blocked'
             : 'camera_problem';
   }
   if (step === 'clip_unheard' || step === 'interview:video_silent' || step === 'interview:video_unheard') return 'not_heard';
   // Recorded again: a problem only while there are still no words in it.
   if (step === 'clip_unheard_again' || step === 'interview:video_unheard_again') return props.heard === true ? null : 'not_heard';
   // The follow-up questions did not load; they went on without them (interviewCards: InterviewStartCard.tsx).
   if (step === 'interview:start_failed') return 'questions_not_loaded';
   if (step === 'interview:start_skipped') return 'questions_skipped';
   if (step === 'sound_test') {
      const result = String(props.result ?? '');
      return result === 'none' ? 'sound_none' : result === 'hard' ? 'sound_hard' : null;
   }
   return null;
};

/**
 * One call per prescreen_step event (src/lib/analytics/prescreenSteps.ts). A problem is told at once. A
 * screen is told once they have stayed on it for SCREEN_SETTLE_MS, so tapping Back five times in a row
 * writes one note, not five.
 */
export const noteInterviewStep = (step: string, props: Record<string, unknown> = {}): void => {
   const problem = interviewProblemOf(step, props);
   if (problem) return reportSignupStuck('interview', problem);
   if (!isInterviewScreen(step)) return;
   if (screenTimer !== null) clearTimeout(screenTimer);
   screenTimer = setTimeout(() => {
      screenTimer = null;
      reportSignupStuck('interview', 'screen', step);
   }, SCREEN_SETTLE_MS);
};

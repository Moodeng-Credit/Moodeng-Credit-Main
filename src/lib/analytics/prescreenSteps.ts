import posthog from 'posthog-js';

import { noteInterviewStep } from '@/lib/signupStuck';

// One PostHog event ("prescreen_step") per screen of /screen, so we can see exactly where people stop
// (the photo step in Messenger's browser, the medical question…), not just how many finish.
export const trackPrescreenStep = (step: string, props: Record<string, unknown> = {}) => {
   try {
      posthog.capture('prescreen_step', { step, page: window.location.pathname, ...props }, { send_instantly: true });
   } catch {
      // analytics must never break the form
   }
   // The same step, kept on the server for the team (the screen they are on, a camera problem): PostHog
   // alone left the database blind to where someone stopped.
   try {
      noteInterviewStep(step, props);
   } catch {
      // a note for the team must never break the form
   }
};

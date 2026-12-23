import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';

// The two-step sign-in check runs on every protected screen (ProtectedRoute). Someone who just passed it on the last
// screen shouldn't get a full-screen loader on the next one, so the last pass is kept in memory for the same person
// and session. Any auth event (sign-in, sign-out, token refresh, profile or factor change, another tab) clears it:
// the next screen then waits for its own check again.

type AuthEvents = {
   auth: {
      onAuthStateChange: (callback: (event: AuthChangeEvent, session: Session | null) => void) => { data: { subscription: Subscription } };
   };
};

let passedUserId: string | null = null;
// Goes up on every clear: a check that started before an auth event may not record its pass after it.
let round = 0;
let watched: AuthEvents | null = null;

export const clearMfaPass = () => {
   passedUserId = null;
   round += 1;
};

/** This person's last check passed and nothing about their session has changed since. */
export const hasMfaPass = (userId: string | null | undefined): boolean => Boolean(userId) && passedUserId === userId;

/** Call when a check starts; call the result with whether it passed. */
export const startMfaCheck = (client: AuthEvents, userId: string): ((passed: boolean) => void) => {
   if (watched !== client) {
      watched = client;
      clearMfaPass();
      // Every event, the subscription's own INITIAL_SESSION too: so the very first pass is often not kept, the next is.
      client.auth.onAuthStateChange(clearMfaPass);
   }
   if (passedUserId !== userId) passedUserId = null;
   const startedIn = round;
   return (passed) => {
      if (startedIn !== round) return;
      passedUserId = passed ? userId : null;
   };
};

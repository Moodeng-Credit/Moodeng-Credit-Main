import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { lateComponent } from '@/lib/lateComponent';
import type { RootState } from '@/store/store';
import type { User } from '@/types/authTypes';

// New sign-ups are paused for a week (George, 2026-12-04). Anyone still in registration (not approved yet)
// sees Moodeng's "under maintenance" screen right after signing up, instead of the onboarding steps.
// Approved borrowers, lenders and affiliates carry on as normal. Turns itself off at NEW_USER_PAUSE_UNTIL.
export const NEW_USER_PAUSE_UNTIL = Date.parse('2026-12-12T00:00:00+07:00'); // Saturday 12 Dec, 00:00 Bangkok

// Pages where it never shows: signing in / out, the team's pages, the sign-in hand-offs.
const QUIET_PATHS = /^\/(sign-in|sign-up|sign-out|login|signup|auth|auth-success|admin|reset-password|forgot-password|mfa-challenge)(\/|$)/;

export const isNewUserPaused = (user: Pick<User, 'id' | 'userRole' | 'loanAccessStatus'> | null | undefined, now = Date.now()) =>
   now < NEW_USER_PAUSE_UNTIL &&
   Boolean(user?.id) &&
   user?.userRole !== 'lender' &&
   user?.userRole !== 'affiliate' &&
   (user?.loanAccessStatus === 'none' || user?.loanAccessStatus === 'pending');

// Its own file: while the pause is off nobody downloads it.
const NewUserPauseScreen = lateComponent(() => import('@/components/NewUserPauseScreen').then((m) => m.NewUserPauseScreen));

export function NewUserPauseGate() {
   const user = useSelector((state: RootState) => state.auth.user);
   const { locale } = useLocalization();
   const { pathname } = useLocation();
   if (!isNewUserPaused(user) || QUIET_PATHS.test(pathname)) return null;
   return <NewUserPauseScreen lang={locale === 'fil' ? 'fil' : 'en'} />;
}

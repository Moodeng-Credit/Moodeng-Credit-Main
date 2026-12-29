// Turned down for good (George, 2026-12-29): one kind goodbye screen instead of the app, whatever page they open.
//
// Before, "Got it" on the closed card sent them to the loan board, and Home still showed milestones and rewards.
//
// What must never be in the way:
//   * paying us back, and getting money out that is already theirs (/repay, /withdraw and their detours);
//   * asking us something, their data (support, privacy, deletion), signing in and out;
//   * a link the team sent them (/proof/…, /send/…);
//   * the team's own pages.
// Overdue, blocked and banned people keep their own page (/account-restricted): App.tsx sends them there first.
// Closed "for now" (a day they can ask again) is not a goodbye: they keep the closed card with that day.
import type { User } from '@/types/authTypes';

type GoodbyeUser = Pick<User, 'id' | 'userRole' | 'loanAccessStatus' | 'loanAccessRetryAt'>;

/** Turned down for good, as a borrower (or before they picked a role). */
export const isGoodbye = (user: GoodbyeUser | null | undefined): boolean =>
   Boolean(user?.id) && (user?.userRole ?? 'borrower') === 'borrower' && user?.loanAccessStatus === 'rejected' && !user?.loanAccessRetryAt;

const OPEN_PAGES: readonly string[] = [
   // Signing in and out.
   '/sign-in',
   '/sign-up',
   '/sign-out',
   '/auth',
   '/auth-success',
   '/mfa-challenge',
   '/forgot-password',
   '/reset-password',
   '/fb',
   // Money: paying back, cashing out, and the wallet steps on the way.
   '/repay',
   '/withdraw',
   '/onboarding/wallet',
   '/verify-world-id',
   '/account-restricted',
   // Asking us something, and their data.
   '/support',
   '/help',
   '/privacy',
   '/privacy-policy',
   '/terms',
   '/data-deletion',
   '/unsubscribe',
   // Links the team sends.
   '/proof',
   '/send',
   // Not theirs: the team's and the funding partners' pages.
   '/admin',
   '/partner',
   '/creditline',
   '/repaidcreditline'
];

/** Pages that open as always, also after a goodbye (the page itself and everything under it). */
export const isOpenAfterGoodbye = (pathname: string): boolean =>
   OPEN_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`));

export const showsGoodbye = (user: GoodbyeUser | null | undefined, pathname: string): boolean =>
   isGoodbye(user) && !isOpenAfterGoodbye(pathname);

// Which bottom bar a signed-in person gets on the current page.
//
// 'full'     the normal tabs (and Repay's Pay button where a page sets one).
// 'pay-only' only the Pay button a page sets (Indonesia repay); no tabs. Nothing when the page sets none.
// 'none'     no bar.
//
// Overdue (or blocked) borrowers may only be on /repay: every other page sends them to /account-restricted.
// The tabs there used to lead straight back to that page, so a borrower looking for their loan bounced
// between the two (Dec 2026: one borrower tapped Account, Dashboard, Request Board and History in turn, seven
// round trips in 80 s, and told a friend "Repay Now isn't working"). Repay's own back arrow is the way out.
// While the overdue check is still loading (slow phones: 5–10 s), /repay shows no tabs either, since we
// can't tell yet whether they would bounce.
export type BottomNavMode = 'full' | 'pay-only' | 'none';

export function decideBottomNav({
   onNavRoute,
   restricted,
   repayOnlyHere,
   overdueCheckPending,
   onRepay
}: {
   /** Signed in, on a page that normally has the bar. */
   onNavRoute: boolean;
   /** Overdue, blocked or banned: every page but /repay (and its detours) goes to /account-restricted. */
   restricted: boolean;
   /** Restricted, but allowed on this page to repay. */
   repayOnlyHere: boolean;
   /** The overdue check hasn't answered yet for this person. */
   overdueCheckPending: boolean;
   onRepay: boolean;
}): BottomNavMode {
   if (!onNavRoute) return 'none';
   if (restricted) return repayOnlyHere ? 'pay-only' : 'none';
   if (overdueCheckPending && onRepay) return 'pay-only';
   return 'full';
}

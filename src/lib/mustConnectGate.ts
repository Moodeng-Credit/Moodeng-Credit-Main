// Who is sent to /connect before they can use their home pages (George, 2026-12-14).
//
// Until now a borrower missing Messenger or WhatsApp only saw a card ("2 things before your next loan")
// with a "Later" way out. A borrower with a $66 loan due ignored it, and when the loan came due we had no
// number and no chat to reach him on. Now the home pages send them to /connect until both are added.
//
// Paying always comes first: nothing here may stand between a borrower and /repay.
//   * /repay, its detours, cash-out, support and /fb/CODE (the phone half of linking) are never gated;
//   * overdue, blocked or banned borrowers are not gated (they are locked to paying already);
//   * while any check is still loading, or failed, nobody is gated.

/** The pages that send a borrower to /connect. A short list on purpose: everything else stays open. */
export const MUST_CONNECT_ROUTES: readonly string[] = ['/dashboard', '/request-board', '/history'];

export type MustConnectInput = {
   pathname: string;
   /** Signed in as a borrower (not a lender, not an affiliate). */
   borrower: boolean;
   /** ID-verified, or approved by the team: the same people the "2 things" card shows to. */
   ready: boolean;
   /** On the team's skip list (CONTACT_STEP_EXEMPT_USER_IDS). */
   exempt: boolean;
   /** Indonesia track: its own WhatsApp-first flow. null = not known yet. */
   indonesia: boolean | null;
   /** Overdue, blocked or banned. null = the overdue check has not answered yet. */
   restricted: boolean | null;
   /** Messenger or WhatsApp still missing. null = not known yet (the WhatsApp switch is loading). */
   missing: boolean | null;
};

/** This person must add Messenger / WhatsApp, whatever page they are on. */
export function mustConnect({ borrower, ready, exempt, indonesia, restricted, missing }: Omit<MustConnectInput, 'pathname'>): boolean {
   if (!borrower || !ready || exempt) return false;
   if (indonesia !== false || restricted !== false) return false;
   return missing === true;
}

/** This page sends them to /connect now. */
export function shouldSendToConnect(input: MustConnectInput): boolean {
   return MUST_CONNECT_ROUTES.includes(input.pathname) && mustConnect(input);
}

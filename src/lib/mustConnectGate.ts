// Who is sent to /connect before they can use their home pages (George, 2026-12-14).
//
// A borrower missing Messenger used to see only a card with a "Later" way out. A borrower with a $66 loan
// due ignored it, and when the loan came due we had no chat to reach him on. Now the home pages send them
// to /connect until Messenger is added.
//
// Messenger only (George, the same day): WhatsApp is asked when they actually apply for a loan, inside
// the loan form (which still needs both lines, as does the database). Before that it is not needed, and
// every WhatsApp confirm is one more SendPulse contact.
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
   /** Messenger still missing (see gateLineMissing). null = not known yet. */
   missing: boolean | null;
};

/** The line the home pages insist on: Messenger. A missing WhatsApp alone never sends anyone to /connect. */
export function gateLineMissing(lines: { messenger: boolean; whatsapp: boolean }): boolean {
   return lines.messenger;
}

/**
 * Does /connect ask for WhatsApp too? Only for someone who is applying (?next=loan), or who came with
 * Messenger already connected: nothing else is left for them there, so they came for WhatsApp (the team's
 * "tap this to connect" link). Everyone the home pages send here is asked for Messenger only.
 */
export function connectAsksWhatsApp({ applying, messengerMissing }: { applying: boolean; messengerMissing: boolean }): boolean {
   return applying || !messengerMissing;
}

/** This person must add Messenger, whatever page they are on. */
export function mustConnect({ borrower, ready, exempt, indonesia, restricted, missing }: Omit<MustConnectInput, 'pathname'>): boolean {
   if (!borrower || !ready || exempt) return false;
   if (indonesia !== false || restricted !== false) return false;
   return missing === true;
}

/** This page sends them to /connect now. */
export function shouldSendToConnect(input: MustConnectInput): boolean {
   return MUST_CONNECT_ROUTES.includes(input.pathname) && mustConnect(input);
}

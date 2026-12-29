import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import type { BentoTone } from '@/app/admin/bento/Bento';
import { callTime, dayLabel, formatClock, hostName, localDayStart } from '@/app/admin/calls/callWords';

// Calls → After the call: everyone who came, in the three places they can be (public.admin_after_call). The words of the
// list, kept pure so they are tested: who still waits for our yes or no, who has a yes and from whom, who waits for money.

export type AfterCallGroup = 'decide' | 'missing' | 'money';

export interface AfterCallPerson {
   id: string;
   group: AfterCallGroup;
   facebookName?: string;
   name?: string;
   username?: string;
   callAt?: string;
   host?: string;
   cameAt?: string;
   cameBy?: string;
   yesAt?: string;
   yesBy?: string;
   /** "Lend to them?" on the call sheet, 1 to 5. */
   score?: number;
   borrowed?: boolean;
   loan?: { id: string; amount: number; hold?: string; sentAt: string };
   whose?: 'us' | 'them' | 'system' | 'nobody';
   /** What holds them, in the words the team gets everywhere (app_private.stage_team_line). */
   line?: string;
}

export const AFTER_GROUPS: { id: AfterCallGroup; title: string; none: string }[] = [
   { id: 'decide', title: 'Waiting for our yes or no', none: 'Nobody. Everyone who came has an answer.' },
   { id: 'missing', title: 'Approved for a loan, something is missing', none: 'Nobody.' },
   { id: 'money', title: 'Approved for a loan, waiting for money', none: 'Nobody.' }
];

const day = (iso: string, now: number) => dayLabel(localDayStart(Date.parse(iso)), now);
/** "1:27 PM" today, "Yesterday, 1:27 PM", then "Mon, Dec 21, 1:27 PM". */
const moment = (iso: string, now: number) => {
   const said = day(iso, now);
   if (said === 'Today') return formatClock(Date.parse(iso));
   return said === 'Yesterday' ? `yesterday, ${formatClock(Date.parse(iso))}` : callTime(iso, true);
};

/** "Call with Emma, today at 1:00 PM": who they talked to, which is not always who said yes. */
export const callWords = (p: AfterCallPerson, now: number): string => {
   const at = p.callAt ?? p.cameAt;
   if (!at) return 'No call';
   const who = p.host && p.callAt ? `Call with ${hostName(p.host)}` : 'Call';
   const said = day(at, now);
   return /^(Today|Yesterday)$/.test(said) ? `${who}, ${said.toLowerCase()} at ${formatClock(Date.parse(at))}` : `${who}, ${callTime(at, true)}`;
};

/** "Yes from Emma, 1:27 PM". Never a guess: a yes from before we kept the name says so. */
export const yesWords = (p: AfterCallPerson, now: number): string | null => {
   if (!p.yesAt) return p.group === 'decide' ? null : 'Yes for a loan. When and by whom was not saved.';
   return p.yesBy ? `Yes from ${p.yesBy}, ${moment(p.yesAt, now)}` : `Yes for a loan, ${moment(p.yesAt, now)}. By whom was not saved.`;
};

const usd = (amount: number) => `$${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** Where they are now, and whose turn it is. */
export const placeWords = (p: AfterCallPerson, now: number): { tone: BentoTone; text: string } => {
   if (p.group === 'decide') {
      const said = p.cameAt ? `Showed up${p.cameBy ? `, marked by ${p.cameBy}` : ''}, ${moment(p.cameAt, now)}` : 'Showed up';
      return { tone: 'warn', text: p.loan ? `${said}. Their ${usd(p.loan.amount)} request waits for our answer.` : `${said}.` };
   }
   if (p.group === 'money' && p.loan) return { tone: 'good', text: `${usd(p.loan.amount)} is on the board since ${moment(p.loan.sentAt, now)}.` };
   const line = p.line ?? (p.loan ? `Their ${usd(p.loan.amount)} request is on hold.` : 'They have not sent a request yet.');
   if (p.whose === 'us') return { tone: 'warn', text: `Our turn. ${line}` };
   return { tone: 'plain', text: p.whose === 'them' ? `Their turn. ${line}` : line };
};

/** The row the decision buttons work on (useCallDecisions), from the Calls list when they are still on it. */
export const decisionRow = (p: AfterCallPerson, listed?: AdminCallApprovalRow): AdminCallApprovalRow => ({
   userId: p.id,
   name: p.name || p.facebookName || (p.username ? `@${p.username}` : 'Borrower'),
   username: p.username ?? null,
   facebookName: p.facebookName ?? null,
   callStartsAt: p.callAt ?? null,
   host: p.host ?? null,
   joinUrl: null,
   attendance: null,
   request: null,
   ...listed,
   // This list is newer than that one when somebody just pressed "Showed up".
   outcome: 'attended',
   outcomeAt: p.cameAt ?? listed?.outcomeAt ?? null,
   loanAccessStatus: p.group === 'decide' ? 'pending' : 'approved'
});

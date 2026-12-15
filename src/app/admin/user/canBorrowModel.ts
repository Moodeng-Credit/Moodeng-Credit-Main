// "Can borrow now $19, limit $20" on /admin/user/:id: what public.admin_can_borrow_now(p_user) answers, and every
// sentence the card shows. Team only. Pure: no reads, no writes. Dates are Bangkok time.
import { money } from '@/app/admin/user/limitHistoryModel';
import { bkkDate, bkkDateTime } from '@/app/admin/user/userDossierModel';

export type CanBorrowReason =
   | 'banned'
   | 'blocked'
   | 'rejected'
   | 'requests_blocked'
   | 'overdue'
   | 'not_verified'
   | 'not_approved'
   | 'lender_role'
   | 'id_country'
   | 'contact_lines'
   | 'delete_cooldown'
   | 'open_loan_limit'
   | 'open_loan'
   | 'indonesia_first_loan'
   | 'pace'
   | 'none';

export type RaiseReason =
   | 'paused'
   | 'not_verified'
   | 'not_approved'
   | 'account_not_active'
   | 'overdue'
   | 'no_tier'
   | 'at_ceiling'
   | 'month_used'
   | 'proof_missing';

export type CanBorrow = {
   can_borrow_now: number;
   limit: number;
   usable_limit: number;
   in_use: number;
   /** Open loans and live requests together; open_requests says how many of them are only requests. */
   open_loans: number;
   open_requests: number;
   max_open_loans: number | null;
   can_request: boolean;
   main_reason: CanBorrowReason;
   /** enforced_by null: nothing refuses the request, it waits for the call (not approved, loan flow open). */
   reasons: { code: CanBorrowReason; enforced_by: 'database' | 'app' | null; amount: number | null; until: string | null }[];
   would_be_held: 'over_cap' | 'awaiting_call' | 'no_show' | null;
   cap: { usd: number; soft: boolean; left: number } | null;
   overdue_since: string | null;
   account_status: string | null;
   access_status: string | null;
   loan_flow: string | null;
   pace: {
      level: number;
      window_days: number;
      early_repayments: { loan_id: string; repaid_at: string; leaves_window_at: string }[];
      ends_at: string | null;
   };
   changes_at: string | null;
   changes_to: number | null;
   raise: {
      blocked: boolean;
      /** Tier 1: the limit never grows. */
      frozen: boolean;
      reasons: RaiseReason[];
      proof_state: string | null;
      proof_missing: ('income' | 'history' | 'bill')[];
      history_days: number | null;
      month_cap: number | null;
      month_used: number | null;
      month_left: number | null;
      month_frees_at: string | null;
      ceiling: number | null;
      waiting_usd: number;
   };
};

/** The answer as it came, or null when there is none (no such person). */
export const parseCanBorrow = (res: unknown): CanBorrow | null => {
   const value = res as Partial<CanBorrow> | null;
   return value && typeof value === 'object' && value.can_borrow_now != null && value.raise && value.pace ? (value as CanBorrow) : null;
};

const HALF_YEAR_MS = 180 * 86_400_000;
/** "Jan 14", with the year only when it is far away. */
const day = (iso: string, now: number): string => {
   const full = bkkDate(iso);
   return Math.abs(Date.parse(iso) - now) < HALF_YEAR_MS ? full.replace(/, \d{4}$/, '') : full;
};

/** The big first line. Someone not approved never looks as if they had a limit. */
export const canBorrowHeadline = (c: CanBorrow): { big: string; side: string | null } => {
   if (c.access_status === 'rejected') return { big: 'Nothing, rejected', side: null };
   if (c.access_status !== 'approved') return { big: 'Nothing yet, not approved', side: null };
   return { big: `Can borrow now ${money(c.can_borrow_now)}`, side: `limit ${money(c.limit)}` };
};

const openLoanText = (c: CanBorrow): string => {
   const uses = money(c.in_use);
   if (c.open_requests > 0 && c.open_requests >= c.open_loans) {
      return c.open_loans > 1
         ? `Their ${c.open_loans} open requests use ${uses}. A request frees up when it is removed, or after 7 days.`
         : `Their open request uses ${uses}. It frees up when it is removed, or after 7 days.`;
   }
   if (c.open_requests > 0) return `Their open loans and requests use ${uses}. It frees up when they repay.`;
   return c.open_loans > 1
      ? `Their ${c.open_loans} open loans use ${uses}. It frees up when they repay.`
      : `Their open loan uses ${uses}. It frees up when they repay.`;
};

const earlyText = (c: CanBorrow): string => {
   const times = c.pace.early_repayments.length;
   return times > 0 ? `They repaid early ${times} ${times === 1 ? 'time' : 'times'} in ${c.pace.window_days} days` : 'They repaid early';
};

/** Why a request from someone not approved cannot even go in, in a few words. */
const ALSO: Partial<Record<CanBorrowReason, string>> = {
   contact_lines: 'their chat apps are not connected',
   lender_role: 'this is a lender account',
   id_country: 'their ID is from another country',
   delete_cooldown: 'they deleted too many requests today',
   open_loan_limit: 'they have too many open loans'
};

/** Why, and when it changes: one plain sentence or two. */
export const whyText = (c: CanBorrow, now: number = Date.now()): string => {
   switch (c.main_reason) {
      case 'banned':
         return 'Banned by us. No date.';
      case 'blocked':
         return 'Blocked by us. The app only lets them repay. No date.';
      case 'rejected':
         return 'They cannot ask for a loan. No date.';
      case 'requests_blocked':
         return 'Stopped by the team. No date.';
      case 'overdue':
         return `Late${c.overdue_since ? ` since ${day(c.overdue_since, now)}` : ''}. The app locks them to Repay until they pay.`;
      case 'not_verified':
         return 'Their ID check is not done. They cannot ask for a loan before that.';
      case 'not_approved': {
         if (c.can_request) return 'Not approved yet. A request can go in and waits for the call.';
         const also = c.reasons.map((r) => ALSO[r.code]).find(Boolean);
         return also ? `Not approved yet. A request cannot go in: ${also}.` : 'Not approved yet. A request cannot go in before that.';
      }
      case 'lender_role':
         return 'This is a lender account. Lenders cannot borrow.';
      case 'id_country':
         return 'Their ID is not from the Philippines or Indonesia, so they cannot borrow.';
      case 'contact_lines':
         return 'Their chat apps are not connected (Messenger and WhatsApp, or Walt in Indonesia). It opens when they connect.';
      case 'delete_cooldown':
         return `They deleted 5 or more requests in a day, so they have to wait${c.changes_at ? ` until ${bkkDateTime(c.changes_at)}` : ''}.`;
      case 'open_loan_limit':
         return `They have ${c.open_loans} open ${c.open_loans === 1 ? 'loan' : 'loans'}, the most allowed. One has to be repaid first.`;
      case 'open_loan': {
         // Say the pace too when the open loan alone does not explain the number.
         const paced = c.usable_limit < c.limit && c.in_use < c.limit;
         return `${openLoanText(c)}${paced ? ` They are also held at ${money(c.usable_limit)} because they repaid early.` : ''}`;
      }
      case 'indonesia_first_loan':
         return `In Indonesia the most they can ask for now is ${money(c.can_borrow_now)}.`;
      case 'pace': {
         const back = c.changes_at
            ? `Goes back to ${money(c.changes_to ?? c.limit)} around ${day(c.changes_at, now)} if they do not borrow again.`
            : 'No date yet.';
         return `${earlyText(c)}, so it stays near their last loan. ${back}`;
      }
      case 'none':
         return 'Nothing is holding them back.';
      default:
         return 'Stopped for a reason this page does not know yet.';
   }
};

/** A request that would go in but wait for the team. Null when it would not. */
export const heldText = (c: CanBorrow): string | null => {
   if (c.main_reason === 'not_approved') return null;
   if (c.would_be_held === 'over_cap' && c.cap) {
      return c.cap.left > 0
         ? `A request over ${money(c.cap.left)} waits for the team (cap ${money(c.cap.usd)}).`
         : `Any request waits for the team (cap ${money(c.cap.usd)}).`;
   }
   if (c.would_be_held === 'awaiting_call') return 'A request waits for their first call.';
   if (c.would_be_held === 'no_show') return 'A request waits: they missed their call.';
   return null;
};

const listed = (items: string[]): string =>
   items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const proofText = (r: CanBorrow['raise']): string => {
   if (r.proof_state === 'checking') return 'we are still reading what they sent';
   const names = r.proof_missing.map((part) =>
      part === 'income'
         ? 'proof of income'
         : part === 'bill'
           ? 'a bill'
           : `a month of money history${r.history_days ? ` (${r.history_days} ${r.history_days === 1 ? 'day' : 'days'} so far)` : ''}`
   );
   return `we still need ${names.length ? listed(names) : 'their proofs'}`;
};

/** The short line about raises. Null for someone not approved (they have no limit to raise yet). */
export const raiseText = (c: CanBorrow, now: number = Date.now()): string | null => {
   if (c.access_status !== 'approved') return null;
   const r = c.raise;
   const waiting = r.waiting_usd > 0 ? ` ${money(r.waiting_usd)} they already earned is waiting.` : '';
   if (!r.blocked) {
      if (r.reasons.includes('no_tier')) return `Limit can grow by the old steps, with no monthly limit.${waiting}`;
      const left = r.month_left != null ? ` by up to ${money(r.month_left)} more this month` : '';
      return `Limit can grow${left}${r.ceiling != null ? ` (top ${money(r.ceiling)})` : ''}.${waiting}`;
   }
   const has = (code: RaiseReason) => r.reasons.includes(code);
   const why: string[] = [];
   if (r.frozen) why.push('tier 1 does not grow');
   if (has('paused')) why.push('we paused it');
   if (has('account_not_active')) why.push('the account is not active');
   if (has('not_verified')) why.push('their ID check is not done');
   if (has('overdue')) why.push('they are late');
   if (has('at_ceiling') && !r.frozen) why.push(`it is at its top${r.ceiling != null ? ` (${money(r.ceiling)})` : ''}`);
   if (has('proof_missing')) why.push(proofText(r));
   if (has('month_used')) {
      why.push(`they used this month's raises${r.month_frees_at ? `, opens again ${day(r.month_frees_at, now)}` : ''}`);
   }
   return `Limit can't grow yet${why.length ? `: ${why.join('; ')}` : ''}.${waiting}`;
};

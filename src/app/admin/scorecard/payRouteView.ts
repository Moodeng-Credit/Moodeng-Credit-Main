import { payRouteFrom, payRouteMonth, payRouteSaid } from '@/lib/payRoute';

import { landedInstead } from '../../../../supabase/functions/_shared/payLanded';

// "How do you get paid?" on the scorecard: what they said, and what their own history shows against it. The check is
// worked out on the server (supabase/functions/_shared/payRoute.ts) and stored in pay_route_checks; this only words it.
// Team only, display only: no limit, score or decision reads it. A mismatch is something to ask about, never a finding.

export type PayRouteView = {
   /** "₱18,000 on the 30th, from Sample Trading, into GCash" */
   said: string;
   /** What their history shows, or why it can't be said yet. */
   seen: string;
   tone: 'good' | 'ask' | 'plain';
   /** Pay for a month as they said it. */
   saidMonth: number;
   /**
    * Pay for a month as their history shows it, in pesos, never more than they said (a 13th month or overtime is not a
    * normal month); null when it was not found, may not be their pay, or is everything that came in (a shop's sales).
    */
   seenMonth: number | null;
   /** No pay of the amount they typed, but the payslip's own pay is in the history (pay_landings): `seen` says so. */
   landedInstead?: boolean;
};

/** The server's look for the payslip's pay in their histories (pay_landings), as the person page carries it. Pure. */
export const payLandingOf = (user: { screening_papers?: unknown } | null | undefined): unknown => {
   const papers = user?.screening_papers;
   return papers && typeof papers === 'object' ? (papers as Record<string, unknown>).landing : null;
};

type RouteUser = { pay_route?: unknown; pay_route_at?: string | null; pay_route_check?: unknown; screening_papers?: unknown };

const TONE: Record<string, PayRouteView['tone']> = { matched: 'good', mismatch: 'ask', not_found: 'ask' };

/** Null when they never answered (or the server is older). Pure. */
export function payRouteViewOf(user: RouteUser | null | undefined): PayRouteView | null {
   const route = payRouteFrom(user?.pay_route);
   if (!route) return null;
   const raw = user?.pay_route_check;
   const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
   // Worked out for an older answer: not this one's.
   const at = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : NaN);
   const check = row && at(row.route_at) === at(user?.pay_route_at) ? row : null;
   const base = { said: payRouteSaid(route), saidMonth: payRouteMonth(route) };
   if (!check || typeof check.detail !== 'string' || !check.detail)
      return { ...base, seen: 'Not checked against a history yet.', tone: 'plain', seenMonth: null };
   const instead = landedInstead(route, check, payLandingOf(user));
   if (instead) return { ...base, seen: instead.text, tone: instead.far ? 'ask' : 'plain', seenMonth: null, landedInstead: true };
   const theirs = check.status === 'matched' || (check.status === 'mismatch' && check.sender_ok !== false);
   // No single payment named = all the money in was added up (customers, family): turnover, not pay.
   const monthly = check.seen_amount == null || route.who === 'customers' ? NaN : Math.min(Number(check.monthly), base.saidMonth);
   return {
      ...base,
      seen: check.detail,
      tone: TONE[String(check.status)] ?? 'plain',
      seenMonth: theirs && Number.isFinite(monthly) && monthly > 0 ? Math.round(monthly) : null
   };
}

/** Her answer to "Which is right?" when her two numbers for a month of pay were more than 10 % apart (pay_picks). */
export type PayPickView = {
   text: string;
   /** What they say lands is more than the pay before deductions they typed: no number was changed, somebody asks. */
   ask: boolean;
};
const TIMES: Record<string, string> = { once: 'once a month', twice: 'twice a month', weekly: 'every week', changes: 'in a normal month' };
/** Null when they were never asked (or the server is older). Pure. */
export function payPickOf(user: { pay_pick?: unknown } | null | undefined): PayPickView | null {
   const p = user?.pay_pick && typeof user.pay_pick === 'object' ? (user.pay_pick as Record<string, unknown>) : null;
   const n = (k: string) => (typeof p?.[k] === 'number' ? (p[k] as number) : null);
   const [each, month, said, gross] = [n('each_php'), n('month_php'), n('said_php'), n('gross_php')];
   const times = TIMES[String(p?.pay_when)];
   if (!p || each == null || month == null || said == null || gross == null || !times || (p.picked !== 'each' && p.picked !== 'month')) return null;
   const peso = (v: number) => `₱${v.toLocaleString('en-US')}`;
   const both = `They gave two numbers for a month of pay: ${peso(each)} ${times}${month === each ? '' : ` (${peso(month)} a month)`}, and ${peso(said)} on “Your pay”.`;
   if (p.picked === 'each' && p.corrected !== true)
      return {
         text: `They say ${peso(month)} a month lands; their pay before deductions is typed as ${peso(gross)}. ${both} Asked which is right, they picked ${peso(month)}; nothing was changed.`,
         ask: true
      };
   return { text: `${both} Asked which is right, they picked ${peso(p.picked === 'each' ? month : said)} a month; the other answer was corrected.`, ask: false };
}

/** The three things the server compared, one by one: the day, the amount and who sent it. null = could not be compared. */
export type PayRouteParts = {
   status: string;
   day: boolean | null;
   amount: boolean | null;
   sender: boolean | null;
   seenOn: string | null;
   seenIn: string | null;
};

/** Null when they never answered, or no check has been made of this answer. Pure. */
export function payRoutePartsOf(
   user: { pay_route?: unknown; pay_route_at?: string | null; pay_route_check?: unknown } | null | undefined
): PayRouteParts | null {
   if (!payRouteFrom(user?.pay_route)) return null;
   const raw = user?.pay_route_check;
   const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
   const at = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : NaN);
   if (!row || at(row.route_at) !== at(user?.pay_route_at)) return null;
   const yes = (v: unknown) => (typeof v === 'boolean' ? v : null);
   const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
   return {
      status: text(row.status) ?? '',
      day: yes(row.day_ok),
      amount: yes(row.amount_ok),
      sender: yes(row.sender_ok),
      seenOn: text(row.seen_on),
      seenIn: text(row.seen_in)
   };
}

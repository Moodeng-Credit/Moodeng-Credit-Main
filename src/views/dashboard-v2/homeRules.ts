import { growthPaced, type LimitGrowth } from '@/lib/limitGrowth';
import { otherLanguage, shortDayIn } from '@/lib/otherLanguages';
import type { HomeCopy } from '@/views/dashboard-v2/homeCopy';
import type { DashboardV2Due, DashboardV2Milestone, DashboardV2Model } from '@/views/dashboard-v2/types';

// What the borrower home shows and in which order (design "credit line dial", 2026-12-22). Pure.

const DAY = 86_400_000;

/** "Dec 27" in a zone (no weekday). Null for an unreadable moment. */
const shortDay = (at: number, zone?: string | null): string | null => {
   if (!Number.isFinite(at)) return null;
   const options = { month: 'short', day: 'numeric' } as const;
   try {
      return new Date(at).toLocaleDateString('en-US', { ...options, timeZone: zone || undefined });
   } catch {
      return new Date(at).toLocaleDateString('en-US', options);
   }
};

/** The last day a due can be paid on time: its deadline is the midnight after that day. */
export const dueDay = (due: Pick<DashboardV2Due, 'deadline' | 'zone'>): string | null =>
   shortDay(Date.parse(due.deadline) - 60_000, due.zone);

/** "Dec 24–27", "Dec 30–Jan 2", "Dec 27" when both ends are one day. */
export const dayRange = (from: string, to: string): string => {
   if (from === to) return to;
   const [fromMonth] = from.split(' ');
   const [toMonth, toDay] = to.split(' ');
   return fromMonth === toMonth ? `${from}–${toDay}` : `${from}–${to}`;
};

/** A day from here, as the page's language writes it: "27 Des" in Bahasa (Thai and Vietnamese too), else as it came. */
export const dayWords = (day: string, locale?: string | null): string => {
   const lang = otherLanguage(locale);
   return lang ? shortDayIn(day, lang) : day;
};

/** dayRange in the page's language: "24–27 Des", "30 Des–2 Jan". */
const rangeWords = (from: string, to: string, locale?: string | null): string => {
   if (!otherLanguage(locale)) return dayRange(from, to);
   if (from === to) return dayWords(to, locale);
   const [fromMonth, fromDay] = from.split(' ');
   return `${fromMonth === to.split(' ')[0] ? fromDay : dayWords(from, locale)}–${dayWords(to, locale)}`;
};

/** Late first, then the soonest: the first one is the payment the home is about. */
export const orderDues = (dues: DashboardV2Due[]): DashboardV2Due[] =>
   [...dues].sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue) || a.daysRemaining - b.daysRemaining);

/**
 * May the home say "your limit will probably be higher"? Only from the server's own answer about this very loan:
 * the rule on, not held back by pace, nothing late, and paying it (now, or on its better days) really adds something.
 * Anything missing or unreadable = no. The reason it can't (month used, at the top, a small loan) is never said.
 */
export const canAddWithThisRepay = (growth: LimitGrowth | null | undefined, mainDueId: string | null, anyOverdue: boolean): boolean => {
   const open = growth?.openLoan;
   if (!growth?.on || !open || !mainDueId || open.loanId !== mainDueId || anyOverdue || growthPaced(growth)) return false;
   const full = (open.fullAmount ?? 0) > 0;
   if (open.phase === 'full') return full;
   if (open.phase === 'early') return full || (open.earlyAmount ?? 0) > 0 || open.earlySpin === true;
   return false;
};

/** The one quiet line under the pay button, or null (then no space is kept). Never an amount. */
export const getLimitLine = (
   growth: LimitGrowth | null | undefined,
   dues: DashboardV2Due[],
   copy: HomeCopy['limitLine'],
   locale?: string | null
): string | null => {
   const main = orderDues(dues)[0];
   if (
      !canAddWithThisRepay(
         growth,
         main?.id ?? null,
         dues.some((due) => due.isOverdue)
      )
   )
      return null;
   const open = growth?.openLoan;
   if (open?.phase === 'full') return copy.now;
   // Only the small raise for paying on time is left: no better days to name.
   if (!((open?.fullAmount ?? 0) > 0)) return copy.onTime;
   const start = open?.fullFrom ? Date.parse(open.fullFrom) : Number.NaN;
   // The window ends on the very day "Pay by" says, read the same way: two different days on one card would let them pay
   // late. A loan in two payments ends later than its next payment: then no days are named.
   const lastDay = dueDay({ deadline: main.finalDeadline ?? main.deadline, zone: main.zone });
   const from = shortDay(start, main.zone);
   const to = dueDay(main);
   return from && to && lastDay === to && Date.parse(main.deadline) - 60_000 >= start
      ? copy.window(rangeWords(from, to, locale))
      : copy.onTime;
};

/** Money waiting for them goes above the pay block while paying is still more than 3 days away (and with no loan). */
export const moneyGoesFirst = (dues: DashboardV2Due[]): boolean => {
   const main = orderDues(dues)[0];
   return !main || (!main.isOverdue && main.daysRemaining > 3);
};

/** Their income proof stops counting within 3 weeks: the day it counts until, else null. */
export const proofEndsOn = (proofUntil: string | null | undefined, now: number = Date.now()): string | null => {
   const at = proofUntil ? Date.parse(`${proofUntil}T00:00:00+08:00`) : Number.NaN;
   return Number.isFinite(at) && at - now < 21 * DAY ? shortDay(at, 'Asia/Manila') : null;
};

/**
 * The one milestone the home shows: a reward ready to claim, else the first one still open. `closed` = we can't lend to
 * them: no milestone about a next loan ("Post your first loan request"). "Repay a loan on time" stays while a loan is out.
 */
export const nextMilestone = (
   model: Pick<DashboardV2Model, 'allMilestones' | 'dues'>,
   claimable: boolean,
   closed = false
): DashboardV2Milestone | null =>
   (claimable ? model.allMilestones.find((milestone) => milestone.isVoucher) : undefined) ??
   model.allMilestones.find(
      (milestone) => milestone.status !== 'unlocked' && (!closed || (model.dues.length > 0 && milestone.id === 'first-on-time-repayment'))
   ) ??
   null;

/** "Connect Wallet, Receive USDC loans". `closed` = we can't lend to them: only while they need the wallet to repay a loan. */
export const showsConnectWallet = (model: Pick<DashboardV2Model, 'showConnectWallet' | 'dues'>, closed: boolean): boolean =>
   model.showConnectWallet && (!closed || model.dues.length > 0);

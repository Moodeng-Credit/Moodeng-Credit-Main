// Admin → Money → Facebook ads: what the ads cost, and what one person costs at every step, from the click to the loan
// that is paid back. Pure: no reads, no clock. The numbers come from admin_ads_report (spendApi.ts).
//
// The cost of one is everything spent, divided by the people who got there. Three ways to say which people:
//   facebook  Facebook or Instagram sent them, with or without our ad tag. The page starts with these: nearly always the ad,
//             but someone who came through a normal post is in here too.
//   all       every new account of those days, also those who came another way.
//   tagged    the account carries our ad tag, so it was surely the ad. Until 2026-12-29 the tag got lost for most of them.

export type AdsScope = 'facebook' | 'all' | 'tagged';
export type AdsMoney = 'usd' | 'thb';

/**
 * The steps after the click, in order. Someone who got further counts at every step before it. Only the two interview
 * steps say what really happened: clean papers get a yes without an interview.
 */
export const ADS_STEPS = [
   { key: 'account', label: 'New account', one: 'new account', stopped: 'Made an account, no Messenger yet' },
   { key: 'messenger', label: 'Messenger connected', one: 'person on Messenger', stopped: 'On Messenger, sign-up not finished' },
   { key: 'finished', label: 'Finished sign-up', one: 'finished sign-up', stopped: 'Finished sign-up, no yes from us yet' },
   { key: 'booked', label: 'Booked an interview', one: 'booked interview', stopped: '' },
   { key: 'interview', label: 'Had the interview', one: 'interview', stopped: '' },
   { key: 'approved', label: 'Approved', one: 'approved person', stopped: 'Approved, no loan request yet' },
   { key: 'request', label: 'Asked for a loan', one: 'loan request', stopped: 'Asked for a loan, not funded yet' },
   { key: 'funded', label: 'Got a loan', one: 'borrower', stopped: 'Has a loan, not paid back yet' },
   { key: 'repaid', label: 'Paid it back', one: 'borrower who paid back', stopped: '' }
] as const;
export type AdsStep = (typeof ADS_STEPS)[number]['key'];
export type StepCounts = Record<AdsStep, number>;

/** What Meta counted. Spend is in baht, the currency of the ad account. */
export interface AdsMeta {
   spend: number;
   /** Times an ad was shown. */
   shown: number;
   /** Clicks on the link in the ad. */
   clicks: number;
   /** Our page finished opening after a click. */
   opened: number;
   /** Sign-ups as Meta's own pixel counts them. */
   signups: number;
   /** Messenger chats started from an ad. */
   chats: number;
}

export interface AdsDay extends AdsMeta {
   day: string;
   accounts: number;
   tagged: number;
   facebook: number;
}

/** What Meta counted for one group. Null = Meta does not tell it for this list (places: only spend, shown and clicks). */
export type AdsGroupMeta = Pick<AdsMeta, 'spend' | 'shown' | 'clicks'> & Record<'opened' | 'signups' | 'chats', number | null>;

/** One group of a "who" list: an age band, a place, a phone. A side that does not know the group is null. */
export interface AdsSlice {
   key: string;
   label: string;
   meta: AdsGroupMeta | null;
   people: Record<AdsScope, StepCounts> | null;
   /** Of the borrowers in it, how many are late now (all new accounts). */
   late: number;
}
export type AdsSliceKind = 'age' | 'gender' | 'place' | 'phone' | 'where_shown';

export interface AdsAd extends AdsMeta {
   id: string;
   name: string;
   campaign: string;
   /** ACTIVE, PAUSED and the like, as Meta says it. */
   status: string;
   /** The ad as people see it. Where its picture is kept (bucket spend-posters), and its words. Null = Meta did not tell. */
   poster: string | null;
   headline: string | null;
   words: string | null;
   button: string | null;
}

/** People who stopped right after a step: who we could write to or show an ad to again. Never who we said no to. */
export interface AdsStopped {
   step: AdsStep;
   people: Record<AdsScope, number>;
   /** Of all of them, how many we can still write to on Messenger. */
   reachable: number;
}

export interface AdsReport {
   from: string;
   to: string;
   /** First day with any spend. */
   adsStarted: string | null;
   /** When Meta was last read. */
   readAt: string | null;
   /** Why the last read failed, in plain words. Null = it worked. */
   readError: string | null;
   /** Null until Meta was read for the first time. */
   thbPerUsd: number | null;
   /** Baht a day the running campaigns may spend. */
   dailyBudget: number;
   /** Dollars per borrower who paid back: the target on the Marketing page. */
   targetUsd: number;
   meta: AdsMeta;
   people: Record<AdsScope, StepCounts>;
   /** First loans of these people that are not due yet, and the first due day. */
   notDueYet: number;
   firstDueOn: string | null;
   late: number;
   /** Interviews with a time that is still to come, and booked ones where nobody came. */
   interviewsAhead: number;
   interviewsMissed: number;
   /** Dollars lent to these people so far. */
   lentUsd: number;
   /** Half of those who got there were faster than this, in hours after the account was made. Null = nobody got there. */
   hoursTo: Record<'finished' | 'interview' | 'funded', number | null>;
   /** Different people who saw the ads, and how often each. Null for days Meta was not asked about. */
   reach: { people: number; times: number } | null;
   days: AdsDay[];
   slices: Record<AdsSliceKind, AdsSlice[]>;
   ads: AdsAd[];
   stopped: AdsStopped[];
   /** People we said no to or blocked: they count in the steps they reached, but nobody wins them back. */
   saidNo: Record<AdsScope, number>;
   /** Who got a loan, newest first (50 at most). */
   borrowers: AdsBorrower[];
   /** "Time of day" (spendClockModel.ts): one row per person of these days. An older report does not have it. */
   clock?: ClockRow[];
   /** Changes to when the ads run, oldest first. */
   clockMarks?: ClockMark[];
}

/**
 * One person: the hour they first opened our site (0 to 23, Philippine time), the day the account was made, where they
 * came from, how far they got (1 account, 2 Messenger, 3 finished sign-up, 4 our yes, 5 asked for a loan, 6 got a loan,
 * 7 paid it back), did we say no or close the account, and is a loan late now.
 */
export type ClockRow = [hour: number, day: string, source: AdsSource, step: number, saidNo: boolean, late: boolean];
export interface ClockMark {
   day: string;
   words: string;
}

/** Below this many people a cost can jump with the next one: shown, but marked as "too few to trust". */
export const FEW = 5;

export interface StepRow {
   key: 'shown' | 'clicks' | 'opened' | AdsStep;
   label: string;
   count: number;
   /** Baht for one. Null = nobody got here yet, never zero. */
   cost: number | null;
   /** Of the step before, 0 to 1. Null on the first step or when the step before is empty. */
   fromBefore: number | null;
   few: boolean;
}

/** Nothing spent has no cost either: "$0 for a borrower" would read as good news. */
const per = (spend: number, count: number) => (count > 0 && spend > 0 ? spend / count : null);

/** From "ad shown" to "paid it back", with the cost of one and the share that goes on, for one way of counting. */
export function stepRows(meta: AdsMeta, people: StepCounts): StepRow[] {
   const list: Array<[StepRow['key'], string, number]> = [
      ['shown', 'Ad shown', meta.shown],
      ['clicks', 'Clicked the ad', meta.clicks],
      ['opened', 'Opened our page', meta.opened],
      ...ADS_STEPS.map((step): [StepRow['key'], string, number] => [step.key, step.label, people[step.key]])
   ];
   return list.map(([key, label, count], i) => {
      const before = i ? list[i - 1][2] : 0;
      return {
         key,
         label,
         count,
         cost: per(meta.spend, count),
         // More accounts than opened pages happens (people without the ad): a share above 100% would be nonsense.
         fromBefore: before > 0 && count <= before ? count / before : null,
         few: count > 0 && count < FEW
      };
   });
}

/** The step where the largest share of people stops, among steps with enough people to say so. */
export function biggestDrop(rows: StepRow[], interviewsAhead = 0): StepRow | null {
   const start = rows.findIndex((row) => row.key === 'account');
   let worst: StepRow | null = null;
   for (let i = start + 1; i < rows.length; i += 1) {
      // Not paid back is mostly "not due yet", so it is never called a drop here.
      if (rows[i].key === 'repaid') continue;
      // While interviews are still to come, the ones not held yet are no drop either.
      if (rows[i].key === 'interview' && interviewsAhead > 0) continue;
      if (rows[i - 1].count < FEW || rows[i].fromBefore === null) continue;
      if (!worst || rows[i].fromBefore! < worst.fromBefore!) worst = rows[i];
   }
   return worst;
}

/** What one person at a step costs: everything spent, divided by the people who got there. Baht; null where nobody did. */
export const costOf = (report: Pick<AdsReport, 'meta' | 'people'>, scope: AdsScope, step: AdsStep): number | null =>
   per(report.meta.spend, report.people[scope][step]);

/** Where someone came from: our ad for sure, Facebook without our ad tag, somewhere else, or nobody knows. */
export type AdsSource = 'ad' | 'facebook' | 'other' | 'unknown';
export interface AdsBorrower {
   id: string;
   name: string;
   source: AdsSource;
   /** Days, 2026-12-29. */
   joined: string;
   loanOn: string;
   /** Dollars, all their loans. */
   lent: number;
   paidBack: boolean;
   late: boolean;
}

/**
 * Who the page counts when it opens: the people from Facebook. Unless nobody knows where a funded person came from: then
 * "From Facebook" would miss them and call the main cost higher than it is, so it starts with everyone.
 */
export const startScope = (report: Pick<AdsReport, 'borrowers'>): AdsScope =>
   report.borrowers.some((person) => person.source === 'unknown') ? 'all' : 'facebook';

export type PlanLength = 'day' | 'week' | 'month';
export const PLAN_DAYS: Record<PlanLength, number> = { day: 1, week: 7, month: 30 };

/** What the daily budget gets us at one step if it goes on like these days: a number of people, or one every so many days. */
export interface PlanRow {
   key: AdsStep;
   label: string;
   /** Baht for one. Null = nobody got here yet, so nobody can say. */
   cost: number | null;
   people: number | null;
   everyDays: number | null;
   few: boolean;
}
const PLAN_STEPS: readonly AdsStep[] = ['account', 'finished', 'booked', 'interview', 'funded'];

export function budgetPlan(report: Pick<AdsReport, 'meta' | 'people' | 'dailyBudget'>, scope: AdsScope, length: PlanLength): PlanRow[] {
   const people = report.people[scope];
   return PLAN_STEPS.map((key) => {
      const cost = per(report.meta.spend, people[key]);
      const one = cost !== null && report.dailyBudget > 0 ? cost / report.dailyBudget : null;
      return {
         key,
         label: ADS_STEPS.find((step) => step.key === key)!.label,
         cost,
         people: one === null ? null : PLAN_DAYS[length] / one,
         everyDays: one,
         few: people[key] > 0 && people[key] < FEW
      };
   });
}

/** Cost of one person at a step inside a group. Null when Meta has no spend for the group or nobody got there. */
export function sliceCost(slice: AdsSlice, scope: AdsScope, step: AdsStep): number | null {
   return slice.meta && slice.people ? per(slice.meta.spend, slice.people[scope][step]) : null;
}

/** "$0.12", "฿3.92", "฿1,240". Null = "–". */
export function money(baht: number | null, unit: AdsMoney, thbPerUsd: number | null): string {
   // Before the first read there is no rate yet.
   if (baht === null || !Number.isFinite(baht) || (unit === 'usd' && !thbPerUsd)) return '–';
   const value = unit === 'usd' ? baht / thbPerUsd! : baht;
   const digits = value !== 0 && Math.abs(value) < 100 ? 2 : 0;
   return `${unit === 'usd' ? '$' : '฿'}${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export const share = (part: number | null): string =>
   part === null ? '–' : part > 0 && part < 0.01 ? 'under 1%' : `${Math.round(part * 100)}%`;

/** The same people see the ad three times or more. */
export const seenTooOften = (report: AdsReport) => (report.reach?.times ?? 0) >= 3;

/** Of everybody new who stopped on the way: how many still get a message from us. */
export const canStillWrite = (report: AdsReport) =>
   report.stopped.reduce((sum, row) => (ADS_STEPS.some((s) => s.key === row.step && s.stopped) ? sum + row.reachable : sum), 0);

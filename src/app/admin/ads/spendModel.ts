// Admin → Money → Facebook ads: what the ads cost, and what one person costs at every step, from the click to the loan
// that is paid back. Pure: no reads, no clock. The numbers come from admin_ads_report (spendApi.ts).
//
// Two ways to count, because the ad tag often gets lost between the Facebook app and the browser:
//   tagged  people whose account carries our ad tag. Sure to be from the ad, but some are missing: the cost looks too high.
//   all     every new account of those days. Some came without the ad: the cost looks too low.
// The true cost is between the two, so the page always shows both.

export type AdsScope = 'all' | 'tagged';
export type AdsMoney = 'usd' | 'thb';

/** The steps after the click, in order. Someone who got further counts at every step before it. */
export const ADS_STEPS = [
   { key: 'account', label: 'New account', one: 'new account', stopped: 'Made an account, no Messenger yet' },
   { key: 'messenger', label: 'Messenger connected', one: 'person on Messenger', stopped: 'On Messenger, sign-up not finished' },
   { key: 'finished', label: 'Finished sign-up', one: 'finished sign-up', stopped: 'Finished sign-up, no yes from us yet' },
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
   days: AdsDay[];
   slices: Record<AdsSliceKind, AdsSlice[]>;
   ads: AdsAd[];
   stopped: AdsStopped[];
   /** People we said no to or blocked: they count in the steps they reached, but nobody wins them back. */
   saidNo: Record<AdsScope, number>;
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
export function biggestDrop(rows: StepRow[]): StepRow | null {
   const start = rows.findIndex((row) => row.key === 'account');
   let worst: StepRow | null = null;
   for (let i = start + 1; i < rows.length; i += 1) {
      // Not paid back is mostly "not due yet", so it is never called a drop here.
      if (rows[i].key === 'repaid' || rows[i - 1].count < FEW || rows[i].fromBefore === null) continue;
      if (!worst || rows[i].fromBefore! < worst.fromBefore!) worst = rows[i];
   }
   return worst;
}

/** Cost of one person at a step, both ways: [low, high] in baht. Null where nobody got there. */
export function costRange(report: Pick<AdsReport, 'meta' | 'people'>, step: AdsStep): { all: number | null; tagged: number | null } {
   return {
      all: per(report.meta.spend, report.people.all[step]),
      tagged: per(report.meta.spend, report.people.tagged[step])
   };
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

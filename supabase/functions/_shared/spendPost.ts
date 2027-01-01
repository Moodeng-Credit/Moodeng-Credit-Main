import { type DiscordPayload, linkButtonRow } from './discord.ts';

// The one post a day in the Discord channel "Facebook ads": what the ads cost and who they brought, in plain words.
// Pure: no reads, no clock. The numbers are the ones of the page (admin_ads_report), and so are the rules: see
// src/app/admin/ads/spendModel.ts, spendLook.ts and spendClockModel.ts. Who posts and edits it: spendPostRun.ts.

type Steps = Record<'account' | 'approved' | 'funded' | 'repaid', number>;

export type SpendAd = { name: string; campaign: string; status: string; spend: number; clicks: number; signups: number };

/** [hour, day, source, step, said no, late, campaign]. An older report has no campaign: that counts as none. */
export type SpendClockRow = [
   hour: number,
   day: string,
   source: string,
   step: number,
   saidNo: boolean,
   late: boolean,
   campaign?: string | null
];

/** The part of the page's report (AdsReport) this post uses. Spend is in baht. */
export type SpendReport = {
   to: string;
   adsStarted: string | null;
   thbPerUsd: number | null;
   meta: { spend: number };
   people: { all: Steps };
   ads: SpendAd[];
   clock?: SpendClockRow[];
   clockMarks?: Array<{ day: string; words: string }>;
};
export type SpendPostData = { today: SpendReport; all: SpendReport };

const PAGE = 'https://moodeng.app/admin/ads';
const MAX_TEXT = 3_800;
const MAX_CAMPAIGNS = 5;
const MAX_ADS = 4;
// The same steps as on the page: 4 = our yes, 6 = got a loan.
const YES = 4;
const LOAN = 6;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The same parts of the day as the page (CLOCK_PARTS). `to` is the last hour that still belongs to it.
const PARTS = [
   { label: 'Midnight to 6 am', from: 0, to: 5 },
   { label: '6 to 10 am', from: 6, to: 9 },
   { label: '10 am to 2 pm', from: 10, to: 13 },
   { label: '2 to 6 pm', from: 14, to: 17 },
   { label: '6 to 9 pm', from: 18, to: 20 },
   { label: '9 pm to midnight', from: 21, to: 23 }
];

const number = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);
const count = (value: unknown): string => number(value).toLocaleString('en-US');
const many = (value: unknown, one: string): string => `${count(value)} ${one}${number(value) === 1 ? '' : 's'}`;

const dateOf = (day: string): Date => new Date(`${day.slice(0, 10)}T00:00:00Z`);
/** "1 Jan" from a calendar day. */
const dayWords = (day: string): string => `${dateOf(day).getUTCDate()} ${MONTHS[dateOf(day).getUTCMonth()]}`;

/** "6:52 pm", Bangkok time. */
const timeWords = (ms: number): string => {
   const at = new Date(ms + 7 * 3_600_000);
   const hour = at.getUTCHours();
   return `${hour % 12 || 12}:${String(at.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
};

/** Dollars. Before the first exchange rate: baht, whole from ฿10 on. A cost too small to print never shows as zero. */
const moneyWords = (baht: number, rate: number | null): string => {
   const sign = rate ? '$' : '฿';
   const value = number(baht) / (rate || 1);
   if (value > 0 && value < 0.005) return `under ${sign}0.01`;
   const digits = value < (rate ? 100 : 10) ? 2 : 0;
   return `${sign}${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

/** A name someone typed at Meta: one line, cut, and a * or _ in it stays a * or _. */
const nameWords = (name: string, limit: number): string => {
   const letters = [...name.replace(/\s+/g, ' ').trim()];
   const text = letters.length > limit ? `${letters.slice(0, limit - 1).join('')}…` : letters.join('');
   return text.replace(/[\\*_~`|[\]<>]/g, '\\$&') || 'No name';
};

const spentWords = (spend: number, rate: number | null): string =>
   number(spend) > 0 ? `Spent ${moneyWords(spend, rate)}` : 'Nothing spent';

const todayWords = ({ meta, people }: SpendReport, rate: number | null): string => {
   const spend = number(meta.spend);
   const accounts = number(people.all.account);
   if (!accounts) return spend > 0 ? `${spentWords(spend, rate)} · no new account yet` : 'Nothing spent yet today.';
   const each = spend > 0 ? [`${moneyWords(spend / accounts, rate)} each`] : [];
   return [spentWords(spend, rate), many(accounts, 'new account'), ...each].join(' · ');
};

const allWords = ({ meta, people }: SpendReport, rate: number | null): string => {
   const spend = number(meta.spend);
   const { account, approved, funded, repaid } = people.all;
   if (!spend && !number(account)) return 'Nothing spent yet.';
   const line = [
      spentWords(spend, rate),
      many(account, 'new account'),
      `${count(approved)} got our yes`,
      `${count(funded)} got a loan`,
      `${count(repaid)} paid back`
   ].join(' · ');
   return number(funded) > 0 && spend > 0 ? `${line}\nOne person with a loan costs ${moneyWords(spend / number(funded), rate)}.` : line;
};

type Campaign = { name: string; spend: number; ads: SpendAd[] };

/** The ads by campaign, the one that cost most first, and so are the ads inside. */
const campaignsOf = (ads: SpendAd[]): Campaign[] => {
   const byName = new Map<string, SpendAd[]>();
   for (const ad of ads) {
      const name = (ad.campaign ?? '').trim();
      byName.set(name, [...(byName.get(name) ?? []), ad]);
   }
   return [...byName]
      .map(([name, mine]) => ({
         name,
         spend: mine.reduce((sum, ad) => sum + number(ad.spend), 0),
         ads: [...mine].sort((a, b) => number(b.spend) - number(a.spend))
      }))
      .sort((a, b) => b.spend - a.spend);
};

const metaWords = (spend: number, clicks: number, signups: number, rate: number | null): string =>
   `${moneyWords(spend, rate)} · ${many(clicks, 'click')} · ${many(signups, 'sign-up')} by Meta's count`;

const campaignWords = (campaign: Campaign, clock: SpendClockRow[], rate: number | null, withAds: boolean): string => {
   const sum = (key: 'clicks' | 'signups') => campaign.ads.reduce((total, ad) => total + number(ad[key]), 0);
   const ours = clock.filter((row) => campaign.name && row[6]?.trim() === campaign.name);
   const reached = (step: number) => count(ours.filter((row) => row[3] >= step).length);
   // The page calls an ad "Running" when Meta says ACTIVE, and nothing else.
   const running = campaign.ads.some((ad) => (ad.status ?? '').toUpperCase() === 'ACTIVE');
   const ads = withAds && campaign.ads.length > 1 ? campaign.ads.filter((ad) => number(ad.spend) > 0).slice(0, MAX_ADS) : [];
   return [
      `**${nameWords(campaign.name, 60)}** · ${running ? 'Running' : 'Off'}`,
      `Meta: spent ${metaWords(campaign.spend, sum('clicks'), sum('signups'), rate)}`,
      ours.length
         ? `Ours: ${many(ours.length, 'new account')} · ${reached(YES)} got our yes · ${reached(LOAN)} got a loan`
         : "Ours: no account with this campaign's tag yet",
      ...ads.map((ad) => `  - ${nameWords(ad.name ?? '', 50)}: ${metaWords(ad.spend, ad.clicks, ad.signups, rate)}`)
   ].join('\n');
};

const hoursWords = (clock: SpendClockRow[]): string =>
   PARTS.map(({ label, from, to }) => `${label}: **${count(clock.filter(([hour]) => hour >= from && hour <= to).length)}**`).join(' · ');

const markWords = (marks: Array<{ day: string; words: string }>): string | null => {
   if (!marks.length) return null;
   const newest = marks.reduce((last, mark) => (mark.day >= last.day ? mark : last));
   return `${newest.words.trim().replace(/[.,]+$/, '')}, since ${dayWords(newest.day)}.`;
};

const descriptionOf = ({ today, all }: SpendPostData): string => {
   // One rate for the whole post, so it never mixes dollars and baht.
   const rate = all.thbPerUsd || today.thbPerUsd || null;
   const campaigns = campaignsOf(all.ads ?? []);
   const hours = today.clock ?? [];
   const mark = markWords(all.clockMarks ?? []);

   /** With the first `shown` campaigns, and the single ads only under the first `listed` of them. */
   const write = (shown: number, listed: number): string => {
      const rest = campaigns.length - shown;
      const blocks = campaigns.slice(0, shown).map((campaign, i) => campaignWords(campaign, all.clock ?? [], rate, i < listed));
      return [
         `**Today**\n${todayWords(today, rate)}`,
         `**Since the ads began${all.adsStarted ? ` (${dayWords(all.adsStarted)})` : ''}**\n${allWords(all, rate)}`,
         ...(campaigns.length
            ? [['**Each campaign, since it began**', ...blocks, ...(rest > 0 ? [`and ${count(rest)} more`] : [])].join('\n')]
            : []),
         ...(hours.length ? [`**Today by the hour they first opened our site (Philippine time)**\n${hoursWords(hours)}`] : []),
         ...(mark ? [mark] : [])
      ].join('\n\n');
   };

   let shown = Math.min(campaigns.length, MAX_CAMPAIGNS);
   let listed = shown;
   let text = write(shown, listed);
   // Too long: first the single ads go, from the bottom up, then the campaigns.
   while (text.length >= MAX_TEXT && shown > 0) {
      if (listed > 0) listed -= 1;
      else shown -= 1;
      text = write(shown, listed);
   }
   return text;
};

export const spendPostPayload = (data: SpendPostData, nowMs: number): DiscordPayload => ({
   embeds: [
      {
         title: `Facebook ads · ${WEEKDAYS[dateOf(data.today.to).getUTCDay()]} ${dayWords(data.today.to)}`,
         url: PAGE,
         description: descriptionOf(data),
         footer: { text: `Updated ${timeWords(nowMs)} Bangkok time. It updates every hour.` }
      }
   ],
   components: linkButtonRow([{ text: 'Open the ads page', url: PAGE }])
});

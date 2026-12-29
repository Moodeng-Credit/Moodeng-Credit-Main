import { type PartnerRules, readPartnerRules } from '@/lib/partnerRules';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Moo affiliate (/affiliate) — every borrower's referrals and payouts, from public.my_affiliate_dashboard()
 * (migrations 20261026150000_affiliate_dashboard, 20261115140000_moo_affiliate_for_everyone).
 *
 * Two kinds of code, one page:
 * - the personal invite code every borrower has: $2 USDC per friend who repays on time (Shark Fighter Card,
 *   +$20 every 10 friends; was $5 before 2026-11-22), once the borrower has
 *   repaid a loan themself (`unlocked`); the $5 can be taken as a food/Grab voucher instead.
 * - Referral codes the team makes: the code's payout_amount, marked Paid in Admin → Referral codes.
 *
 * Friends who never typed the code can be added by hand (submitReferralClaim → Telegram → the team approves).
 * On a team-made code that's tracking only; on the personal code it pays if they joined in the last 30 days.
 *
 * MONEY, NEVER PEOPLE (20261226040000): their own page gets `summary` (totals and "ID 3F9A2C1B: $5", moving on paydays
 * only) and an empty `referrals`. Names, loans and due dates come only from the admin_* calls, for the team.
 */
export interface AffiliateCode {
   code: string;
   boost_amount: number;
   payout_amount: number;
   is_active: boolean;
   /** The borrower's own invite code (link /invite/CODE), not a team-made one. */
   personal?: boolean;
   /** New friends on this code earn the payout when their loan is funded (paid on the 15th and 30th). */
   pay_on_funding?: boolean;
   /** Your own page only: how many friends used it, as of the last payday. */
   uses?: number;
}

export type AffiliatePayoutStatus = 'unpaid' | 'paid' | 'voucher' | null;

export interface AffiliateReferral {
   first_name: string;
   code: string;
   joined_at: string;
   /** Tracked only, never paid (a hand-added friend on a team-made code, or one who joined long before the claim). */
   claimed?: boolean;
   personal?: boolean;
   /** A hand-added friend the team approved. */
   added_by_you?: boolean;
   /** Personal-code friends: what a voucher claim for their $5 points at. */
   friend_referral_id?: string | null;
   borrowed: boolean;
   repaid: boolean;
   /** Earned when their loan was funded (pay_on_funding code, joined after the switch) — not on repayment. */
   funded_reward?: boolean;
   /** Personal code, invite_reward = pandesal (20261201120000): the Pandesal this friend earned you (only when they did). */
   pandesal?: number | null;
   /** ...and whether you claimed it. */
   pandesal_claimed?: boolean;
   /** They repaid, but only a loan that doesn't count (held under 24h, or funded by you). */
   repaid_not_counted?: boolean;
   /** They repaid, but paid every loan off more than 2 weeks before it was due — too early to count (no $5). */
   repaid_too_early?: boolean;
   payout_amount: number;
   payout_status: AffiliatePayoutStatus;
   paid_at: string | null;
   voucher_status?: 'pending' | 'sent' | 'rejected' | null;
   voucher_php?: number | null;
   /** Who they are, so the person who invited them can tell (full name, @username, Facebook). */
   full_name?: string | null;
   username?: string | null;
   facebook_name?: string | null;
   facebook_url?: string | null;
   /** The team's call on them: none = hasn't reached the check yet, pending = being checked. */
   access?: AffiliateAccess | null;
   /** Their pre-screening (videos + questions + proof of income); null = not on that path. */
   screening?: AffiliateScreening | null;
   /** Their booked video call (start time). */
   call_at?: string | null;
   /** They missed their last call and haven't rebooked. */
   call_missed?: boolean;
}

export type AffiliateScreening = 'not_started' | 'under_review' | 'need_more' | 'validated' | 'not_fit';

export type AffiliateCheckTone = 'gray' | 'purple' | 'orange' | 'green' | 'red';

/** One status chip under a friend who isn't approved yet. */
export interface AffiliateCheck {
   kind: 'docs' | 'call';
   label: string;
   tone: AffiliateCheckTone;
   /** Set on a call booked for later: format it on the page in the viewer's time. */
   at?: string;
}

/**
 * Where a not-yet-approved friend is: their documents (pre-screening) and their call,
 * plus what the person who invited them can tell them to do next.
 */
export function friendChecks(r: AffiliateReferral, now: Date = new Date()): { checks: AffiliateCheck[]; todo: string | null } {
   const stage = referralStage(r);
   if (stage !== 'signed_up' && stage !== 'checking') return { checks: [], todo: null };
   const checks: AffiliateCheck[] = [];
   let todo: string | null = null;
   const s = r.screening ?? null;
   if (s === 'not_started') {
      checks.push({ kind: 'docs', label: 'Pre-screening not done', tone: 'gray' });
      todo = 'Ask them to finish the videos and questions';
   } else if (s === 'under_review') {
      checks.push({ kind: 'docs', label: 'Documents under review', tone: 'purple' });
      todo = 'Our team is checking their documents';
   } else if (s === 'need_more') {
      checks.push({ kind: 'docs', label: 'Needs to answer more questions', tone: 'orange' });
      todo = 'Ask them to answer our questions on Messenger';
   } else if (s === 'validated') {
      checks.push({ kind: 'docs', label: 'Documents validated', tone: 'green' });
   } else if (s === 'not_fit') {
      checks.push({ kind: 'docs', label: 'Not a fit', tone: 'red' });
      return { checks, todo: 'Our team said no after their documents' };
   }
   // The call comes after documents; show it once they're validated (or they're not on that path).
   if (s === null || s === 'validated' || r.call_at) {
      const at = r.call_at ? new Date(r.call_at) : null;
      if (at && at.getTime() > now.getTime() - 60 * 60 * 1000) {
         checks.push({ kind: 'call', label: 'Call booked', tone: 'purple', at: r.call_at as string });
         todo = 'Remind them to join their call';
      } else if (at && stage === 'checking') {
         checks.push({ kind: 'call', label: 'Call done', tone: 'green' });
         todo = null;
      } else if (r.call_missed) {
         checks.push({ kind: 'call', label: 'Missed the call', tone: 'orange' });
         todo = 'Ask them to book a new call';
      } else {
         checks.push({ kind: 'call', label: 'Call to be booked', tone: 'gray' });
         todo = 'Ask them to book their call';
      }
   }
   return { checks, todo };
}

export type AffiliateAccess = 'none' | 'pending' | 'approved' | 'rejected';

/** A name the owner sent us to check (last 30 days). `checked` = the team looked; it never says what they found. */
export interface AffiliateClaim {
   id: string;
   friend_name: string;
   status: 'pending' | 'checked' | 'rejected';
   created_at: string;
}

/**
 * The transaction ID of one reward: the start of our own payout row's id. Never a loan id or the loan's blockchain
 * transaction, those lead back to the person. Same as app_private.affiliate_tx_id.
 */
export const affiliateTxId = (rewardId: string): string => rewardId.slice(0, 8).toUpperCase();

/** One reward: "ID 3F9A2C1B: $5". No number = a bonus. */
export interface PartnerLine {
   n: number | null;
   tx: string | null;
   amount: number;
   unit: 'usd' | 'pandesal';
   status: 'paid' | 'coming' | 'voucher' | 'claimed' | 'waiting';
   /** Set while this money can be taken as a voucher instead: what the voucher claim points at. */
   ref: string | null;
}

/** Everything a partner or an inviter sees about their friends (app_private.affiliate_partner_view). Days are YYYY-MM-DD, Bangkok. */
export interface PartnerSummary {
   asOf: string;
   nextUpdate: string;
   nextPayday: string;
   joined: number;
   earned: number;
   paid: number;
   coming: number;
   /** Money already sent that no friend has earned yet. */
   aheadLeft: number;
   pandesal: number;
   /** Newest first, bonuses last. */
   friends: PartnerLine[];
}

const LINE_STATUS: ReadonlyArray<PartnerLine['status']> = ['paid', 'coming', 'voucher', 'claimed', 'waiting'];

export function parsePartnerSummary(raw: unknown): PartnerSummary | null {
   if (!raw || typeof raw !== 'object') return null;
   const s = raw as Record<string, unknown>;
   if (typeof s.as_of !== 'string' || typeof s.next_update !== 'string' || typeof s.next_payday !== 'string') return null;
   const lines = Array.isArray(s.friends) ? (s.friends as Array<Record<string, unknown>>) : [];
   return {
      asOf: s.as_of,
      nextUpdate: s.next_update,
      nextPayday: s.next_payday,
      joined: Number(s.joined) || 0,
      earned: Number(s.earned) || 0,
      paid: Number(s.paid) || 0,
      coming: Number(s.coming) || 0,
      aheadLeft: Number(s.ahead_left) || 0,
      pandesal: Number(s.pandesal) || 0,
      friends: lines.map((l) => ({
         n: Number(l.n) || null,
         tx: typeof l.tx === 'string' ? l.tx : null,
         amount: Number(l.amount) || 0,
         unit: l.unit === 'pandesal' ? 'pandesal' : 'usd',
         status: LINE_STATUS.find((known) => known === l.status) ?? 'coming',
         ref: typeof l.ref === 'string' ? l.ref : null
      }))
   };
}

/** What a closed partner still sees: money already sent. Unpaid money is never in it (it would say a friend repaid). */
export interface AffiliateClosedSummary {
   endedAt: string;
   paidFriends: number;
   sent: number;
   payments: Array<{ amount: number; tx_hash: string | null; sent_at: string }>;
}

const parseClosedSummary = (raw: unknown): AffiliateClosedSummary | null => {
   if (!raw || typeof raw !== 'object') return null;
   const s = raw as Record<string, unknown>;
   if (typeof s.ended_at !== 'string') return null;
   const payments = Array.isArray(s.payments) ? (s.payments as Array<Record<string, unknown>>) : [];
   return {
      endedAt: s.ended_at,
      paidFriends: Number(s.paid_friends) || 0,
      sent: Number(s.sent) || 0,
      payments: payments.map((p) => ({
         amount: Number(p.amount) || 0,
         tx_hash: typeof p.tx_hash === 'string' ? p.tx_hash : null,
         sent_at: String(p.sent_at)
      }))
   };
};

export interface AffiliateDashboardData {
   codes: AffiliateCode[];
   referrals: AffiliateReferral[];
   claims: AffiliateClaim[];
   /** Personal code pays out: they've repaid a loan themself (or own a team-made code). */
   unlocked: boolean;
   /** Payouts wait while they have a past-due loan (or are blocked from rewards). */
   paused: boolean;
   /** Take a $5 as a voucher instead (Giftaway on, Philippines only). */
   voucher: { available: boolean; amountPhp: number };
   /** The team turned this person's dashboard off (app_private.affiliate_dashboard_off): no friends, no codes. */
   closed?: boolean;
   /** Closed only: the frozen totals (app_private.affiliate_closed_summary). Never anything about a friend. */
   closedSummary?: AffiliateClosedSummary | null;
   /** Your own page: totals and numbers, no people. Null on the team's view, a closed page, or before the rules are signed. */
   summary?: PartnerSummary | null;
   /** A partner who still has to sign the rules: the words. Nothing else is sent until they do. */
   rules?: PartnerRules | null;
   /** Set only when an admin opens someone else's dashboard (admin_affiliate_dashboard). */
   viewing?: { id: string; username: string | null; display_name: string | null } | null;
}

/** locked = their friend repaid, but the $5 waits until they repay a loan themself. */
export type AffiliateStage =
   'paid' | 'owed' | 'voucher' | 'locked' | 'repaid' | 'too_early' | 'borrowed' | 'approved' | 'rejected' | 'checking' | 'signed_up';

export function referralStage(r: AffiliateReferral, unlocked = true): AffiliateStage {
   if (r.funded_reward && r.payout_status) return r.payout_status === 'paid' ? 'paid' : 'owed';
   if (r.repaid && r.claimed) return 'repaid';
   if (r.repaid) {
      if (r.payout_status === 'paid') return 'paid';
      if (r.payout_status === 'voucher') return 'voucher';
      if (r.personal && !r.payout_status && !unlocked) return 'locked';
      return 'owed';
   }
   if (r.repaid_too_early) return 'too_early';
   if (r.borrowed) return 'borrowed';
   if (r.access === 'rejected') return 'rejected';
   if (r.access === 'approved') return 'approved';
   if (r.access === 'pending') return 'checking';
   return 'signed_up';
}

export interface AffiliateTotals {
   signedUp: number;
   borrowed: number;
   repaid: number;
   earned: number;
   paid: number;
   owed: number;
   /** Friends with a loan out who haven't repaid yet — what's on the way once they do. */
   pending: number;
}

export function affiliateTotals(referrals: AffiliateReferral[], unlocked = true): AffiliateTotals {
   const totals: AffiliateTotals = { signedUp: referrals.length, borrowed: 0, repaid: 0, earned: 0, paid: 0, owed: 0, pending: 0 };
   for (const r of referrals) {
      const amount = Number(r.payout_amount) || 0;
      const stage = referralStage(r, unlocked);
      if (r.borrowed || r.repaid) totals.borrowed += 1;
      if (r.repaid) {
         totals.repaid += 1;
         totals.earned += amount;
      } else if (r.funded_reward && r.payout_status) {
         totals.earned += amount;
      }
      // A $5 taken as a voucher counts as paid: it's theirs, just not in USDC.
      if (stage === 'paid' || stage === 'voucher') totals.paid += amount;
      if (stage === 'owed') totals.owed += amount;
      if ((stage === 'borrowed' || stage === 'locked') && !r.claimed) totals.pending += amount;
   }
   return totals;
}

/**
 * Next payday for funded-friend rewards, in Bangkok: the 15th, or the 30th (the last day in February);
 * after the 30th it's the next month's 15th. Mirrors app_private.affiliate_payday.
 */
export function nextAffiliatePayday(now: Date = new Date()): Date {
   const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(now)
      .reduce<Record<string, number>>((acc, p) => (p.type === 'literal' ? acc : { ...acc, [p.type]: Number(p.value) }), {});
   const { year, month, day } = parts;
   const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
   const late = Math.min(30, lastDay);
   if (day <= 15) return new Date(Date.UTC(year, month - 1, 15));
   if (day <= late) return new Date(Date.UTC(year, month - 1, late));
   return new Date(Date.UTC(year, month, 15));
}

/**
 * The code shown big on the page: the one most friends signed up with (ties → the first active one).
 * Any other codes are tucked under "Other codes" so an unused one doesn't compete with the real one.
 */
export function splitCodes(
   codes: AffiliateCode[],
   referrals: AffiliateReferral[]
): { main: AffiliateCode | null; others: AffiliateCode[] } {
   if (!codes.length) return { main: null, others: [] };
   const uses = (c: AffiliateCode) => c.uses ?? referrals.filter((r) => !r.claimed && r.code === c.code).length;
   const ranked = [...codes].sort((a, b) => uses(b) - uses(a) || Number(b.is_active) - Number(a.is_active));
   return { main: ranked[0], others: ranked.slice(1) };
}

/** 1 = signed up, 2 = approved (or rejected), 3 = has a loan, 4 = repaid (the four dots on each friend's row). */
export function referralStep(r: AffiliateReferral): 1 | 2 | 3 | 4 {
   if (r.repaid || r.repaid_too_early) return 4;
   if (r.borrowed) return 3;
   return r.access === 'approved' || r.access === 'rejected' ? 2 : 1;
}

/** Badges only — reaching one pays nothing extra. Counts friends who used a code and repaid. */
export const AFFILIATE_MILESTONES = [
   { goal: 1, title: 'First friend repaid' },
   { goal: 3, title: '3 friends repaid' },
   { goal: 5, title: '5 friends repaid' },
   { goal: 10, title: '10 friends repaid' }
] as const;

export function affiliateMilestones(repaid: number) {
   return AFFILIATE_MILESTONES.map((m) => ({ ...m, progress: Math.min(repaid, m.goal), done: repaid >= m.goal }));
}

/** Friends who used a code and repaid (the team's view; your own page counts PartnerSummary.friends). */
export const repaidFriends = (referrals: AffiliateReferral[]): number => referrals.filter((r) => r.repaid && !r.claimed).length;

/**
 * Money we sent after `seenAt` (ISO, or null on first visit) — drives the "You got paid" pop-up.
 * On a first visit nothing older than 14 days counts, so long-paid money doesn't pop up as news.
 */
export function newPayments(
   payments: AffiliatePayments['payments'],
   seenAt: string | null,
   now = Date.now()
): { amount: number; latest: string | null } {
   const floor = seenAt ? Date.parse(seenAt) : now - 14 * 24 * 60 * 60 * 1000;
   let amount = 0;
   let latest: string | null = null;
   for (const p of payments) {
      if (!(Date.parse(p.sent_at) > floor)) continue;
      amount += p.amount;
      if (!latest || Date.parse(p.sent_at) > Date.parse(latest)) latest = p.sent_at;
   }
   return { amount, latest };
}

/** Raw RPC answer → typed data. Older servers (before the "for everyone" migration) omit the new keys. */
export function parseAffiliateDashboard(data: unknown): AffiliateDashboardData {
   const raw = (data ?? {}) as Partial<AffiliateDashboardData>;
   const { rules_needed: rulesNeeded, rules } = raw as { rules_needed?: unknown; rules?: unknown };
   const codes = (raw.codes ?? []).map((c) => ({ ...c, boost_amount: Number(c.boost_amount), payout_amount: Number(c.payout_amount) }));
   return {
      codes,
      referrals: (raw.referrals ?? []).map((r) => ({
         ...r,
         payout_amount: Number(r.payout_amount),
         voucher_php: r.voucher_php == null ? null : Number(r.voucher_php)
      })),
      claims: raw.claims ?? [],
      unlocked: raw.unlocked ?? codes.some((c) => !c.personal),
      paused: raw.paused === true,
      voucher: {
         available: raw.voucher?.available === true,
         amountPhp: Number(raw.voucher?.amountPhp) || AFFILIATE_VOUCHER_PHP
      },
      closed: raw.closed === true,
      closedSummary: parseClosedSummary((raw as { closed_summary?: unknown }).closed_summary),
      summary: parsePartnerSummary(raw.summary),
      rules: rulesNeeded === true ? readPartnerRules(rules) : null,
      viewing: raw.viewing ?? null
   };
}

/** What a $5 becomes as a voucher (set in the database: app_private.affiliate_voucher_php). */
export const AFFILIATE_VOUCHER_PHP = 250;

export async function fetchAffiliateDashboard(): Promise<AffiliateDashboardData> {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_affiliate_dashboard');
   if (error) throw error;
   return parseAffiliateDashboard(data);
}

/** Money actually sent to the affiliate (affiliate_payments), and what of it is paid ahead of friends who haven't repaid yet. */
export type AffiliatePayments = {
   /** `note` = ours (it can name friends): on the team's view only. */
   payments: Array<{ amount: number; tx_hash: string | null; sent_at: string; note?: string | null }>;
   sent: number;
   ahead: number;
};

export async function fetchAffiliatePayments(who?: string): Promise<AffiliatePayments> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = who
      ? await supabase.rpc('admin_affiliate_payments', { p_who: who })
      : await supabase.rpc('my_affiliate_payments');
   if (error) throw error;
   const d = (data ?? {}) as Partial<AffiliatePayments>;
   return {
      payments: Array.isArray(d.payments) ? d.payments.map((p) => ({ ...p, amount: Number(p.amount) || 0 })) : [],
      sent: Number(d.sent) || 0,
      ahead: Number(d.ahead) || 0
   };
}

/** Admins only: someone else's dashboard, read-only. who = user id or @username. */
export async function fetchAdminAffiliateDashboard(who: string): Promise<AffiliateDashboardData> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_affiliate_dashboard', { p_who: who });
   if (error) throw error;
   return parseAffiliateDashboard(data);
}

/** TEAM ONLY: a friend on a partner's code whose loan is past its deadline (app_private.affiliate_overdue_for). */
export interface AffiliateOverdueFriend {
   first_name: string;
   full_name?: string | null;
   username?: string | null;
   facebook_name?: string | null;
   facebook_url?: string | null;
   /** Digits only; set only for codes the team switched contacts on for (referral_codes.share_due_contacts). */
   whatsapp?: string | null;
   code: string;
   /** Last day they could pay on time (YYYY-MM-DD, the loan's own timezone). */
   due_date: string;
   days_late: number;
   /** Still owed on their past-due loans, USD. */
   owed: number;
   loans: number;
}

/** A phone number as digits only, or null when it is missing or too short to be one. */
function whatsappDigits(value: unknown): string | null {
   const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
   return digits.length >= 8 ? digits : null;
}

export function parseAffiliateOverdue(data: unknown): AffiliateOverdueFriend[] {
   if (!Array.isArray(data)) return [];
   return data
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .map((r) => ({
         first_name: typeof r.first_name === 'string' && r.first_name ? r.first_name : 'Friend',
         full_name: typeof r.full_name === 'string' ? r.full_name : null,
         username: typeof r.username === 'string' ? r.username : null,
         facebook_name: typeof r.facebook_name === 'string' ? r.facebook_name : null,
         facebook_url: typeof r.facebook_url === 'string' ? r.facebook_url : null,
         whatsapp: whatsappDigits(r.whatsapp),
         code: typeof r.code === 'string' ? r.code : '',
         due_date: typeof r.due_date === 'string' ? r.due_date : '',
         days_late: Math.max(1, Number(r.days_late) || 1),
         owed: Math.max(0, Number(r.owed) || 0),
         loans: Math.max(1, Number(r.loans) || 1)
      }));
}

/** Admins only: the late friends of the person at /affiliate?user=… */
export async function fetchAffiliateOverdue(who: string): Promise<AffiliateOverdueFriend[]> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_affiliate_overdue_friends', { p_who: who });
   if (error) throw error;
   return parseAffiliateOverdue(data);
}

/** "2 friends need a reminder" */
export function overdueBadgeText(n: number): string {
   return n === 1 ? '1 friend needs a reminder' : `${n} friends need a reminder`;
}

export const AFFILIATE_OVERDUE_SAMPLE: AffiliateOverdueFriend[] = [
   {
      first_name: 'Jun',
      full_name: 'Jun Reyes',
      username: 'junreyes',
      facebook_name: 'Jun Reyes',
      facebook_url: null,
      whatsapp: '639170000002',
      code: 'BELLE',
      due_date: '2026-11-24',
      days_late: 7,
      owed: 27.5,
      loans: 1
   },
   {
      first_name: 'Ana',
      full_name: 'Ana Cruz',
      username: null,
      facebook_name: 'Ana Cruz',
      facebook_url: 'https://www.facebook.com/example.ana',
      code: 'BELLE',
      due_date: '2026-11-29',
      days_late: 2,
      owed: 16.5,
      loans: 1
   }
];

/**
 * A friend on one of your codes with a payment due in the next 10 days (app_private.affiliate_due_soon_for).
 * Only codes the team switched on (referral_codes.share_due_contacts) return anyone; the only list with phone numbers.
 */
export interface AffiliateDueSoonFriend {
   first_name: string;
   full_name?: string | null;
   username?: string | null;
   facebook_name?: string | null;
   facebook_url?: string | null;
   /** Digits only (e.g. 639170000001), or null when they gave none. */
   whatsapp: string | null;
   code: string;
   /** Last day they can pay on time (YYYY-MM-DD, the loan's own timezone). */
   due_date: string;
   /** 0 = due today, 1 = tomorrow… */
   days_left: number;
   /** Still owed on their loans due in the window, USD. */
   owed: number;
   loans: number;
}

export function parseAffiliateDueSoon(data: unknown): AffiliateDueSoonFriend[] {
   if (!Array.isArray(data)) return [];
   return data
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .map((r) => {
         const digits = typeof r.whatsapp === 'string' ? r.whatsapp.replace(/\D/g, '') : '';
         return {
            first_name: typeof r.first_name === 'string' && r.first_name ? r.first_name : 'Friend',
            full_name: typeof r.full_name === 'string' ? r.full_name : null,
            username: typeof r.username === 'string' ? r.username : null,
            facebook_name: typeof r.facebook_name === 'string' ? r.facebook_name : null,
            facebook_url: typeof r.facebook_url === 'string' ? r.facebook_url : null,
            whatsapp: digits.length >= 8 ? digits : null,
            code: typeof r.code === 'string' ? r.code : '',
            due_date: typeof r.due_date === 'string' ? r.due_date : '',
            days_left: Math.max(0, Number(r.days_left) || 0),
            owed: Math.max(0, Number(r.owed) || 0),
            loans: Math.max(1, Number(r.loans) || 1)
         };
      });
}

/** Admins only: friends of the person at /affiliate?user=… with a payment due in the next 10 days. */
export async function fetchAffiliateDueSoon(who: string): Promise<AffiliateDueSoonFriend[]> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_affiliate_due_soon_friends', { p_who: who });
   if (error) throw error;
   return parseAffiliateDueSoon(data);
}

/** "Due today" / "Due tomorrow" / "Due in 4 days" */
export function dueSoonText(daysLeft: number): string {
   if (daysLeft <= 0) return 'Due today';
   return daysLeft === 1 ? 'Due tomorrow' : `Due in ${daysLeft} days`;
}

/** +63 917 000 0001 for a Philippine number, +<digits> for any other. */
export function whatsappDisplay(digits: string): string {
   const ph = /^63(\d{3})(\d{3})(\d{4})$/.exec(digits);
   return ph ? `+63 ${ph[1]} ${ph[2]} ${ph[3]}` : `+${digits}`;
}

export const AFFILIATE_DUE_SOON_SAMPLE: AffiliateDueSoonFriend[] = [
   {
      first_name: 'Maria',
      full_name: 'Maria Santos',
      username: 'mariasantos',
      facebook_name: 'Maria Santos',
      facebook_url: null,
      whatsapp: '639170000001',
      code: 'BELLE',
      due_date: '2026-12-12',
      days_left: 1,
      owed: 22,
      loans: 1
   },
   {
      first_name: 'Paolo',
      full_name: 'Paolo Garcia',
      username: null,
      facebook_name: 'Paolo Garcia',
      facebook_url: 'https://www.facebook.com/example.paolo',
      whatsapp: null,
      code: 'BELLE',
      due_date: '2026-12-18',
      days_left: 7,
      owed: 16.5,
      loans: 1
   }
];

export async function submitReferralClaim(friendName: string, friendContact: string, facebookUrl = ''): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc('submit_referral_claim', {
      p_friend_name: friendName,
      p_friend_contact: friendContact || null,
      p_facebook_url: facebookUrl || null
   });
   if (error) throw error;
}

/** The database's claim errors, in plain words. */
export function claimErrorText(message: string | undefined): string | null {
   if (!message) return null;
   if (message.includes('facebook_invalid')) return 'Paste their Facebook profile link (facebook.com/…).';
   if (message.includes('self_claim')) return 'That looks like your own account.';
   return message;
}

/** Made-up totals for /affiliate-preview: 11 joined, five friends earned $5 each, four of them paid. */
export const PARTNER_SUMMARY_SAMPLE: PartnerSummary = {
   asOf: '2026-12-15',
   nextUpdate: '2026-12-30',
   nextPayday: '2026-12-30',
   joined: 11,
   earned: 25,
   paid: 20,
   coming: 5,
   aheadLeft: 0,
   pandesal: 0,
   friends: [5, 4, 3, 2, 1].map((n) => ({ n, tx: `3F9A2C1${n}`, amount: 5, unit: 'usd', status: n === 5 ? 'coming' : 'paid', ref: null }))
};

/** The same for a borrower's own invite code: $2 a friend, one of them can be taken as a voucher. */
export const PARTNER_SUMMARY_PERSONAL_SAMPLE: PartnerSummary = {
   ...PARTNER_SUMMARY_SAMPLE,
   joined: 7,
   earned: 6,
   paid: 4,
   coming: 2,
   friends: [
      { n: 3, tx: '8B41D703', amount: 2, unit: 'usd', status: 'coming', ref: 'sample-friend' },
      { n: 2, tx: '5C0E96A2', amount: 2, unit: 'usd', status: 'voucher', ref: null },
      { n: 1, tx: 'D27F1B84', amount: 2, unit: 'usd', status: 'paid', ref: null }
   ]
};

/** ...and with invite_reward = pandesal. */
export const PARTNER_SUMMARY_PANDESAL_SAMPLE: PartnerSummary = {
   ...PARTNER_SUMMARY_SAMPLE,
   joined: 7,
   earned: 0,
   paid: 0,
   coming: 0,
   pandesal: 90,
   friends: [
      { n: 3, tx: '8B41D703', amount: 30, unit: 'pandesal', status: 'waiting', ref: null },
      { n: 2, tx: '5C0E96A2', amount: 30, unit: 'pandesal', status: 'claimed', ref: null },
      { n: 1, tx: 'D27F1B84', amount: 30, unit: 'pandesal', status: 'claimed', ref: null }
   ]
};

/** Made-up data for the dev-only /affiliate-preview route (?as=belle for a team-made code, ?locked=1 before the first repay, ?team=1 for what the team sees). */
export const AFFILIATE_SAMPLE: AffiliateDashboardData = {
   summary: PARTNER_SUMMARY_SAMPLE,
   unlocked: true,
   paused: false,
   voucher: { available: true, amountPhp: AFFILIATE_VOUCHER_PHP },
   codes: [
      { code: 'BELLE2', boost_amount: 0, payout_amount: 5, is_active: true, uses: 1 },
      { code: 'BELLE', boost_amount: 5, payout_amount: 5, is_active: true, uses: 10 }
   ],
   claims: [{ id: 'c1', friend_name: 'Lito', status: 'pending', created_at: '2026-10-26T03:00:00Z' }],
   referrals: [
      {
         first_name: 'Dan',
         code: 'BELLE',
         joined_at: '2026-10-01T03:00:00Z',
         claimed: true,
         borrowed: true,
         repaid: true,
         payout_amount: 0,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Ana',
         code: 'BELLE',
         joined_at: '2026-10-20T03:00:00Z',
         borrowed: false,
         repaid: false,
         payout_amount: 5,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Marco',
         code: 'BELLE',
         joined_at: '2026-10-12T03:00:00Z',
         borrowed: true,
         repaid: false,
         payout_amount: 5,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Joy',
         code: 'BELLE',
         joined_at: '2026-10-05T03:00:00Z',
         borrowed: true,
         repaid: true,
         payout_amount: 5,
         payout_status: 'unpaid',
         paid_at: null
      },
      {
         first_name: 'Rica',
         code: 'BELLE',
         joined_at: '2026-09-21T03:00:00Z',
         borrowed: true,
         repaid: true,
         payout_amount: 5,
         payout_status: 'paid',
         paid_at: '2026-10-08T03:00:00Z'
      }
   ]
};

/** A regular borrower's view: their personal code, $2 per friend who repays on time (the default /affiliate-preview). */
export const AFFILIATE_PERSONAL_SAMPLE: AffiliateDashboardData = {
   summary: PARTNER_SUMMARY_PERSONAL_SAMPLE,
   unlocked: true,
   paused: false,
   voucher: { available: true, amountPhp: AFFILIATE_VOUCHER_PHP },
   codes: [{ code: 'MOODEN12345', boost_amount: 0, payout_amount: 2, is_active: true, personal: true }],
   claims: [{ id: 'c2', friend_name: 'Lito', status: 'pending', created_at: '2026-11-12T03:00:00Z' }],
   referrals: [
      {
         first_name: 'Lea',
         code: 'MOODEN12345',
         joined_at: '2026-11-14T03:00:00Z',
         personal: true,
         friend_referral_id: 'fr-lea',
         full_name: 'Lea Santos',
         facebook_name: 'Lea Santos',
         access: 'rejected',
         borrowed: false,
         repaid: false,
         payout_amount: 2,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Ben',
         code: 'MOODEN12345',
         joined_at: '2026-11-12T03:00:00Z',
         personal: true,
         friend_referral_id: 'fr-ben',
         full_name: 'Ben Reyes',
         username: 'benr',
         access: 'pending',
         borrowed: false,
         repaid: false,
         payout_amount: 2,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Ana',
         code: 'MOODEN12345',
         joined_at: '2026-11-10T03:00:00Z',
         personal: true,
         friend_referral_id: 'fr-ana',
         full_name: 'Ana Cruz',
         facebook_name: 'Ana Cruz',
         facebook_url: 'https://www.facebook.com/example.ana',
         access: 'approved',
         borrowed: false,
         repaid: false,
         payout_amount: 2,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Marco',
         code: 'MOODEN12345',
         joined_at: '2026-11-04T03:00:00Z',
         personal: true,
         friend_referral_id: 'fr-marco',
         borrowed: true,
         repaid: false,
         repaid_not_counted: true,
         repaid_too_early: true,
         payout_amount: 2,
         payout_status: null,
         paid_at: null
      },
      {
         first_name: 'Joy',
         code: 'MOODEN12345',
         joined_at: '2026-10-28T03:00:00Z',
         personal: true,
         added_by_you: true,
         friend_referral_id: 'fr-joy',
         borrowed: true,
         repaid: true,
         payout_amount: 2,
         payout_status: 'unpaid',
         paid_at: null
      },
      {
         first_name: 'Rica',
         code: 'MOODEN12345',
         joined_at: '2026-10-20T03:00:00Z',
         personal: true,
         friend_referral_id: 'fr-rica',
         borrowed: true,
         repaid: true,
         payout_amount: 2,
         payout_status: 'voucher',
         paid_at: null,
         voucher_status: 'sent',
         voucher_php: 250
      },
      {
         first_name: 'Dan',
         code: 'MOODEN12345',
         joined_at: '2026-10-12T03:00:00Z',
         personal: true,
         friend_referral_id: 'fr-dan',
         borrowed: true,
         repaid: true,
         payout_amount: 2,
         payout_status: 'paid',
         paid_at: '2026-10-30T03:00:00Z'
      }
   ]
};

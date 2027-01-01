import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Friend referrals ("FREE MEAL for both of you") and food voucher claims.
 * Every rule is enforced in the database (migration 20260924160000_friend_referrals_and_vouchers);
 * these helpers only call its functions.
 */

export type VoucherReward =
   | 'first_on_time_repayment'
   | 'referral_inviter'
   | 'referral_invitee'
   | 'tier_rising'
   | 'tier_prime'
   | 'tier_apex'
   | 'streak_3'
   | 'streak_5'
   | 'affiliate_payout'
   /** A Moo-Spin prize (claimed with claim_spin_prize, see src/lib/spinWheel.ts). */
   | 'spin_win';
export type VoucherClaimStatus = 'pending' | 'sent' | 'rejected';
/** Moo-Menu pick: 'food' = Xoxo link (Jollibee & co, anywhere in PH), 'grabmart' = GrabMart (₱100+, Metro Manila & Cebu). */
export type VoucherBrand = 'food' | 'grabmart';
/** GrabMart's smallest voucher. */
export const GRABMART_MIN_PHP = 100;
export type RedeemInviteResult = 'joined' | 'invalid_code' | 'self_referral' | 'already_referred' | 'not_a_new_account';

export interface ClaimableVoucher {
   reward: VoucherReward;
   friendReferralId: string | null;
   amountPhp: number;
   /** Set for a Moo-Spin prize: the spin it was won on. */
   spinId?: string;
}

export interface VoucherClaimSummary {
   id: string;
   reward: VoucherReward;
   friendReferralId: string | null;
   status: VoucherClaimStatus;
   brand: VoucherBrand;
   amountPhp: number;
   sentAt: string | null;
   /** The borrower tapped "I got it". */
   receivedAt: string | null;
   /** The borrower tapped "Didn't get it". */
   receiptIssueAt: string | null;
   /** Once sent: the Xoxo links (food) or the GrabMart code, so the app can show them too. */
   links: string[];
}

/**
 * The on-time repayment streak, from app_private.repay_reward_preview() (migration 20261114150000).
 * A loan repaid within a day of funding counts for nothing; a late repayment (or an overdue loan) resets it.
 */
export interface RepayStreak {
   /** On-time repayments in a row right now. */
   current: number;
   /** The longest run ever: a streak voucher, once earned, stays earned. */
   best: number;
   /** The streak count that pays the next food voucher, or null when none is left. */
   nextStep: number | null;
   /** On-time repayments still needed to reach nextStep. */
   toGo: number | null;
   nextPhp: number | null;
   /**
    * Their latest repayment (last 3 days) was on time but before the loan's halfway day, so it earned
    * no voucher: when that loan would have started counting. Null otherwise. The team can unlock it.
    */
   earlyPaid?: { rewardFrom: string } | null;
}

export const EMPTY_STREAK: RepayStreak = { current: 0, best: 0, nextStep: null, toGo: null, nextPhp: null };

export interface MyRewards {
   invitedCount: number;
   qualifiedCount: number;
   wasReferred: boolean;
   streak: RepayStreak;
   claimable: ClaimableVoucher[];
   claims: VoucherClaimSummary[];
}

export const EMPTY_REWARDS: MyRewards = {
   invitedCount: 0,
   qualifiedCount: 0,
   wasReferred: false,
   streak: EMPTY_STREAK,
   claimable: [],
   claims: []
};

const PENDING_INVITE_KEY = 'moodeng.pendingInviteCode';
export const PENDING_INVITE_STORAGE_KEY = PENDING_INVITE_KEY;
const INVITE_CODE_PATTERN = /^[A-Z]{6}[0-9]{5}$/;

export const normalizeInviteCode = (code: string) => code.trim().toUpperCase();
export const isValidInviteCode = (code: string) => INVITE_CODE_PATTERN.test(normalizeInviteCode(code));
/** What /invite/:code accepts: a personal invite code or an influencer's code (IRISH2026); the server decides. */
export const isLinkableInviteCode = (code: string) => /^[A-Z0-9]{3,24}$/.test(normalizeInviteCode(code));

export async function getMyInviteCode(): Promise<string> {
   const { data, error } = await getSupabaseBrowserClient().rpc('get_my_invite_code');
   if (error) throw error;
   return String(data);
}

export async function getInviteInviter(code: string): Promise<string | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('get_invite_inviter', { p_code: normalizeInviteCode(code) });
   if (error) throw error;
   return typeof data === 'string' && data ? data : null;
}

export async function redeemFriendInvite(code: string): Promise<RedeemInviteResult> {
   const { data, error } = await getSupabaseBrowserClient().rpc('redeem_friend_invite', { p_code: normalizeInviteCode(code) });
   if (error) throw error;
   return data as RedeemInviteResult;
}

/** Any loan request of theirs, whatever became of it: after one, the server takes no code any more. */
export async function hasAnyLoanRow(): Promise<boolean> {
   const db = getSupabaseBrowserClient();
   const { data: me } = await db.auth.getSession();
   const id = me.session?.user.id;
   if (!id) throw new Error('signed out');
   const { data, error } = await db.from('loans').select('id').eq('borrower_user_id', id).limit(1);
   if (error) throw error;
   return (data ?? []).length > 0;
}

/** taken: friend = a friend's own code (rewards for both), team = a code of the team or a partner. */
export type InviteCodeAnswer = { taken: 'friend' | 'team'; code: string } | { taken: 'already' } | { refused: string };

const WRONG_CODE = 'Referral code incorrect. If you have issues, contact support.';
export const NO_CODE_AFTER_LOAN = "Friend codes are for new accounts that haven't borrowed yet.";
const REFUSED: Record<Exclude<RedeemInviteResult, 'joined' | 'invalid_code' | 'already_referred'>, string> = {
   self_referral: "That's your own code. Share it with a friend instead.",
   not_a_new_account: NO_CODE_AFTER_LOAN
};

// A team code typed in Account settings goes along with her first request (loans.referral_code_id), as it did from the loan form:
// two server checks read it there. Kept on this phone, for this account only.
const TYPED_TEAM_CODE_KEY = 'moodeng.typedTeamCode';
type TypedTeamCode = { id: string; code: string; boostAmount: number };
export function typedTeamCode(userId: string | undefined): TypedTeamCode | null {
   try {
      const kept = JSON.parse(window.localStorage.getItem(TYPED_TEAM_CODE_KEY) ?? 'null');
      return userId && kept?.userId === userId ? { id: kept.id, code: kept.code, boostAmount: Number(kept.boostAmount) || 0 } : null;
   } catch {
      return null;
   }
}
function keepTypedTeamCode(userId: string, team: TypedTeamCode) {
   try {
      window.localStorage.setItem(TYPED_TEAM_CODE_KEY, JSON.stringify({ userId, ...team }));
   } catch {
      // No storage: the code is on her account all the same.
   }
}

/** One typed code, checked by the server: a friend's code first, else a code of the team. Never throws. */
export async function takeInviteCode(typed: string, userId = ''): Promise<InviteCodeAnswer> {
   const code = normalizeInviteCode(typed);
   try {
      // Friend codes look like ABCDEF12345; anything else is a code of the team.
      if (isValidInviteCode(code)) {
         const result = await redeemFriendInvite(code);
         if (result === 'joined') return { taken: 'friend', code };
         if (result === 'already_referred') return { taken: 'already' };
         if (result !== 'invalid_code') return { refused: REFUSED[result] };
      }
      const { data, error } = await getSupabaseBrowserClient().rpc('redeem_referral_code', { code_input: code }).single();
      if (error && /already/i.test(error.message)) return { taken: 'already' };
      if (error) throw error;
      if (!data) return { refused: WRONG_CODE };
      // They have one already: the server answers with that one, and takes no second.
      if (data.already_redeemed) return { taken: 'already' };
      if (userId) keepTypedTeamCode(userId, { id: data.id, code: data.code, boostAmount: Number(data.boost_amount) || 0 });
      return { taken: 'team', code: data.code };
   } catch (error) {
      const message = (error as Error).message || '';
      console.error('Error checking an invite code:', message);
      return { refused: message.includes('Referral code') ? message : "We couldn't check that code. Please try again." };
   }
}

const toNumber = (value: unknown) => (typeof value === 'number' ? value : Number(value) || 0);
const toNumberOrNull = (value: unknown) => (value === null || value === undefined ? null : toNumber(value));

const parseStreak = (raw: unknown): RepayStreak => {
   if (!raw || typeof raw !== 'object') return EMPTY_STREAK;
   const value = raw as Record<string, unknown>;
   return {
      current: toNumber(value.current),
      best: toNumber(value.best),
      nextStep: toNumberOrNull(value.nextStep),
      toGo: toNumberOrNull(value.toGo),
      nextPhp: toNumberOrNull(value.nextPhp),
      earlyPaid:
         value.earlyPaid &&
         typeof value.earlyPaid === 'object' &&
         typeof (value.earlyPaid as Record<string, unknown>).rewardFrom === 'string'
            ? { rewardFrom: (value.earlyPaid as Record<string, string>).rewardFrom }
            : null
   };
};

/** Parses the jsonb returned by get_my_rewards(), tolerating missing keys. */
export function parseMyRewards(raw: unknown): MyRewards {
   if (!raw || typeof raw !== 'object') return EMPTY_REWARDS;
   const value = raw as Record<string, unknown>;
   const list = (key: string) => (Array.isArray(value[key]) ? (value[key] as Record<string, unknown>[]) : []);

   return {
      invitedCount: toNumber(value.invitedCount),
      qualifiedCount: toNumber(value.qualifiedCount),
      wasReferred: value.wasReferred === true,
      streak: parseStreak(value.streak),
      claimable: list('claimable').map((item) => ({
         reward: item.reward as VoucherReward,
         friendReferralId: typeof item.friendReferralId === 'string' ? item.friendReferralId : null,
         amountPhp: toNumber(item.amountPhp)
      })),
      claims: list('claims').map((item) => ({
         id: typeof item.id === 'string' ? item.id : '',
         reward: item.reward as VoucherReward,
         friendReferralId: typeof item.friendReferralId === 'string' ? item.friendReferralId : null,
         status: item.status as VoucherClaimStatus,
         brand: item.brand === 'grabmart' ? 'grabmart' : 'food',
         amountPhp: toNumber(item.amountPhp),
         sentAt: typeof item.sentAt === 'string' ? item.sentAt : null,
         receivedAt: typeof item.receivedAt === 'string' ? item.receivedAt : null,
         receiptIssueAt: typeof item.receiptIssueAt === 'string' ? item.receiptIssueAt : null,
         links: Array.isArray(item.links) ? item.links.filter((link): link is string => typeof link === 'string' && link.length > 0) : []
      }))
   };
}

export async function getMyRewards(): Promise<MyRewards> {
   const { data, error } = await getSupabaseBrowserClient().rpc('get_my_rewards');
   if (error) throw error;
   return parseMyRewards(data);
}

/** True while the borrower has a past-due, unpaid loan: vouchers can't be claimed until it is repaid. */
export async function getVouchersBlockedByOverdue(): Promise<boolean> {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_vouchers_blocked_by_overdue');
   if (error) throw error;
   return data === true;
}

export async function submitVoucherClaim(input: {
   reward: VoucherReward;
   friendReferralId: string | null;
   fullName: string;
   mobile: string;
   email?: string;
   brand?: VoucherBrand;
}): Promise<string> {
   const { data, error } = await getSupabaseBrowserClient().rpc('submit_voucher_claim', {
      p_reward: input.reward,
      p_friend_referral_id: input.friendReferralId,
      p_full_name: input.fullName,
      p_mobile: input.mobile,
      p_email: input.email || null,
      p_brand: input.brand ?? 'food'
   });
   if (error) throw error;
   return String(data);
}

/** Invite codes arrive before sign-up, so the landing page parks the code until the user has an account. */
/** Invite links are credited to an account made after the link was opened, within a week. */
const PENDING_INVITE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// Sign-up can finish slightly before the landing page stores the code (e.g. clock skew).
const PENDING_INVITE_SIGNUP_SLACK_MS = 60 * 60 * 1000;

export interface PendingInvite {
   code: string;
   parkedAt: number;
}

export function rememberPendingInvite(code: string): void {
   try {
      const pending: PendingInvite = { code: normalizeInviteCode(code), parkedAt: Date.now() };
      window.localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify(pending));
   } catch {
      // Storage can be unavailable (private mode); the invite simply won't be credited.
   }
}

export function readPendingInvite(now = Date.now()): PendingInvite | null {
   let raw: string | null = null;
   try {
      raw = window.localStorage.getItem(PENDING_INVITE_KEY);
   } catch {
      return null;
   }
   if (!raw) return null;
   let pending: Partial<PendingInvite> | null = null;
   try {
      pending = JSON.parse(raw) as Partial<PendingInvite>;
   } catch {
      pending = null;
   }
   if (
      !pending ||
      typeof pending.code !== 'string' ||
      typeof pending.parkedAt !== 'number' ||
      now - pending.parkedAt > PENDING_INVITE_MAX_AGE_MS
   ) {
      clearPendingInvite();
      return null;
   }
   return { code: pending.code, parkedAt: pending.parkedAt };
}

/** Only an account created after the invite link was opened is credited — not whoever signs in next on a shared phone. */
export const isAccountNewerThanInvite = (accountCreatedAt: string | undefined, invite: PendingInvite): boolean => {
   const created = accountCreatedAt ? Date.parse(accountCreatedAt) : Number.NaN;
   return Number.isFinite(created) && created >= invite.parkedAt - PENDING_INVITE_SIGNUP_SLACK_MS;
};

export function clearPendingInvite(): void {
   try {
      window.localStorage.removeItem(PENDING_INVITE_KEY);
   } catch {
      // Nothing to clear.
   }
}

/** One friend you invited, for the affiliate tracker on /refer (no names: the database never sends them). */
export interface InterestRefundFriend {
   joinedAt: string;
   repaid: boolean;
   /** Set once you're an affiliate and they've repaid on time: $2 coming to you (older rows: $5 or interest refund). */
   refundUsd: number | null;
   refundStatus: 'pending' | 'sent' | null;
   sentAt: string | null;
   txHash: string | null;
}

export interface MyInterestRefunds {
   friends: InterestRefundFriend[];
   totalRefundedUsd: number;
   /** USDC already sent to you (affiliate rewards plus any old interest refunds). */
   totalEarnedUsd: number;
   /** USDC owed to you, not sent yet. */
   owedUsd: number;
   /** You've repaid a loan (held 24h+), so friends who repay earn you money. */
   isAffiliate: boolean;
   /** Reward per friend who repays on time ($2 for everyday borrowers since 2026-11-22). */
   rewardUsd: number;
   /** Shark Fighter Card: friends paid so far (one stamp each). */
   stamps: number;
   /** A full card = this many stamps. */
   bonusEvery: number;
   /** Bonus for each full card. */
   bonusUsd: number;
   /** Full cards already rewarded. */
   bonusesEarned: number;
   /**
    * invite_reward switch (migration 20261201120000): 'cash' = today ($ above); 'pandesal' = friends and full
    * cards earn Pandesal to claim instead. Only sent by the server in Pandesal mode (or when Pandesal invite
    * rewards exist), so a missing key is cash.
    */
   inviteReward: 'cash' | 'pandesal';
   /** Pandesal per friend who repays on time (Pandesal mode). */
   rewardPandesal: number;
   /** Pandesal per full card (Pandesal mode). */
   bonusPandesal: number;
   /** Invite rewards waiting for "Claim" (public.claim_pandesal). */
   pandesalWaiting: { id: string; kind: 'invite_friend' | 'invite_card'; amount: number }[];
}

export const AFFILIATE_REWARD_USD = 2;
export const SHARK_BONUS_EVERY = 10;
export const SHARK_BONUS_USD = 20;
export const INVITE_PANDESAL = 30;
export const INVITE_CARD_PANDESAL = 150;

export const EMPTY_INTEREST_REFUNDS: MyInterestRefunds = {
   friends: [],
   totalRefundedUsd: 0,
   totalEarnedUsd: 0,
   owedUsd: 0,
   isAffiliate: false,
   rewardUsd: AFFILIATE_REWARD_USD,
   stamps: 0,
   bonusEvery: SHARK_BONUS_EVERY,
   bonusUsd: SHARK_BONUS_USD,
   bonusesEarned: 0,
   inviteReward: 'cash',
   rewardPandesal: INVITE_PANDESAL,
   bonusPandesal: INVITE_CARD_PANDESAL,
   pandesalWaiting: []
};

/**
 * Parses the jsonb returned by get_my_interest_refunds() (migrations 20261101120000 and
 * 20261115120000_affiliate_cash_per_friend), tolerating missing keys from the older shape.
 */
export function parseMyInterestRefunds(raw: unknown): MyInterestRefunds {
   if (!raw || typeof raw !== 'object') return EMPTY_INTEREST_REFUNDS;
   const value = raw as Record<string, unknown>;
   const friends = Array.isArray(value.friends) ? (value.friends as Record<string, unknown>[]) : [];
   const text = (item: unknown) => (typeof item === 'string' && item ? item : null);

   return {
      friends: friends.map((item) => ({
         joinedAt: text(item.joinedAt) ?? '',
         repaid: item.repaid === true,
         refundUsd: item.refundUsd === null || item.refundUsd === undefined ? null : toNumber(item.refundUsd),
         refundStatus: item.refundStatus === 'sent' ? 'sent' : item.refundStatus === 'pending' ? 'pending' : null,
         sentAt: text(item.sentAt),
         txHash: text(item.txHash)
      })),
      totalRefundedUsd: toNumber(value.totalRefundedUsd),
      totalEarnedUsd: toNumber(value.totalEarnedUsd ?? value.totalRefundedUsd),
      owedUsd: toNumber(value.owedUsd),
      isAffiliate: value.isAffiliate === true,
      rewardUsd: value.rewardUsd === undefined || value.rewardUsd === null ? AFFILIATE_REWARD_USD : toNumber(value.rewardUsd),
      stamps: toNumber(value.stamps),
      bonusEvery: Math.max(1, toNumber(value.bonusEvery) || SHARK_BONUS_EVERY),
      bonusUsd: value.bonusUsd === undefined || value.bonusUsd === null ? SHARK_BONUS_USD : toNumber(value.bonusUsd),
      bonusesEarned: toNumber(value.bonusesEarned),
      inviteReward: value.inviteReward === 'pandesal' ? 'pandesal' : 'cash',
      rewardPandesal: toNumber(value.rewardPandesal) || INVITE_PANDESAL,
      bonusPandesal: toNumber(value.bonusPandesal) || INVITE_CARD_PANDESAL,
      pandesalWaiting: (Array.isArray(value.pandesalWaiting) ? (value.pandesalWaiting as Record<string, unknown>[]) : [])
         .filter((w) => typeof w?.id === 'string' && (w.kind === 'invite_friend' || w.kind === 'invite_card'))
         .map((w) => ({ id: w.id as string, kind: w.kind as 'invite_friend' | 'invite_card', amount: toNumber(w.amount) }))
   };
}

export async function getMyInterestRefunds(): Promise<MyInterestRefunds> {
   const { data, error } = await getSupabaseBrowserClient().rpc('get_my_interest_refunds');
   if (error) throw error;
   return parseMyInterestRefunds(data);
}

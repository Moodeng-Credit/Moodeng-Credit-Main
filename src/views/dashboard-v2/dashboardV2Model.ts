import { formatCurrency, formatNumber, toNumber } from '@/utils/decimalHelpers';

import { getCreditLevelNumber, getCreditTrack, getNextCreditTier, MAX_CREDIT_LIMIT } from '@/config/creditTiers';
import { getNextCreditTier as getNextCreditTierStaging } from '@/config/creditTiersStaging';
import { borrowerRemaining } from '@/lib/feeDiscount';
import type { ClaimableVoucher, MyRewards, RepayStreak, VoucherReward } from '@/lib/friendReferrals';
import { dayMonthWords, otherLanguage } from '@/lib/otherLanguages';
import { trustPointMilestoneRuleById } from '@/shared/points';
import type { Loan } from '@/types/loanTypes';
import type { CreditLevelHint, DashboardV2Milestone, MoodengMood, MoodengTierId } from '@/views/dashboard-v2/types';
import type { DashboardMilestone } from '@/views/dashboard/dashboardHelpers';

/**
 * Moodeng growth tiers from the Figma design. "Pandesal" is the design's name for Trust Points,
 * so thresholds are compared against `user_trust_points.points_total`.
 * Pandesal comes from milestones plus +10 per on-time repayment and streak bonuses, so Prime lands
 * around 10 on-time loans and Apex around 20. Keep in sync with app_private.tier_voucher() in
 * migration 20260925090000_pandesal_repayments_and_tier_vouchers.
 */
export const MOODENG_TIERS: { id: MoodengTierId; label: string; minPandesal: number }[] = [
   { id: 'rookie', label: 'Rookie', minPandesal: 0 },
   { id: 'rising', label: 'Rising', minPandesal: 60 },
   { id: 'prime', label: 'Prime', minPandesal: 200 },
   { id: 'apex', label: 'Apex', minPandesal: 400 }
];

/** The food voucher each tier unlocks (validated and paid out by the database, not here). */
export const TIER_VOUCHERS: { reward: VoucherReward; tier: MoodengTierId; label: string; minPandesal: number; amountPhp: number }[] = [
   { reward: 'tier_rising', tier: 'rising', label: 'Rising', minPandesal: 60, amountPhp: 50 },
   { reward: 'tier_prime', tier: 'prime', label: 'Prime', minPandesal: 200, amountPhp: 100 },
   { reward: 'tier_apex', tier: 'apex', label: 'Apex', minPandesal: 400, amountPhp: 150 }
];
export const TIER_VOUCHER_REWARDS: VoucherReward[] = TIER_VOUCHERS.map((voucher) => voucher.reward);

/**
 * The repay streak: a food voucher on the 1st on-time repayment, then at 3 and 5 in a row. Validated and
 * paid out by the database; keep in sync with app_private.streak_voucher() and repay_reward_preview()
 * (migration 20261114150000_repay_streak_rewards).
 */
export const STREAK_LENGTH = 5;
export const STREAK_VOUCHERS: { reward: VoucherReward; step: number; amountPhp: number }[] = [
   { reward: 'first_on_time_repayment', step: 1, amountPhp: 50 },
   { reward: 'streak_3', step: 3, amountPhp: 50 },
   { reward: 'streak_5', step: 5, amountPhp: 50 }
];

type StreakLocale = 'en' | 'fil' | 'id' | 'th' | 'vi';
const streakLocale = (locale: string): StreakLocale =>
   locale === 'fil' || locale === 'id' || locale === 'th' || locale === 'vi' ? locale : 'en';

const STREAK_COPY: Record<
   StreakLocale,
   {
      payFor: (reward: string) => string;
      payTodayFor: (reward: string) => string;
      keep: (streak: number) => string;
      grow: (streak: number) => string;
      title: (streak: number) => string;
      startTitle: string;
      next: (reward: string) => string;
      toGo: (count: number, reward: string) => string;
      allEarned: string;
      window: (from: string, to: string, reward: string) => string;
      earlyNote: string;
      halfwayRule: string;
      earlyPaidTitle: string;
      earlyPaidBody: string;
      earlyPaidButton: string;
      countsFrom: (from: string) => string;
   }
> = {
   en: {
      payFor: (reward) => `Pay on time → ${reward}`,
      payTodayFor: (reward) => `Pay today → ${reward}`,
      keep: (streak) => `Pay today to keep your 🔥 ${streak} streak`,
      grow: (streak) => `Pay on time → 🔥 streak ${streak}`,
      title: (streak) => `🔥 ${streak} on time in a row`,
      startTitle: 'Repay on time, eat on us',
      next: (reward) => `Next on-time payment → ${reward}`,
      toGo: (count, reward) => `${count} on-time payments to go → ${reward}`,
      allEarned: 'Every streak bonus earned. Keep it going!',
      window: (from, to, reward) => `Pay ${from} – ${to} → ${reward}`,
      earlyNote: 'Paying earlier is fine, but earns no reward',
      halfwayRule: 'Counts when you pay in the 2nd half of your loan',
      earlyPaidTitle: 'Paid early, thank you! 🎉',
      earlyPaidBody: "Early payments don't get the food reward. Want it anyway? Message us.",
      earlyPaidButton: 'Message us',
      countsFrom: (from) => `🍗 Food reward counts from ${from}.`
   },
   fil: {
      payFor: (reward) => `Magbayad on time → ${reward}`,
      payTodayFor: (reward) => `Magbayad ngayon → ${reward}`,
      keep: (streak) => `Magbayad ngayon para hindi mawala ang 🔥 ${streak} streak mo`,
      grow: (streak) => `Magbayad on time → 🔥 streak ${streak}`,
      title: (streak) => `🔥 ${streak} sunod-sunod na on time`,
      startTitle: 'Magbayad on time, libre ang kain',
      next: (reward) => `Susunod na on-time na bayad → ${reward}`,
      toGo: (count, reward) => `${count} on-time na bayad pa → ${reward}`,
      allEarned: 'Nakuha mo na lahat ng streak bonus. Tuloy lang!',
      window: (from, to, reward) => `Magbayad ${from} – ${to} → ${reward}`,
      earlyNote: 'Puwedeng magbayad nang mas maaga, pero walang reward',
      halfwayRule: 'Bilang kapag nagbayad ka sa 2nd half ng loan mo',
      earlyPaidTitle: 'Maagang bayad, salamat! 🎉',
      earlyPaidBody: 'Walang food reward ang maagang bayad. Gusto mo pa rin? Mag-message sa amin.',
      earlyPaidButton: 'Mag-message sa amin',
      countsFrom: (from) => `🍗 Bilang ang food reward simula ${from}.`
   },
   // Whole sentences for the other languages too: the page translator can't match a line built around a date.
   id: {
      payFor: (reward) => `Bayar tepat waktu → ${reward}`,
      payTodayFor: (reward) => `Bayar hari ini → ${reward}`,
      keep: (streak) => `Bayar hari ini supaya 🔥 streak ${streak} tetap terjaga`,
      grow: (streak) => `Bayar tepat waktu → 🔥 streak ${streak}`,
      title: (streak) => `🔥 ${streak} kali tepat waktu berturut-turut`,
      startTitle: 'Bayar tepat waktu, kami traktir makan',
      next: (reward) => `Pembayaran tepat waktu berikutnya → ${reward}`,
      toGo: (count, reward) => `${count} pembayaran tepat waktu lagi → ${reward}`,
      allEarned: 'Semua bonus streak sudah kamu dapat. Lanjutkan terus!',
      window: (from, to, reward) => `Bayar ${from} – ${to} → ${reward}`,
      earlyNote: 'Boleh bayar lebih awal, tapi tidak dapat hadiah',
      halfwayRule: 'Dihitung kalau kamu bayar di paruh kedua masa pinjamanmu',
      earlyPaidTitle: 'Dibayar lebih awal, terima kasih! 🎉',
      earlyPaidBody: 'Pembayaran lebih awal tidak dapat hadiah makanan. Tetap mau? Kirim pesan ke kami.',
      earlyPaidButton: 'Kirim pesan ke kami',
      countsFrom: (from) => `🍗 Hadiah makanan dihitung mulai ${from}.`
   },
   th: {
      payFor: (reward) => `ชำระตรงเวลา → ${reward}`,
      payTodayFor: (reward) => `ชำระวันนี้ → ${reward}`,
      keep: (streak) => `ชำระวันนี้เพื่อรักษาสตรีค 🔥 ${streak} ของคุณ`,
      grow: (streak) => `ชำระตรงเวลา → 🔥 สตรีค ${streak}`,
      title: (streak) => `🔥 ตรงเวลาติดต่อกัน ${streak} ครั้ง`,
      startTitle: 'ชำระคืนตรงเวลา มื้อนี้เราเลี้ยง',
      next: (reward) => `ชำระตรงเวลาครั้งถัดไป → ${reward}`,
      toGo: (count, reward) => `ชำระตรงเวลาอีก ${count} ครั้ง → ${reward}`,
      allEarned: 'ได้โบนัสสตรีคครบทุกรายการแล้ว ทำต่อไปเลย!',
      window: (from, to, reward) => `ชำระ ${from} – ${to} → ${reward}`,
      earlyNote: 'ชำระเร็วกว่านั้นได้ แต่จะไม่ได้รางวัล',
      halfwayRule: 'นับเมื่อคุณชำระในช่วงครึ่งหลังของเงินกู้',
      earlyPaidTitle: 'ชำระก่อนกำหนดแล้ว ขอบคุณ! 🎉',
      earlyPaidBody: 'การชำระก่อนกำหนดไม่ได้รับรางวัลอาหาร ยังอยากได้อยู่ไหม? ส่งข้อความหาเรา',
      earlyPaidButton: 'ส่งข้อความหาเรา',
      countsFrom: (from) => `🍗 รางวัลอาหารเริ่มนับตั้งแต่ ${from}`
   },
   vi: {
      payFor: (reward) => `Trả đúng hạn → ${reward}`,
      payTodayFor: (reward) => `Trả hôm nay → ${reward}`,
      keep: (streak) => `Trả hôm nay để giữ chuỗi 🔥 ${streak} của bạn`,
      grow: (streak) => `Trả đúng hạn → 🔥 chuỗi ${streak}`,
      title: (streak) => `🔥 ${streak} lần đúng hạn liên tiếp`,
      startTitle: 'Trả đúng hạn, chúng tôi mời bạn ăn',
      next: (reward) => `Lần trả đúng hạn tiếp theo → ${reward}`,
      toGo: (count, reward) => `Còn ${count} lần trả đúng hạn → ${reward}`,
      allEarned: 'Đã nhận đủ mọi thưởng chuỗi. Tiếp tục nhé!',
      window: (from, to, reward) => `Trả ${from} – ${to} → ${reward}`,
      earlyNote: 'Trả sớm hơn cũng được, nhưng không có thưởng',
      halfwayRule: 'Được tính khi bạn trả trong nửa sau của khoản vay',
      earlyPaidTitle: 'Đã trả sớm, cảm ơn bạn! 🎉',
      earlyPaidBody: 'Trả sớm không được thưởng đồ ăn. Vẫn muốn nhận? Nhắn tin cho chúng tôi.',
      earlyPaidButton: 'Nhắn cho chúng tôi',
      countsFrom: (from) => `🍗 Thưởng đồ ăn được tính từ ${from}.`
   }
};

/** The reward's own words inside those sentences: "₱50 food", "🔥 streak 2". */
const REWARD_WORDS: Record<StreakLocale, { food: (php: number) => string; streak: (count: number) => string; pandesalStart: string }> = {
   en: { food: (php) => `₱${php} food`, streak: (count) => `🔥 streak ${count}`, pandesalStart: 'Pay on time, earn Pandesal' },
   fil: { food: (php) => `₱${php} food`, streak: (count) => `🔥 streak ${count}`, pandesalStart: 'Magbayad on time, kumita ng Pandesal' },
   id: { food: (php) => `makanan ₱${php}`, streak: (count) => `🔥 streak ${count}`, pandesalStart: 'Bayar tepat waktu, dapat Pandesal' },
   th: { food: (php) => `อาหาร ₱${php}`, streak: (count) => `🔥 สตรีค ${count}`, pandesalStart: 'ชำระตรงเวลา รับ Pandesal' },
   vi: { food: (php) => `đồ ăn ₱${php}`, streak: (count) => `🔥 chuỗi ${count}`, pandesalStart: 'Trả đúng hạn, nhận Pandesal' }
};

/**
 * What a streak step pays, as the screens show it. 'php' = today's food voucher ("₱50 food"); 'pandesal' = the
 * reward arrives as Pandesal to claim (pandesal contract, rewards_mode = "pandesal"): "15 Pandesal", amounts
 * from the server by streak step (bakery_shelf().awards; after a repayment the real claim amount). Default php:
 * every caller that passes nothing reads exactly as before.
 */
export type StreakRewardUnit =
   | { kind: 'php' }
   | {
        kind: 'pandesal';
        byStep: Partial<Record<number, number>>;
        /** The growth rewards (Milestones), keyed by the Pandesal earned they need (my_pandesal().reward_amounts.grow). */
        byPandesal?: Partial<Record<number, number>>;
     };
export const PHP_REWARD: StreakRewardUnit = { kind: 'php' };
/** Pandesal, amounts not known yet (the read is loading or failed): "Pandesal" with no number. */
export const PANDESAL_REWARD: StreakRewardUnit = { kind: 'pandesal', byStep: {} };
export const streakRewardText = (php: number, step: number | null, unit: StreakRewardUnit = PHP_REWARD, locale = 'en'): string => {
   if (unit.kind === 'php') return REWARD_WORDS[streakLocale(locale)].food(php);
   const n = step !== null ? unit.byStep[step] : undefined;
   return n ? `${n} Pandesal` : 'Pandesal';
};

/**
 * A milestone row's reward in Pandesal mode: "₱50 food voucher" (the 1st on-time repayment) becomes the Pandesal
 * that replaces it (the server's amount for step 1). Vouchers mode, or any other reward: the row as it is. Pure.
 */
export const milestoneInMode = (milestone: DashboardV2Milestone, unit: StreakRewardUnit): DashboardV2Milestone => {
   if (unit.kind !== 'pandesal' || !milestone.isVoucher) return milestone;
   const php = /₱(\d+) food voucher/.exec(milestone.reward)?.[1];
   return php ? { ...milestone, reward: streakRewardText(Number(php), 1, unit) } : milestone;
};
/** The row's picture: the coupon for a voucher in vouchers mode, the Pandesal once rewards are Pandesal. Pure. */
export const milestoneIconIsCoupon = (milestone: Pick<DashboardV2Milestone, 'isVoucher'>, unit: StreakRewardUnit) =>
   Boolean(milestone.isVoucher) && unit.kind !== 'pandesal';

/** "Dec 1" in the loan's own zone. */
const shortDate = (at: Date, zone?: string) => {
   try {
      return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });
   } catch {
      return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
   }
};

/** getRewardWindow's "Dec 1" inside a sentence: "1 Des" in Bahasa (Thai and Vietnamese too), as it came in English and Filipino. */
export const dayInSentence = (day: string, locale: string): string => {
   const lang = otherLanguage(locale);
   return lang ? dayMonthWords(day.split(' ').reverse().join(' '), lang) : day;
};

/**
 * Before a loan's halfway day, paying it earns no food voucher or streak step: the dates when it does
 * ("Dec 1" – "Dec 16", the due day). Null once that window is open, or when the dates are unknown.
 */
export const getRewardWindow = (
   due: { rewardFrom?: string | null; deadline: string; zone?: string },
   now: number = Date.now()
): { from: string; to: string } | null => {
   if (!due.rewardFrom) return null;
   const from = new Date(due.rewardFrom);
   const deadline = new Date(due.deadline);
   if (Number.isNaN(from.getTime()) || Number.isNaN(deadline.getTime()) || now >= from.getTime() || from >= deadline) return null;
   // The deadline is 00:00 after the due day, so a minute earlier is still the due day.
   return { from: shortDate(from, due.zone), to: shortDate(new Date(deadline.getTime() - 60_000), due.zone) };
};

/**
 * What paying this loan on time is worth, for the loan card: the food voucher when this payment earns
 * it, otherwise the streak it grows (or, on the due day, the streak it saves). Before the loan's halfway
 * day it names the dates that count ("Pay Dec 1 – Dec 16 → ₱50 food"). Null for an overdue loan (the
 * streak is already gone) and for someone with no streak rewards.
 */
/** What the next on-time payment earns: "₱50 food", or the streak it grows ("🔥 streak 2"). */
export const getRepayRewardLabel = (streak: RepayStreak, unit: StreakRewardUnit = PHP_REWARD, locale = 'en'): string =>
   streak.nextStep !== null && streak.toGo === 1 && streak.nextPhp
      ? streakRewardText(streak.nextPhp, streak.nextStep, unit, locale)
      : REWARD_WORDS[streakLocale(locale)].streak(streak.current + 1);

export const getRepayRewardLine = (
   streak: RepayStreak,
   daysRemaining: number,
   locale: string,
   window: { from: string; to: string } | null = null,
   unit: StreakRewardUnit = PHP_REWARD
): string | null => {
   if (daysRemaining < 0) return null;
   const copy = STREAK_COPY[streakLocale(locale)];
   const dueToday = daysRemaining === 0;
   const earnsVoucher = streak.nextStep !== null && streak.toGo === 1 && streak.nextPhp;
   if (!earnsVoucher && streak.nextStep === null && streak.current === 0) return null;
   if (window) {
      return copy.window(dayInSentence(window.from, locale), dayInSentence(window.to, locale), getRepayRewardLabel(streak, unit, locale));
   }
   if (earnsVoucher) {
      const reward = streakRewardText(streak.nextPhp as number, streak.nextStep, unit, locale);
      return dueToday ? copy.payTodayFor(reward) : copy.payFor(reward);
   }
   if (dueToday && streak.current > 0) return copy.keep(streak.current);
   return copy.grow(streak.current + 1);
};

/**
 * Pandesal mode's words for the halfway rule (voucher-mode follow-up; Filipino is a DRAFT for the native check).
 * What the database does (proved in supabase/tests/voucher_mode_copy.test.sql, section E): a repayment before the
 * loan's halfway day still gets the usual on-time Pandesal (+10 earned), but not the streak reward (no first-on-time
 * / 3 / 5 in a row Pandesal to claim, no streak step). So the words name the streak reward, never "no Pandesal".
 */
export const PANDESAL_RULE_COPY: Record<StreakLocale, { earlyNote: string; earlyPaidBody: string; countsFrom: (from: string) => string }> =
   {
      en: {
         earlyNote: 'Paying earlier is fine. You still get your usual Pandesal, but not the streak reward.',
         earlyPaidBody: 'Early payments still get your usual Pandesal, but not the streak reward. Want it anyway? Message us.',
         countsFrom: (from) => `🥖 Streak Pandesal counts from ${from}.`
      },
      fil: {
         earlyNote: 'Puwedeng magbayad nang mas maaga. May karaniwang Pandesal ka pa rin, pero walang streak reward.',
         earlyPaidBody:
            'May karaniwang Pandesal ka pa rin sa maagang bayad, pero walang streak reward. Gusto mo pa rin? Mag-message sa amin.',
         countsFrom: (from) => `🥖 Bilang ang streak Pandesal simula ${from}.`
      },
      id: {
         earlyNote: 'Boleh bayar lebih awal. Kamu tetap dapat Pandesal seperti biasa, tapi tidak dapat hadiah streak.',
         earlyPaidBody:
            'Pembayaran lebih awal tetap dapat Pandesal seperti biasa, tapi tidak dapat hadiah streak. Tetap mau? Kirim pesan ke kami.',
         countsFrom: (from) => `🥖 Pandesal streak dihitung mulai ${from}.`
      },
      th: {
         earlyNote: 'ชำระเร็วกว่านั้นได้ คุณยังได้รับ Pandesal ตามปกติ แต่ไม่ได้รางวัลสตรีค',
         earlyPaidBody: 'การชำระก่อนกำหนดยังได้รับ Pandesal ตามปกติ แต่ไม่ได้รางวัลสตรีค ยังอยากได้อยู่ไหม? ส่งข้อความหาเรา',
         countsFrom: (from) => `🥖 Pandesal สตรีคเริ่มนับตั้งแต่ ${from}`
      },
      vi: {
         earlyNote: 'Trả sớm hơn cũng được. Bạn vẫn nhận Pandesal như thường lệ, nhưng không có phần thưởng chuỗi.',
         earlyPaidBody: 'Trả sớm vẫn nhận Pandesal như thường lệ, nhưng không có phần thưởng chuỗi. Vẫn muốn nhận? Nhắn tin cho chúng tôi.',
         countsFrom: (from) => `🥖 Pandesal chuỗi được tính từ ${from}.`
      }
   };

/** Small print for the halfway rule: under an early loan's reward line, the streak card, the paid screen. */
export const getRewardRuleCopy = (locale: string, unit: StreakRewardUnit = PHP_REWARD) => {
   const copy = STREAK_COPY[streakLocale(locale)];
   // The food reward lines become the streak's Pandesal in Pandesal mode; vouchers mode reads exactly as before.
   const pdl = unit.kind === 'pandesal' ? PANDESAL_RULE_COPY[streakLocale(locale)] : null;
   return {
      earlyNote: pdl ? pdl.earlyNote : copy.earlyNote,
      halfwayRule: copy.halfwayRule,
      earlyPaidTitle: copy.earlyPaidTitle,
      earlyPaidBody: pdl ? pdl.earlyPaidBody : copy.earlyPaidBody,
      earlyPaidButton: copy.earlyPaidButton,
      countsFrom: (from: string) => (pdl ?? copy).countsFrom(dayInSentence(from, locale))
   };
};

/** Title + caption for the streak card. */
export const getStreakCardCopy = (
   streak: RepayStreak,
   locale: string,
   unit: StreakRewardUnit = PHP_REWARD
): { title: string; caption: string } => {
   const copy = STREAK_COPY[streakLocale(locale)];
   const pdl = unit.kind === 'pandesal';
   // "Repay on time, eat on us" promises food: in Pandesal mode the start title says what it earns instead.
   const start = pdl ? REWARD_WORDS[streakLocale(locale)].pandesalStart : copy.startTitle;
   const title = streak.current > 0 ? copy.title(streak.current) : start;
   if (streak.nextStep === null || !streak.toGo || !streak.nextPhp) return { title, caption: copy.allEarned };
   const reward = streakRewardText(streak.nextPhp, streak.nextStep, unit, locale);
   return { title, caption: streak.toGo === 1 ? copy.next(reward) : copy.toGo(streak.toGo, reward) };
};

/** The streak card shows once there is a streak to grow or a streak reward left to earn. */
export const hasStreakToShow = (streak: RepayStreak): boolean => streak.current > 0 || streak.nextStep !== null;

/** Milestones the new design shows on the dashboard, in order. Verification has its own banner. */
const DASHBOARD_MILESTONE_IDS = ['first-loan-request', 'first-funded-loan', 'first-on-time-repayment'];

/**
 * SAMPLE DATA: the design rewards the first on-time repayment with a food voucher.
 * No voucher backend exists yet, so this label is design-only.
 */
const VOUCHER_REWARD_OVERRIDES: Record<string, string> = {
   'first-on-time-repayment': '₱50 food voucher'
};

export const getMoodengTier = (pandesal: number): MoodengTierId => {
   const tier = [...MOODENG_TIERS].reverse().find((candidate) => pandesal >= candidate.minPandesal);
   return tier?.id ?? 'rookie';
};

export const getMoodengMood = ({
   isVerified,
   hasUnpaidFundedLoan,
   hasRepaidLoan,
   hasOverdueLoan = false
}: {
   isVerified: boolean;
   hasUnpaidFundedLoan: boolean;
   hasRepaidLoan: boolean;
   /** Designer: an overdue loan shows the waiting hippo, not the happy eating one. */
   hasOverdueLoan?: boolean;
}): MoodengMood => {
   if (!isVerified || hasOverdueLoan) return 'waiting';
   if (hasUnpaidFundedLoan) return 'loan';
   if (hasRepaidLoan) return 'repaid';
   return 'waiting';
};

/**
 * The borrower's open full-limit (credit-building) loan, if any: funded and not yet fully repaid, at or
 * above the current limit. Repaying it in full is what unlocks the next level.
 */
export const findOpenFullLimitLoan = (loans: Loan[], creditLimit: number): Loan | undefined =>
   loans.find(
      (loan) =>
         loan.loanStatus === 'Lent' && loan.repaymentStatus !== 'Paid' && !loan.refundedAt && toNumber(loan.loanAmount) >= creditLimit
   );

/**
 * Credit level + what it takes to reach the next one. Only a full-limit loan, fully repaid, unlocks the
 * next level — smaller (trust-building) loans never do, however much they add up to — so the hint is
 * either "borrow your full limit" or, while that loan is out, how much of it is left to repay.
 */
export const getCreditLevelProgress = ({
   creditLimit,
   isVerified,
   loans,
   joinedAt,
   ladderLive = false
}: {
   creditLimit: number;
   isVerified: boolean;
   loans: Loan[];
   /** users.created_at: before October 2026 = Track A (the old ladder). */
   joinedAt?: string | null;
   /**
    * The ladder gate is open (src/lib/ladderGate.ts). False (the default, and while it is closed) = today's
    * website: "Verify to unlock your $15 loan" and staging's next limit (creditTiersStaging).
    */
   ladderLive?: boolean;
}): { level: number; progress: number; hint: CreditLevelHint } => {
   if (!isVerified || creditLimit <= 0) {
      return {
         level: 0,
         progress: 0,
         hint: { highlight: 'Verify', rest: ladderLive ? ' to unlock your first loan' : ' to unlock your $15 loan' }
      };
   }

   const level = getCreditLevelNumber(creditLimit, getCreditTrack(joinedAt));

   if (creditLimit >= MAX_CREDIT_LIMIT) {
      return { level, progress: 1, hint: { highlight: 'Top', rest: ' level reached' } };
   }

   const openLoan = findOpenFullLimitLoan(loans, creditLimit);
   // Name the amount it unlocks ("a $25 limit"): with $10 steps the amount says more than the level.
   const nextTier = ladderLive ? getNextCreditTier : getNextCreditTierStaging;
   const nextLimit = ` a $${formatNumber(nextTier(creditLimit, joinedAt, openLoan?.fundedAt))} limit`;
   if (openLoan) {
      const total = toNumber(openLoan.totalRepaymentAmount);
      const repaid = toNumber(openLoan.repaidAmount);
      const remaining = borrowerRemaining(openLoan); // total − repaid, less an attached fee discount
      const progress = total > 0 ? Math.min(Math.max(repaid / total, 0), 1) : 0;
      return { level, progress, hint: { highlight: `$${formatCurrency(remaining)}`, rest: ` left to repay for${nextLimit}` } };
   }

   return { level, progress: 0, hint: { highlight: `$${formatNumber(creditLimit)}`, rest: ` full-limit loan unlocks${nextLimit}` } };
};

/** The designer's shorter titles for the shared milestones (same rules, same points). */
const MILESTONE_TITLES: Record<string, string> = {
   'first-loan-request': 'Post your first loan request',
   'first-funded-loan': 'Get funded by a moo-lender',
   'first-on-time-repayment': 'Repay a loan on time',
   'two-on-time-streak': '2-loan on-time streak',
   'full-limit-credit-builder': 'Repay a full-limit loan',
   'two-unique-lenders': 'Borrow from 2 moo-lenders',
   'repay-100-total': 'Repay $100 total',
   'trusted-borrower-candidate': 'Become a trusted borrower'
};

/** The dashboard's title for a milestone id, falling back to the shared rule's title. */
export const getMilestoneTitle = (id: string): string => MILESTONE_TITLES[id] ?? trustPointMilestoneRuleById[id]?.title ?? id;

const TOP_REWARD_MILESTONE_ID = 'trusted-borrower-candidate';

/**
 * Every borrower milestone except verification (the design shows that as a banner), with next/locked
 * re-assigned so the first open milestone is the one to "Get".
 */
export const toDashboardV2MilestoneList = (milestones: DashboardMilestone[]): DashboardV2Milestone[] => {
   let nextAssigned = false;

   return milestones
      .filter((milestone) => milestone.id !== 'verify-identity')
      .map((milestone) => {
         let status: DashboardV2Milestone['status'] = 'unlocked';
         if (milestone.status !== 'unlocked') {
            status = nextAssigned ? 'locked' : 'next';
            nextAssigned = true;
         }

         const voucherReward = VOUCHER_REWARD_OVERRIDES[milestone.id];

         return {
            id: milestone.id,
            title: MILESTONE_TITLES[milestone.id] ?? milestone.title,
            reward: voucherReward ?? `+${milestone.points ?? 0} Pandesal`,
            status,
            isVoucher: Boolean(voucherReward),
            points: milestone.points ?? 0,
            isTopReward: milestone.id === TOP_REWARD_MILESTONE_ID,
            actionLabel: milestone.actionLabel,
            actionTo: milestone.actionTo
         };
      });
};

/** The three milestones the dashboard card shows, in design order. */
export const toDashboardV2Milestones = (milestones: DashboardMilestone[]): DashboardV2Milestone[] => {
   const list = toDashboardV2MilestoneList(milestones);
   return DASHBOARD_MILESTONE_IDS.map((id) => list.find((milestone) => milestone.id === id)).filter(
      (milestone): milestone is DashboardV2Milestone => Boolean(milestone)
   );
};

/** Pandesal needed for the next Moodeng tier ("Grow Trust with feeding 10/50"), or null at Apex. */
export const getNextTierGoal = (pandesal: number): number | null =>
   MOODENG_TIERS.find((tier) => tier.minPandesal > pandesal)?.minPandesal ?? null;

const PRODUCTION_ORIGIN = 'https://moodeng.app';

/**
 * Public invite link for the referral screen, on the site the borrower is using (so a link shared from a
 * preview deployment opens that preview, where the code exists).
 */
export const buildInviteLink = (code: string, origin = typeof window === 'undefined' ? PRODUCTION_ORIGIN : window.location.origin) =>
   `${origin.startsWith('http') ? origin : PRODUCTION_ORIGIN}/invite/${encodeURIComponent(code)}`;

export type VoucherState = 'claimable' | 'pending' | 'sent' | 'rejected' | 'none' | 'loading';

/** Where a voucher stands, as reported by the database (the UI never decides eligibility itself). */
export const getVoucherState = (
   rewards: MyRewards,
   rewardsFor: VoucherReward[],
   isLoading = false
): { state: VoucherState; voucher: ClaimableVoucher | null } => {
   if (isLoading) return { state: 'loading', voucher: null };
   const voucher = rewards.claimable.find((item) => rewardsFor.includes(item.reward)) ?? null;
   if (voucher) return { state: 'claimable', voucher };

   const claim = rewards.claims.find((item) => rewardsFor.includes(item.reward));
   return { state: claim ? claim.status : 'none', voucher: null };
};

export const OWN_VOUCHER: VoucherReward[] = ['first_on_time_repayment'];
export const REFERRAL_VOUCHERS: VoucherReward[] = ['referral_invitee', 'referral_inviter'];

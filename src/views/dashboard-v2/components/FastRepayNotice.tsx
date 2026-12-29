import { useEffect, useMemo, useState } from 'react';

import { Check, Hourglass, Lock } from 'lucide-react';
import posthog from 'posthog-js';
import { useSelector } from 'react-redux';

import { useFriendReferrals } from '@/hooks/useFriendReferrals';
import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { usePace } from '@/hooks/usePace';
import { useSwipeIndex } from '@/hooks/useSwipeIndex';

import { EARLY_MIN_DAYS } from '@/config/creditTiers';
import { useLocalization } from '@/i18n';
import { getEffectiveCreditLimit, onSecondHalfRule } from '@/lib/creditLeveling';
import type { RepayStreak } from '@/lib/friendReferrals';
import { isUserVerified } from '@/lib/isUserVerified';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { useLadderLive } from '@/lib/ladderGate';
import { isPaceCapping } from '@/lib/pace';
import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import type { RootState } from '@/store/store';
import type { Loan } from '@/types/loanTypes';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import { dayInSentence } from '@/views/dashboard-v2/dashboardV2Model';
import { type FastRepayNotice, getFastRepayNotice, isFastRepayNoticeDue } from '@/views/dashboard-v2/fastRepayNotice';
import { getFastRepayNotice as getFastRepayNoticeStaging } from '@/views/dashboard-v2/fastRepayNoticeStaging';
import { sentenceDateLocale } from '@/views/dashboard-v2/limitSpinDisplay';
import { useStreakRewardUnit } from '@/views/pandesal/entry';

// "Before you repay" carousel (George, 2026-11-24): for a loan funded under 48 hours ago, one or two
// cards to look through before paying it back: keep it 2+ days so it raises your limit, and the days
// that earn the food reward. Each line comes from the real rules (fastRepayNotice.ts), with their own
// dates. Shown on the dashboard and on Repay; closing it hides it for 24 hours (it can come back once
// while the 48 hours last). They swipe or tap Next through the cards; ✕ and "Got it" are on the last
// one. Card 1 has an optional "Why?" link that flips it to the reason (worded around showing you can
// hold a loan, never "people gamed it"). Same look as the dashboard's other popups (RatesAnnouncement).
// Previews: ?fast=1.

const PRIMARY_GRADIENT = 'linear-gradient(77.66deg, #9584ff 0.5%, #6b55f7 98.16%)';
const GOLD_TEXT = 'text-[#b07800] dark:text-[#ffe27a]';

type Slide = 'limit' | 'food';

const COPY = {
   en: {
      title: 'Before you repay',
      limitTitle: 'Keep your loan 2+ days',
      limitTitleHalf: 'Pay in the 2nd half of your loan',
      before: (when: string) => `Before ${when}`,
      from: (when: string) => `From ${when}`,
      limitStays: (amount: number) => `Stays $${amount}`,
      limitUp: (amount: number) => `Limit $${amount}`,
      // raise_amount_hidden: the same slide without the dollars.
      hHeadline: 'Wait and it grows more',
      hHeadlineOld: 'Wait and your limit grows',
      hGrows: 'Limit grows',
      hGrowsMore: 'Limit grows more',
      foodTitle: 'Best days to pay',
      noReward: 'No reward',
      why: 'Why?',
      whyTitle: 'Why 2+ days?',
      whyTitleHalf: 'Why the 2nd half?',
      whyLines: [
         'Your limit grows when you show you can hold a loan and pay on time.',
         'Paying back in 1–2 days doesn’t show that yet.',
         'Keep it 2+ days, pay on time → limit goes up.'
      ],
      whyLinesHalf: [
         'Your limit grows when you show you can hold a loan and pay on time.',
         'Paying back in the first half doesn’t show that yet.',
         'Pay in the 2nd half, on time → limit goes up.'
      ],
      back: 'Back',
      next: 'Next',
      gotIt: 'Got it',
      close: 'Close',
      // +$1 rule (spec design-plus-one §1): paying now adds a little, waiting adds more.
      limitTitleGrow: 'Wait a little, grow more',
      whyTitleGrow: 'Why more later?',
      whyLinesGrow: (d: string) => [
         'Paying back always adds a little.',
         'Keeping your loan longer shows you can hold it.',
         `Pay from ${d}, on time → your limit grows more.`
      ],
      payToday: 'Pay today',
      payFrom: (d: string) => `Pay from ${d}`
   },
   fil: {
      title: 'Bago ka magbayad',
      limitTitle: 'Hawakan muna ang loan nang 2+ araw',
      limitTitleHalf: 'Magbayad sa 2nd half ng loan mo',
      before: (when: string) => `Bago ${when}`,
      from: (when: string) => `Simula ${when}`,
      limitStays: (amount: number) => `$${amount} pa rin`,
      limitUp: (amount: number) => `Limit $${amount}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hHeadline: 'Maghintay at mas lalaki ito',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hHeadlineOld: 'Maghintay at lalaki ang limit mo',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrows: 'Lalaki ang limit',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrowsMore: 'Mas lalaki ang limit',
      foodTitle: 'Pinakamagandang araw magbayad',
      noReward: 'Walang reward',
      why: 'Bakit?',
      whyTitle: 'Bakit 2+ araw?',
      whyTitleHalf: 'Bakit sa 2nd half?',
      whyLines: [
         'Tumataas ang limit kapag kaya mong hawakan ang loan at magbayad on time.',
         'Hindi pa iyon makikita kung babayaran mo agad sa 1–2 araw.',
         'Hawakan nang 2+ araw, magbayad on time → tataas ang limit.'
      ],
      whyLinesHalf: [
         'Tumataas ang limit kapag kaya mong hawakan ang loan at magbayad on time.',
         'Hindi pa iyon makikita kung babayaran mo sa unang kalahati.',
         'Magbayad sa 2nd half, on time → tataas ang limit.'
      ],
      back: 'Bumalik',
      next: 'Susunod',
      gotIt: 'Sige',
      close: 'Isara',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      limitTitleGrow: 'Maghintay nang kaunti, mas lalaki',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      whyTitleGrow: 'Bakit mas malaki mamaya?',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      whyLinesGrow: (d: string) => [
         'May dagdag tuwing nagbabayad ka.',
         'Kapag mas matagal mong hawak ang loan, makikita namin na kaya mo ito.',
         `Magbayad mula ${d}, on time → mas lalaki ang limit mo.`
      ],
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      payToday: 'Magbayad ngayon',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      payFrom: (d: string) => `Magbayad mula ${d}`
   },
   id: {
      title: 'Sebelum kamu bayar',
      limitTitle: 'Pegang pinjamanmu 2+ hari',
      limitTitleHalf: 'Bayar di paruh kedua masa pinjaman',
      before: (when: string) => `Sebelum ${when}`,
      from: (when: string) => `Mulai ${when}`,
      limitStays: (amount: number) => `Tetap $${amount}`,
      limitUp: (amount: number) => `Limit $${amount}`,
      hHeadline: 'Tunggu, dan limitmu naik lebih banyak',
      hHeadlineOld: 'Tunggu, dan limitmu naik',
      hGrows: 'Limit naik',
      hGrowsMore: 'Limit naik lebih banyak',
      foodTitle: 'Hari terbaik untuk bayar',
      noReward: 'Tanpa hadiah',
      why: 'Kenapa?',
      whyTitle: 'Kenapa 2+ hari?',
      whyTitleHalf: 'Kenapa paruh kedua?',
      whyLines: [
         'Limitmu naik kalau kamu menunjukkan bisa memegang pinjaman dan membayar tepat waktu.',
         'Membayar dalam 1–2 hari belum menunjukkan itu.',
         'Pegang 2+ hari, bayar tepat waktu → limit naik.'
      ],
      whyLinesHalf: [
         'Limitmu naik kalau kamu menunjukkan bisa memegang pinjaman dan membayar tepat waktu.',
         'Membayar di paruh pertama belum menunjukkan itu.',
         'Bayar di paruh kedua, tepat waktu → limit naik.'
      ],
      back: 'Kembali',
      next: 'Berikutnya',
      gotIt: 'Mengerti',
      close: 'Tutup',
      limitTitleGrow: 'Tunggu sebentar, naik lebih banyak',
      whyTitleGrow: 'Kenapa lebih banyak nanti?',
      whyLinesGrow: (d: string) => [
         'Setiap pembayaran selalu menambah sedikit.',
         'Memegang pinjaman lebih lama menunjukkan kamu mampu.',
         `Bayar mulai ${d}, tepat waktu → limitmu naik lebih banyak.`
      ],
      payToday: 'Bayar hari ini',
      payFrom: (d: string) => `Bayar mulai ${d}`
   },
   th: {
      title: 'ก่อนชำระคืน',
      limitTitle: 'ถือเงินกู้ไว้ 2 วันขึ้นไป',
      limitTitleHalf: 'ชำระในช่วงครึ่งหลังของเงินกู้',
      before: (when: string) => `ก่อน ${when}`,
      from: (when: string) => `ตั้งแต่ ${when}`,
      limitStays: (amount: number) => `คงเดิม $${amount}`,
      limitUp: (amount: number) => `วงเงิน $${amount}`,
      hHeadline: 'รออีกนิด วงเงินจะเพิ่มมากขึ้น',
      hHeadlineOld: 'รออีกนิด แล้ววงเงินจะเพิ่ม',
      hGrows: 'วงเงินเพิ่ม',
      hGrowsMore: 'วงเงินเพิ่มมากขึ้น',
      foodTitle: 'วันที่ดีที่สุดในการชำระ',
      noReward: 'ไม่มีรางวัล',
      why: 'ทำไม?',
      whyTitle: 'ทำไมต้อง 2 วันขึ้นไป?',
      whyTitleHalf: 'ทำไมต้องครึ่งหลัง?',
      whyLines: [
         'วงเงินจะเพิ่มเมื่อคุณแสดงให้เห็นว่าถือเงินกู้ได้และชำระตรงเวลา',
         'การชำระคืนภายใน 1–2 วันยังไม่แสดงให้เห็นสิ่งนั้น',
         'ถือไว้ 2 วันขึ้นไป ชำระตรงเวลา → วงเงินเพิ่ม'
      ],
      whyLinesHalf: [
         'วงเงินจะเพิ่มเมื่อคุณแสดงให้เห็นว่าถือเงินกู้ได้และชำระตรงเวลา',
         'การชำระคืนในช่วงครึ่งแรกยังไม่แสดงให้เห็นสิ่งนั้น',
         'ชำระในช่วงครึ่งหลัง ตรงเวลา → วงเงินเพิ่ม'
      ],
      back: 'ย้อนกลับ',
      next: 'ถัดไป',
      gotIt: 'เข้าใจแล้ว',
      close: 'ปิด',
      limitTitleGrow: 'รออีกนิด เพิ่มได้มากกว่า',
      whyTitleGrow: 'ทำไมทีหลังถึงเพิ่มมากกว่า?',
      whyLinesGrow: (d: string) => [
         'การชำระคืนช่วยเพิ่มวงเงินเล็กน้อยเสมอ',
         'การถือเงินกู้นานขึ้นแสดงว่าคุณดูแลได้',
         `ชำระตั้งแต่ ${d} ตรงเวลา → วงเงินเพิ่มมากขึ้น`
      ],
      payToday: 'ชำระวันนี้',
      payFrom: (d: string) => `ชำระตั้งแต่ ${d}`
   },
   vi: {
      title: 'Trước khi bạn trả',
      limitTitle: 'Giữ khoản vay từ 2 ngày trở lên',
      limitTitleHalf: 'Trả vào nửa sau của kỳ vay',
      before: (when: string) => `Trước ${when}`,
      from: (when: string) => `Từ ${when}`,
      limitStays: (amount: number) => `Vẫn $${amount}`,
      limitUp: (amount: number) => `Hạn mức $${amount}`,
      hHeadline: 'Đợi thêm, hạn mức tăng nhiều hơn',
      hHeadlineOld: 'Đợi thêm, hạn mức sẽ tăng',
      hGrows: 'Hạn mức tăng',
      hGrowsMore: 'Hạn mức tăng nhiều hơn',
      foodTitle: 'Những ngày trả tốt nhất',
      noReward: 'Không có thưởng',
      why: 'Vì sao?',
      whyTitle: 'Vì sao từ 2 ngày trở lên?',
      whyTitleHalf: 'Vì sao nửa sau?',
      whyLines: [
         'Hạn mức tăng khi bạn cho thấy mình giữ được khoản vay và trả đúng hạn.',
         'Trả lại trong 1–2 ngày chưa cho thấy điều đó.',
         'Giữ từ 2 ngày trở lên, trả đúng hạn → hạn mức tăng.'
      ],
      whyLinesHalf: [
         'Hạn mức tăng khi bạn cho thấy mình giữ được khoản vay và trả đúng hạn.',
         'Trả trong nửa đầu chưa cho thấy điều đó.',
         'Trả vào nửa sau, đúng hạn → hạn mức tăng.'
      ],
      back: 'Quay lại',
      next: 'Tiếp theo',
      gotIt: 'Đã hiểu',
      close: 'Đóng',
      limitTitleGrow: 'Đợi một chút, tăng nhiều hơn',
      whyTitleGrow: 'Vì sao trả sau tăng nhiều hơn?',
      whyLinesGrow: (d: string) => [
         'Mỗi lần trả nợ đều giúp hạn mức tăng một chút.',
         'Giữ khoản vay lâu hơn cho thấy bạn quản lý được.',
         `Trả từ ${d}, đúng hạn → hạn mức tăng nhiều hơn.`
      ],
      payToday: 'Trả hôm nay',
      payFrom: (d: string) => `Trả từ ${d}`
   }
};

// Moodeng art made for these cards (Gemini, from the hello / waiting / approved hippos so it matches
// the app's cutest ones: big shiny eyes, open smile, no teeth showing). New file names bust the cache.
const SLIDE_ART: Record<Slide, string> = {
   limit: '/fast-repay/keep-two-days-v2.webp',
   food: '/fast-repay/best-days-food-v2.webp'
};

/**
 * One line of the card's mini schedule: grey "too early" or green "this counts". `neutral` (the +$1 rule,
 * spec design-plus-one §1): paying now also adds something, so no lock: a purple dot and the result in gold.
 */
export function TimeRow({ good, when, result, neutral = false }: { good: boolean; when: string; result: string; neutral?: boolean }) {
   return (
      <li
         className={`flex items-center gap-2.5 rounded-[16px] border-2 px-3 py-2.5 text-left ${
            good
               ? 'border-[#9fe3b4] bg-[#eefbf2] dark:border-[#2f6b45] dark:bg-[#123222]'
               : 'border-transparent bg-[#f4f2f8] dark:bg-[#211a2d]'
         }`}
      >
         <span
            aria-hidden="true"
            className={`grid size-7 shrink-0 place-items-center rounded-full ${
               good ? 'bg-[#4aa256] text-white' : 'bg-[#e2dde9] text-[#8f86a0] dark:bg-[#33294a] dark:text-[#a99cb8]'
            }`}
         >
            {good ? (
               <Check className="size-4" strokeWidth={3} />
            ) : neutral ? (
               <span className="size-1.5 rounded-full bg-[#6b55f7]" />
            ) : (
               <Lock className="size-3.5" strokeWidth={2.5} />
            )}
         </span>
         <span
            className={`min-w-0 flex-1 text-[14px] font-semibold leading-[18px] ${
               good ? 'text-[#1f5c33] dark:text-[#bfeccc]' : neutral ? 'text-[#3b2f4a] dark:text-[#e6def2]' : 'text-[#8f86a0] dark:text-[#a99cb8]'
            }`}
         >
            {when}
         </span>
         <span
            className={`shrink-0 text-[15px] font-extrabold leading-[18px] ${
               good ? 'text-[#2f8a4a] dark:text-[#7fd693]' : neutral ? 'text-[#b07800] dark:text-[#ffe27a]' : 'text-[#8f86a0] dark:text-[#a99cb8]'
            }`}
         >
            {result}
         </span>
      </li>
   );
}

// Preview (?fast=1): a $15 loan funded 3 hours ago, due in 30 days, first on-time payment pays ₱50.
const PREVIEW_STREAK: RepayStreak = { current: 0, best: 0, nextStep: 1, toGo: 1, nextPhp: 50 };
export const buildFastRepayPreviewLoan = (now: number = Date.now()): Loan =>
   ({
      id: 'preview-fast-repay',
      loanAmount: 15,
      totalRepaymentAmount: 16.5,
      repaidAmount: 0,
      loanStatus: 'Lent',
      fundedAt: new Date(now - 3 * 3_600_000).toISOString(),
      dueDate: new Date(now + 30 * 864e5).toISOString(),
      dueTimezone: 'Asia/Manila'
   }) as unknown as Loan;

// Facebook's in-app browser can lose localStorage: this keeps it from reopening on every page this visit.
const seenThisSession = new Map<string, number>();
const seenKey = (userId: string, loanId: string) => `fast-repay-notice:${userId}:${loanId}`;

const readLastSeen = (key: string): number | null => {
   const session = seenThisSession.get(key) ?? null;
   try {
      const stored = Number(window.localStorage.getItem(key));
      return Number.isFinite(stored) && stored > 0 ? Math.max(stored, session ?? 0) : session;
   } catch {
      return session;
   }
};

const writeSeen = (key: string, at: number) => {
   seenThisSession.set(key, at);
   try {
      window.localStorage.setItem(key, String(at));
   } catch {
      // Storage blocked: the session map still keeps it closed for this visit.
   }
};

const track = (event: string, properties: Record<string, unknown>) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics unavailable: the popup still works.
   }
};

/** Spec 6f: paced below the stored limit → no "limit goes up" slide; nothing left to say → no carousel. */
export const withoutPacedLevelUp = (paced: boolean, notice: FastRepayNotice | null): FastRepayNotice | null => {
   if (!paced || !notice?.levelUp) return notice;
   return notice.rewardLine ? { ...notice, levelUp: null } : null;
};

/** The longest the wallet card waits to hear whether the carousel opens (a read may fail). */
const SETTLED_AT_LATEST_MS = 8000;

/**
 * Whether this borrower should see the carousel now, and what it says. `loans` = their active loans.
 * The caller renders <FastRepayCarousel> while `isOpen`, and holds its own popups back meanwhile.
 */
export function useFastRepayNotice({
   loans,
   isPreview = false,
   growth = null
}: {
   loans: Loan[];
   isPreview?: boolean;
   /** +$1 rule (useLimitGrowth): on = the limit slide shows pay-now vs wait from the server's numbers. Null = as before. */
   growth?: LimitGrowth | null;
}) {
   const user = useSelector((state: RootState) => state.auth.user);
   const { locale } = useLocalization();
   const { rewards } = useFriendReferrals(!isPreview && Boolean(user?.id));
   const streak = isPreview ? PREVIEW_STREAK : (rewards?.streak ?? null);
   const isVerified = isPreview || isUserVerified(user);

   // The lesson depends on their rule, and the rule on their ceiling: nothing opens until it has loaded.
   const { ceiling: ceilingRow, known: ceilingKnown } = useLimitCeilingState(!isPreview);
   const ceiling = ceilingRow?.ceiling ?? null;
   // Spec 6f: while my_pace's usable limit is below the stored one, a "limit goes up" slide would promise a
   // number they can't use; the slide is dropped (the food reward line stays). Not known yet = no carousel.
   const { pace, known: paceKnown } = usePace(!isPreview && isVerified);
   const paceCapped = !isPreview && isPaceCapping(getEffectiveCreditLimit(user?.cs, isVerified), pace?.limit);
   // Pandesal hook (contract "#2"): streak rewards read as Pandesal when the server says so.
   const rewardUnit = useStreakRewardUnit(!isPreview);
   // The ladder gate (src/lib/ladderGate.ts): closed (or not known yet) = staging's lesson, word for word
   // (fastRepayNoticeStaging: staging's rule, next limit and low-income exemption).
   const gateClosed = !useLadderLive(!isPreview) && !isPreview;
   const notice = useMemo(
      () =>
         !ceilingKnown || !paceKnown
            ? null
            : gateClosed
              ? withoutPacedLevelUp(
                   paceCapped,
                   getFastRepayNoticeStaging({
                      loans,
                      currentLimit: user?.cs,
                      isVerified,
                      joinedAt: user?.createdAt,
                      streak,
                      locale,
                      ceiling,
                      rewardUnit
                   })
                )
              : withoutPacedLevelUp(
                   paceCapped,
                   getFastRepayNotice({
                      loans,
                      currentLimit: isPreview ? 15 : user?.cs,
                      isVerified,
                      joinedAt: isPreview ? null : user?.createdAt,
                      streak,
                      locale,
                      ceiling,
                      ladder: ceilingRow,
                      rewardUnit,
                      growth
                   })
                ),
      [
         loans,
         isPreview,
         user?.cs,
         user?.createdAt,
         isVerified,
         streak,
         locale,
         ceiling,
         ceilingRow,
         ceilingKnown,
         paceKnown,
         paceCapped,
         rewardUnit,
         gateClosed,
         growth
      ]
   );

   // False while we can't say yet whether this opens (their rule is still on its way). Not for ever: a read may fail.
   const answered = ceilingKnown && paceKnown;
   const [waitedLong, setWaitedLong] = useState(false);
   useEffect(() => {
      if (answered) return undefined;
      const timer = window.setTimeout(() => setWaitedLong(true), SETTLED_AT_LATEST_MS);
      return () => window.clearTimeout(timer);
   }, [answered]);
   const isSettled = answered || waitedLong;

   const [closedLoanId, setClosedLoanId] = useState<string | null>(null);
   const key = notice && user?.id ? seenKey(user.id, notice.loanId) : null;
   const isDue = Boolean(notice) && (isPreview || (key !== null && isFastRepayNoticeDue(readLastSeen(key))));
   const isOpen = isDue && closedLoanId !== notice?.loanId;

   const close = () => {
      if (!notice) return;
      setClosedLoanId(notice.loanId);
      if (!isPreview && key) writeSeen(key, Date.now());
   };

   return { notice, isOpen, isSettled, close, locale };
}

export function FastRepayCarousel({
   notice,
   locale,
   where,
   onClose
}: {
   notice: FastRepayNotice;
   locale: string;
   where: 'dashboard' | 'repay';
   onClose: () => void;
}) {
   const copy = COPY[locale as keyof typeof COPY] ?? COPY.en;
   const hideAmount = useRaiseAmountHidden();
   // Its own copy: the food card's picture (baker in Pandesal mode). Without it the carousel crashed the dashboard.
   const rewardUnit = useStreakRewardUnit();
   const slides = useMemo<Slide[]>(
      () => [...(notice.levelUp ? (['limit'] as const) : []), ...(notice.rewardLine ? (['food'] as const) : [])],
      [notice.levelUp, notice.rewardLine]
   );
   // Card 1's optional "Why?": the card flips to the reason, "Back" flips it again. Not a required step.
   const [showWhy, setShowWhy] = useState(false);
   const swipe = useSwipeIndex(slides.length, (next) => {
      track('fast_repay_notice_slide', { where, slide: next + 1 });
      setShowWhy(false);
   });
   const { index, dragX } = swipe;
   const slide = slides[Math.min(index, slides.length - 1)];
   const isLast = index >= slides.length - 1;

   // Second-half rule (loans funded since SECOND_HALF_RULE_FROM, and every loan paid from EARLY_RULE_ALL_FROM):
   // it starts at 00:00 on the halfway day, so the date alone; the 48-hour rule and the 7-day floor (a moment
   // 7 days after funding) need the time.
   const secondHalf = onSecondHalfRule(notice.fundedAt);
   const atDay7 =
      Boolean(notice.fundedAt) && notice.countsFrom.getTime() === Date.parse(notice.fundedAt as string) + EARLY_MIN_DAYS * 86_400_000;
   const when = notice.countsFrom.toLocaleString(sentenceDateLocale(locale), {
      month: 'short',
      day: 'numeric',
      ...(secondHalf && !atDay7 ? {} : { hour: 'numeric', minute: '2-digit' }),
      timeZone: notice.zone
   });
   // +$1 rule: pay now adds a little, waiting adds more (the server's numbers; the date alone).
   const choice = notice.choice ?? null;
   const choiceDay = notice.countsFrom.toLocaleDateString(sentenceDateLocale(locale), {
      month: 'short',
      day: 'numeric',
      timeZone: notice.zone
   });
   const limitTitle = choice ? copy.limitTitleGrow : secondHalf ? copy.limitTitleHalf : copy.limitTitle;
   const whyTitle = choice ? copy.whyTitleGrow : secondHalf ? copy.whyTitleHalf : copy.whyTitle;
   const whyLines = choice ? copy.whyLinesGrow(choiceDay) : secondHalf ? copy.whyLinesHalf : copy.whyLines;

   useEffect(() => {
      track('fast_repay_notice_shown', {
         where,
         slides: slides.join(','),
         level_up: Boolean(notice.levelUp),
         reward: Boolean(notice.rewardLine)
      });
      // Once per opening.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   const finish = () => {
      track('fast_repay_notice_closed', { where, reached: index + 1, of: slides.length });
      onClose();
   };
   const goTo = (next: number) => {
      swipe.goTo(next);
      setShowWhy(false);
   };
   const openWhy = () => {
      track('fast_repay_notice_why', { where });
      setShowWhy(true);
   };

   useEffect(() => {
      if (!isLast) return;
      const onKeyDown = (event: KeyboardEvent) => {
         if (event.key === 'Escape') finish();
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
   });

   if (!slide) return null;

   return (
      <div
         className="fixed inset-0 z-[80] flex overflow-y-auto overscroll-contain bg-[#140e22]/85 px-5 py-6 backdrop-blur-[3px]"
         role="dialog"
         aria-modal="true"
         aria-labelledby="fast-repay-title"
         data-testid="fast-repay-notice"
      >
         <div className="m-auto flex w-full max-w-[400px] flex-col items-center">
            <div
               className="w-full touch-pan-y select-none overflow-hidden rounded-[26px] bg-gradient-to-b from-[#f3ecff] via-white via-40% to-white dark:from-dv2-tab dark:via-dv2-card dark:to-dv2-card"
               style={{
                  transform: `translateX(${dragX * 0.4}px)`,
                  transition: swipe.dragging ? 'none' : 'transform 200ms ease'
               }}
               {...swipe.handlers}
            >
               {/* The title sits inside the card: floating above it, it ran into the page header behind. */}
               <div className="flex justify-center pt-5">
                  <span
                     id="fast-repay-title"
                     className="inline-flex items-center gap-1.5 rounded-full bg-[#efeaff] px-3 py-1 text-[13px] font-bold uppercase tracking-[0.06em] text-[#6b55f7] dark:bg-[#2a1f45] dark:text-[#c9bcff]"
                  >
                     <Hourglass aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
                     {copy.title}
                  </span>
               </div>
               <div key={`${slide}-${showWhy ? 'why' : 'main'}`} className="connect-stat-in flex flex-col items-center">
                  <img
                     src={slide === 'food' && rewardUnit.kind === 'pandesal' ? '/pandesal/baker.webp' : SLIDE_ART[slide]}
                     alt=""
                     className="mt-1 h-[180px] w-[180px] object-contain"
                     draggable={false}
                  />
                  <div className="flex w-full flex-col items-center gap-3 px-5 pb-2 pt-1 text-center">
                     <p className="text-[22px] font-extrabold leading-7 text-[#2b2140] dark:text-[#f5f0ff]">
                        {slide === 'limit' ? (showWhy ? whyTitle : limitTitle) : copy.foodTitle}
                     </p>
                     {slide === 'limit' && notice.levelUp && showWhy ? (
                        <>
                           <ol className="flex w-full flex-col gap-2 rounded-[16px] bg-[#f6f3fd] px-4 py-3 text-left dark:bg-[#211a2d]">
                              {whyLines.map((line, n) => (
                                 <li
                                    key={line}
                                    className="flex items-start gap-2.5 text-[15px] font-semibold leading-5 text-[#3b2f4a] dark:text-[#e6def2]"
                                 >
                                    <span
                                       aria-hidden="true"
                                       className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-[#6b55f7] text-[12px] font-bold text-white"
                                    >
                                       {n + 1}
                                    </span>
                                    {line}
                                 </li>
                              ))}
                           </ol>
                           <button
                              type="button"
                              onClick={() => setShowWhy(false)}
                              className="text-[15px] font-bold text-[#6b55f7] dark:text-[#b4a6ff]"
                           >
                              ‹ {copy.back}
                           </button>
                        </>
                     ) : slide === 'limit' && notice.levelUp && choice ? (
                        <>
                           <p className={`-mt-1 text-[32px] font-black leading-9 ${GOLD_TEXT}`}>
                              {hideAmount ? copy.hHeadline : `+$${choice.early} → +$${choice.full}`}
                           </p>
                           <ul className="flex w-full flex-col gap-2">
                              <TimeRow
                                 good={false}
                                 neutral
                                 result={`${hideAmount ? copy.hGrows : copy.limitUp(choice.limit + choice.early)}${choice.spin ? ' + 🎡' : ''}`}
                                 when={copy.payToday}
                              />
                              <TimeRow
                                 good
                                 result={hideAmount ? copy.hGrowsMore : copy.limitUp(choice.limit + choice.full)}
                                 when={copy.payFrom(choiceDay)}
                              />
                           </ul>
                           <button type="button" onClick={openWhy} className="text-[15px] font-bold text-[#6b55f7] dark:text-[#b4a6ff]">
                              {copy.why} ›
                           </button>
                        </>
                     ) : slide === 'limit' && notice.levelUp ? (
                        <>
                           <p className={`-mt-1 text-[32px] font-black leading-9 ${GOLD_TEXT}`}>
                              {hideAmount ? copy.hHeadlineOld : `$${notice.levelUp.from} → $${notice.levelUp.to}`}
                           </p>
                           <ul className="flex w-full flex-col gap-2">
                              <TimeRow good={false} result={copy.limitStays(notice.levelUp.from)} when={copy.before(when)} />
                              <TimeRow good result={hideAmount ? copy.hGrows : copy.limitUp(notice.levelUp.to)} when={copy.from(when)} />
                           </ul>
                           {/* A small text link, not a second button: the reason is there for whoever wants it. */}
                           <button type="button" onClick={openWhy} className="text-[15px] font-bold text-[#6b55f7] dark:text-[#b4a6ff]">
                              {copy.why} ›
                           </button>
                        </>
                     ) : notice.reward ? (
                        <ul className="flex w-full flex-col gap-2">
                           <TimeRow good={false} result={copy.noReward} when={copy.before(dayInSentence(notice.reward.from, locale))} />
                           <TimeRow
                              good
                              result={notice.reward.label}
                              when={`${dayInSentence(notice.reward.from, locale)} – ${dayInSentence(notice.reward.to, locale)}`}
                           />
                        </ul>
                     ) : (
                        <p className="text-[18px] font-bold leading-6 text-[#2f8a4a] dark:text-[#7fd693]">{notice.rewardLine}</p>
                     )}
                  </div>
               </div>

               <div className="flex flex-col items-center gap-4 px-5 pb-6 pt-2">
                  {slides.length > 1 ? (
                     <div className="flex gap-2" aria-hidden="true">
                        {slides.map((name, dot) => (
                           <span
                              key={name}
                              className={`h-2 rounded-full transition-all ${dot === index ? 'w-6 bg-[#6b55f7]' : 'w-2 bg-[#d6d0e3] dark:bg-[#40354f]'}`}
                           />
                        ))}
                     </div>
                  ) : null}
                  <button
                     type="button"
                     onClick={isLast ? finish : () => goTo(index + 1)}
                     className="flex h-[52px] w-full max-w-[346px] items-center justify-center rounded-[35px] px-5 text-[20px] font-semibold tracking-[-0.4px] text-white transition active:scale-[0.99]"
                     style={{ backgroundImage: PRIMARY_GRADIENT }}
                  >
                     {isLast ? copy.gotIt : copy.next}
                  </button>
               </div>
            </div>
            {/* Look through every card first: ✕ comes with the last one. */}
            {isLast ? (
               <button type="button" onClick={finish} className="mt-10 h-[50px] w-[50px]" aria-label={copy.close}>
                  <DesignImage src={DASHBOARD_V2_ASSETS.closeLarge} className="h-[50px] w-[50px]" />
               </button>
            ) : (
               <span className="mt-10 h-[50px]" aria-hidden="true" />
            )}
         </div>
      </div>
   );
}

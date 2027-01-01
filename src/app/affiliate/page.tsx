import { useEffect, useState } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BellRing, Check, ChevronDown, ChevronLeft, Copy, Download, Facebook, Lock, MessageCircle, Share2, UserPlus } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { useSelector } from 'react-redux';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { AffiliatePayoutPanel } from '@/app/admin/AffiliatePayCard';
import { DATE_LOCALE, money, PURPLE_GRADIENT, shortDate } from '@/app/affiliate/format';
import { NeverTakeAPayment, PartnerLines, PartnerTotals, RewardName } from '@/app/affiliate/PartnerMoney';
import PartnerRulesCard from '@/app/affiliate/PartnerRulesCard';
import { useLocalization } from '@/i18n';
import type { LocaleCode } from '@/i18n/translations';
import {
   AFFILIATE_DUE_SOON_SAMPLE,
   AFFILIATE_OVERDUE_SAMPLE,
   AFFILIATE_PERSONAL_SAMPLE,
   AFFILIATE_SAMPLE,
   type AffiliateCheck,
   type AffiliateCheckTone,
   type AffiliateClaim,
   type AffiliateClosedSummary,
   type AffiliateCode,
   type AffiliateDashboardData,
   type AffiliateDueSoonFriend,
   affiliateMilestones,
   type AffiliateOverdueFriend,
   type AffiliateReferral,
   type AffiliateStage,
   affiliateTotals,
   claimErrorText,
   dueSoonText,
   fetchAdminAffiliateDashboard,
   fetchAffiliateDashboard,
   fetchAffiliateDueSoon,
   fetchAffiliateOverdue,
   fetchAffiliatePayments,
   friendChecks,
   newPayments,
   nextAffiliatePayday,
   overdueBadgeText,
   PARTNER_SUMMARY_PANDESAL_SAMPLE,
   type PartnerSummary,
   referralStage,
   referralStep,
   repaidFriends,
   splitCodes,
   submitReferralClaim,
   whatsappDisplay
} from '@/lib/affiliateDashboard';
import {
   type AffiliateInvoiceState,
   fetchMyAffiliateInvoice,
   invoiceCardMode,
   invoiceErrorText,
   invoiceMonthName,
   submitAffiliateInvoice
} from '@/lib/affiliateInvoice';
import { EMPTY_INTEREST_REFUNDS, getMyInterestRefunds, type MyInterestRefunds } from '@/lib/friendReferrals';
import { PARTNER_RULES_TEXT, signPartnerRules } from '@/lib/partnerRules';
import { txExplorerUrl } from '@/lib/txExplorer';
import type { RootState } from '@/store/store';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { ShareSheet, VoucherClaimPopup } from '@/views/dashboard-v2/DashboardV2Rewards';
import InvitePandesalClaim from '@/views/referral/InvitePandesalClaim';
import { type InviteLang, inviteLang, inviteText, pandesalInviteOf, rowPandesalAmount } from '@/views/referral/inviteRewardCopy';
import HowToInvite from '@/views/referral/sharkFighter/HowToInvite';
import { inviteMessage, inviteShareLine } from '@/views/referral/sharkFighter/inviteMessage';
import { SharkFighterCard } from '@/views/referral/sharkFighter/SharkFighterStamps';

/*
 * /affiliate (Moo affiliate) — styled after the Figma "Milestone_9.23version" invite screen (high-five hippos,
 * purple code card with ticket cut-outs), its Loan Summary row and its milestone rows. The words are the
 * affiliate program's ($ per friend who repays), not the voucher program's "Free meal".
 *
 * TWO VIEWS. Your own page shows money and counts only (PartnerMoney.tsx): a partner used the old friends list to
 * message borrowers and take their repayments. Names, loans, late and due-soon friends are for the team, at
 * /affiliate?user=… (admins) and in the preview with ?team=1.
 *
 * Colour rule: buttons are purple (white on the purple card), as in Figma. Gold is only for money owed to
 * you — the "Owed to you" figure and owed rows — never for sharing.
 */

const PURPLE = '#6b55f7';
const CARD_GRADIENT = 'linear-gradient(160deg, #8f7dff 0%, #6b55f7 55%, #5a44e6 100%)';
const HERO_GRADIENT = 'linear-gradient(180deg, #7f86f6 0%, #8c94f7 100%)';
const SEEN_KEY = 'moodeng_affiliate_paid_seen';

/*
 * Lines built around a date, a month name, a code or a person's name. The page translator swaps whole pieces of text
 * and knows numbers only, so these are written here in every language. The English must stay word for word
 * (src/test/inviteShareOff.test.ts compares the page with a saved copy).
 */
type AffiliateSay = Record<
   | 'copyCode'
   | 'copyLink'
   | 'joined'
   | 'paidOn'
   | 'loanOut'
   | 'tooEarly'
   | 'wasDue'
   | 'ended'
   | 'invoiceTitle'
   | 'invoicePaid'
   | 'invoiceSent'
   | 'invoiceSentAmount'
   | 'shareTitle'
   | 'shareUser'
   | 'sharePartner',
   string
>;

const SAY: Record<LocaleCode, AffiliateSay> = {
   en: {
      copyCode: 'Copy code {code}',
      copyLink: 'Copy this link',
      joined: 'Joined {date}',
      paidOn: 'We paid you on {date}',
      loanOut: 'Their loan is out — we pay you on {date}',
      tooEarly:
         'Paid more than 2 weeks before it was due — doesn’t count. If they pay their next loan in its last 2 weeks, you get {amount}.',
      wasDue: 'Was due {date}',
      ended: 'It ended on {date}. There are no new earnings after that.',
      invoiceTitle: '🧾 Your {month} invoice',
      invoicePaid: '✅ {month} invoice paid — {amount}.',
      invoiceSent: '🧾 {month} invoice sent. We’ll pay you soon.',
      invoiceSentAmount: '🧾 {month} invoice sent — {amount}. We’ll pay you soon.',
      shareTitle: 'Small loans on Moodeng Credit',
      shareUser: 'I use Moodeng Credit for small loans. Join with my link (code {code}):',
      sharePartner: 'Need a small loan? Try Moodeng Credit. Join with my link (code {code}):'
   },
   fil: {
      copyCode: 'Kopyahin ang code {code}',
      copyLink: 'Kopyahin ang link na ito',
      joined: 'Sumali noong {date}',
      paidOn: 'Binayaran ka namin noong {date}',
      loanOut: 'Na-send na ang loan nila — babayaran ka namin sa {date}',
      tooEarly:
         'Nagbayad nang higit 2 linggo bago ang due date — hindi bilang. Kung bayaran nila ang susunod na loan sa huling 2 linggo nito, may {amount} ka.',
      wasDue: 'Due noong {date}',
      ended: 'Natapos ito noong {date}. Wala nang bagong kita pagkatapos noon.',
      invoiceTitle: '🧾 Invoice mo para sa {month}',
      invoicePaid: '✅ Bayad na ang invoice para sa {month} — {amount}.',
      invoiceSent: '🧾 Na-send na ang invoice para sa {month}. Malapit ka na naming bayaran.',
      invoiceSentAmount: '🧾 Na-send na ang invoice para sa {month} — {amount}. Malapit ka na naming bayaran.',
      shareTitle: 'Maliliit na loan sa Moodeng Credit',
      shareUser: 'Gumagamit ako ng Moodeng Credit para sa maliliit na loan. Sumali gamit ang link ko (code {code}):',
      sharePartner: 'Kailangan mo ba ng maliit na loan? Subukan ang Moodeng Credit. Sumali gamit ang link ko (code {code}):'
   },
   id: {
      copyCode: 'Salin kode {code}',
      copyLink: 'Salin link ini',
      joined: 'Bergabung {date}',
      paidOn: 'Sudah kami bayar pada {date}',
      loanOut: 'Pinjaman mereka sudah cair — kami akan membayarmu pada {date}',
      tooEarly:
         'Dibayar lebih dari 2 minggu sebelum jatuh tempo — tidak dihitung. Kalau mereka membayar pinjaman berikutnya dalam 2 minggu terakhirnya, kamu dapat {amount}.',
      wasDue: 'Jatuh tempo {date}',
      ended: 'Program ini berakhir pada {date}. Tidak ada penghasilan baru setelah itu.',
      invoiceTitle: '🧾 Invoice {month} kamu',
      invoicePaid: '✅ Invoice {month} sudah dibayar — {amount}.',
      invoiceSent: '🧾 Invoice {month} sudah terkirim. Kami akan segera membayarmu.',
      invoiceSentAmount: '🧾 Invoice {month} sudah terkirim — {amount}. Kami akan segera membayarmu.',
      shareTitle: 'Pinjaman kecil di Moodeng Credit',
      shareUser: 'Aku pakai Moodeng Credit untuk pinjaman kecil. Gabung lewat link-ku (kode {code}):',
      sharePartner: 'Butuh pinjaman kecil? Coba Moodeng Credit. Gabung lewat link-ku (kode {code}):'
   },
   th: {
      copyCode: 'คัดลอกโค้ด {code}',
      copyLink: 'คัดลอกลิงก์นี้',
      joined: 'เข้าร่วมเมื่อ {date}',
      paidOn: 'เราจ่ายเงินให้คุณเมื่อ {date}',
      loanOut: 'เพื่อนได้รับเงินกู้แล้ว — เราจะจ่ายให้คุณวันที่ {date}',
      tooEarly: 'จ่ายก่อนครบกำหนดเกิน 2 สัปดาห์ — ไม่นับ ถ้าเพื่อนจ่ายเงินกู้ก้อนถัดไปในช่วง 2 สัปดาห์สุดท้าย คุณจะได้ {amount}',
      wasDue: 'ครบกำหนดเมื่อ {date}',
      ended: 'โปรแกรมสิ้นสุดเมื่อ {date} หลังจากนั้นจะไม่มีรายได้ใหม่',
      invoiceTitle: '🧾 ใบแจ้งหนี้เดือน{month}ของคุณ',
      invoicePaid: '✅ จ่ายใบแจ้งหนี้เดือน{month}แล้ว — {amount}',
      invoiceSent: '🧾 ส่งใบแจ้งหนี้เดือน{month}แล้ว เราจะจ่ายให้คุณเร็ว ๆ นี้',
      invoiceSentAmount: '🧾 ส่งใบแจ้งหนี้เดือน{month}แล้ว — {amount} เราจะจ่ายให้คุณเร็ว ๆ นี้',
      shareTitle: 'เงินกู้ก้อนเล็กที่ Moodeng Credit',
      shareUser: 'ฉันใช้ Moodeng Credit สำหรับเงินกู้ก้อนเล็ก สมัครผ่านลิงก์ของฉันได้เลย (โค้ด {code}):',
      sharePartner: 'ต้องการเงินกู้ก้อนเล็กไหม? ลอง Moodeng Credit สมัครผ่านลิงก์ของฉันได้เลย (โค้ด {code}):'
   },
   vi: {
      copyCode: 'Sao chép mã {code}',
      copyLink: 'Sao chép liên kết này',
      joined: 'Tham gia {date}',
      paidOn: 'Chúng tôi đã trả bạn vào {date}',
      loanOut: 'Khoản vay của họ đã được giải ngân — chúng tôi sẽ trả bạn vào {date}',
      tooEarly:
         'Trả trước ngày đến hạn hơn 2 tuần — không được tính. Nếu họ trả khoản vay tiếp theo trong 2 tuần cuối của khoản vay đó, bạn nhận {amount}.',
      wasDue: 'Đã đến hạn {date}',
      ended: 'Chương trình kết thúc vào {date}. Sau đó không có thu nhập mới.',
      invoiceTitle: '🧾 Hóa đơn {month} của bạn',
      invoicePaid: '✅ Hóa đơn {month} đã được thanh toán — {amount}.',
      invoiceSent: '🧾 Đã gửi hóa đơn {month}. Chúng tôi sẽ sớm trả bạn.',
      invoiceSentAmount: '🧾 Đã gửi hóa đơn {month} — {amount}. Chúng tôi sẽ sớm trả bạn.',
      shareTitle: 'Khoản vay nhỏ trên Moodeng Credit',
      shareUser: 'Mình dùng Moodeng Credit cho các khoản vay nhỏ. Tham gia qua liên kết của mình (mã {code}):',
      sharePartner: 'Cần một khoản vay nhỏ? Thử Moodeng Credit nhé. Tham gia qua liên kết của mình (mã {code}):'
   }
};

const say = (locale: LocaleCode, key: keyof AffiliateSay, vars: Record<string, string> = {}): string =>
   (SAY[locale] ?? SAY.en)[key].replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

const readSeen = () => {
   try {
      return window.localStorage.getItem(SEEN_KEY);
   } catch {
      return null;
   }
};
const writeSeen = (iso: string) => {
   try {
      window.localStorage.setItem(SEEN_KEY, iso);
   } catch {
      /* private mode — the pop-up may show again, which is harmless */
   }
};

/** Back arrow target: affiliates (signed up from a /partner link) have no dashboard, so their Account. */
function useBackPath() {
   return useSelector((state: RootState) => (state.auth.user?.userRole === 'affiliate' ? '/account' : '/dashboard'));
}

function useCopy() {
   const [copied, setCopied] = useState<string | null>(null);
   const copy = (value: string) => {
      void navigator.clipboard?.writeText(value).then(() => {
         setCopied(value);
         window.setTimeout(() => setCopied(null), 1500);
      });
   };
   return { copied, copy };
}

/* ---------- 1 · Hero ---------- */

function Hero({ payout, onFunding = false, big, sub }: { payout: number; onFunding?: boolean; big?: string; sub?: string }) {
   const backPath = useBackPath();
   return (
      <section
         className="relative -mx-5 overflow-hidden"
         // Fade the purple out at the bottom so it melts into the page behind the code card (no hard edge).
         style={{
            backgroundImage: HERO_GRADIENT,
            maskImage: 'linear-gradient(180deg, #000 72%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(180deg, #000 72%, transparent 100%)'
         }}
         aria-label="Earn by inviting friends"
      >
         <Link to={backPath} className="absolute left-4 top-5 z-10 text-white" aria-label="Back to dashboard">
            <ChevronLeft className="h-7 w-7" strokeWidth={2.4} />
         </Link>
         <div className="px-6 pt-12 text-center">
            <p
               className="text-[44px] font-black italic leading-none tracking-[-1px] text-white"
               style={{ textShadow: '0 3px 0 rgba(91,68,230,0.35)' }}
            >
               {big ?? `EARN ${money(payout)}`}
            </p>
            <p className="mt-1 text-[20px] font-extrabold italic leading-6 text-white">
               {sub ?? (onFunding ? 'for every friend we fund' : 'for every friend who repays')}
            </p>
         </div>
         <img
            src={DASHBOARD_V2_ASSETS.affiliateHero}
            alt="Two Moodeng hippos high-fiving"
            className="-mt-2 block w-full"
            style={{
               maskImage: 'linear-gradient(180deg, transparent 0%, #000 16%)',
               WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 16%)'
            }}
         />
      </section>
   );
}

/* ---------- Guide: how it works (open for new affiliates) ---------- */

const GUIDE_STEPS: Array<[string, string]> = [
   ['📣', 'Share your code. Tap Share, or show your QR poster.'],
   ['📝', 'Your friend signs up with your code and gets approved.'],
   ['💸', 'They borrow and pay back on time. Paying back too early doesn’t count.'],
   ['🎉', 'You earn your reward. We pay on the 15th and the 30th of every month.']
];

// Codes that pay when the friend is funded (Mahjid's deal, 2026-11-27).
const FUNDED_GUIDE_STEPS: Array<[string, string]> = [
   ['📣', 'Share your code. Tap Share, or show your QR poster.'],
   ['📝', 'Your friend signs up with your code and gets approved.'],
   ['💸', 'We check them and send their first loan.'],
   ['🎉', 'You earn your reward. We pay on the 15th and the 30th of every month.']
];

function HowItWorks({ payout, open, onFunding = false }: { payout: number; open: boolean; onFunding?: boolean }) {
   const steps = onFunding ? FUNDED_GUIDE_STEPS : GUIDE_STEPS;
   return (
      <details
         open={open}
         className="group mt-4 rounded-[20px] border border-[#ece6f7] bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-white/5"
      >
         <summary className="flex cursor-pointer list-none items-center justify-between text-[17px] font-bold text-[#2d2438] dark:text-white">
            How it works
            <ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180" />
         </summary>
         <ol className="mt-3 flex flex-col gap-2">
            {steps.map(([icon, text], i) => (
               <li key={text} className="flex gap-3 text-[15px] font-medium leading-6 text-[#594d65] dark:text-[#d9cfe6]">
                  <span className="shrink-0" aria-hidden>
                     {icon}
                  </span>
                  <span>
                     <b className="text-[#2d2438] dark:text-white">{i + 1}.</b>{' '}
                     {i === 3 ? text.replace('your reward', money(payout)) : text}
                  </span>
               </li>
            ))}
         </ol>
         <p className="mt-3 rounded-[14px] bg-[#f3f0ff] px-3 py-2 text-[14px] font-medium leading-5 text-[#594d65] dark:bg-white/5 dark:text-[#d9cfe6]">
            👇 Below is what you earned. It updates on the 15th and the 30th. Think a friend is missing? Tell us at the bottom.
         </p>
      </details>
   );
}

/* ---------- 2–3 · Code ticket + other codes ---------- */

function TicketNotch({ side }: { side: 'left' | 'right' }) {
   return (
      <span
         aria-hidden
         className={clsx('absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full', side === 'left' ? '-left-2' : '-right-2')}
         style={{ backgroundColor: PURPLE }}
      />
   );
}

function CodeCard({
   main,
   others,
   unlocked,
   onShare,
   pdl = null
}: {
   main: AffiliateCode;
   others: AffiliateCode[];
   unlocked: boolean;
   onShare: () => void;
   /** invite_reward = pandesal (personal code): the stub in Pandesal; null = unchanged. */
   pdl?: { big: string; unit: string } | null;
}) {
   const { copied, copy } = useCopy();
   const { locale } = useLocalization();
   const [showOthers, setShowOthers] = useState(false);
   return (
      <section
         className="relative z-10 -mt-10 rounded-[22px] p-4 pb-5 shadow-[0_12px_30px_rgba(107,85,247,0.28)]"
         style={{ backgroundImage: CARD_GRADIENT }}
      >
         <h2 className="px-1 text-[22px] font-black italic leading-7 text-white" style={{ textShadow: '0 2px 0 rgba(60,40,140,0.45)' }}>
            My Referral Code
         </h2>

         <div className="mt-3 flex gap-2.5">
            {/* Main ticket: the code. Tap to copy. */}
            <button
               type="button"
               onClick={() => copy(main.code)}
               className="relative flex-1 overflow-visible rounded-[14px] bg-gradient-to-b from-white to-[#ece8ff] px-3 pb-3 pt-2.5 text-left"
               aria-label={say(locale, 'copyCode', { code: main.code })}
            >
               <span className="inline-block -rotate-3 rounded-[6px] bg-[#e6dcff] px-2 py-0.5 text-[12px] font-extrabold italic text-[#6b55f7]">
                  Your code
               </span>
               {/* Personal codes are 11 characters; shrink them so the ticket keeps its shape. */}
               <span
                  className={clsx(
                     'mt-1 block break-all font-mono font-black tracking-wide text-[#3d2f8f]',
                     main.code.length > 8 ? 'text-[19px] leading-7' : 'text-[26px] leading-8'
                  )}
               >
                  {main.code}
               </span>
               <span className="mt-2 block border-t border-dashed border-[#b9aeff]" />
               <TicketNotch side="left" />
               <TicketNotch side="right" />
               <span className="mt-2 flex items-center gap-1 text-[13px] font-semibold text-[#6b55f7]">
                  {copied === main.code ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === main.code ? 'Copied!' : 'Tap to copy'}
               </span>
            </button>

            {/* Stub: what each friend is worth (and the friend's boost, only when there is one). */}
            <div className="flex w-[118px] shrink-0 flex-col gap-2">
               <div className="relative flex flex-1 flex-col items-center justify-center rounded-[14px] bg-gradient-to-b from-white to-[#ece8ff] px-2 py-2 text-center">
                  {!unlocked ? <Lock className="absolute right-2 top-2 h-3.5 w-3.5 text-[#8b7afa]" aria-label="Locked" /> : null}
                  <span className={clsx('text-[30px] font-black italic leading-8', unlocked ? 'text-[#6b55f7]' : 'text-[#b9aeff]')}>
                     {pdl ? pdl.big : money(main.payout_amount)}
                  </span>
                  <span className="text-[11px] font-semibold uppercase leading-3 tracking-wide text-[#8b7afa]">
                     {unlocked ? (pdl ? pdl.unit : 'for you, per friend who repays') : 'unlocks when you repay a loan'}
                  </span>
               </div>
               {main.boost_amount > 0 ? (
                  <div className="rounded-[14px] bg-gradient-to-b from-[#fff7c9] to-[#ffe27a] px-2 py-1.5 text-center">
                     <span className="block text-[11px] font-extrabold italic text-[#7a4d00]">For your friend</span>
                     <span className="block text-[13px] font-bold leading-4 text-[#6b55f7]">{`+${money(main.boost_amount)} loan limit`}</span>
                  </div>
               ) : null}
            </div>
         </div>

         <button
            type="button"
            onClick={onShare}
            className="mt-4 flex h-[50px] w-full items-center justify-center gap-2 rounded-full bg-white text-[17px] font-extrabold text-[#6b55f7] shadow-[0_4px_0_rgba(60,40,140,0.35)] active:scale-[0.98]"
         >
            <Share2 className="h-5 w-5" strokeWidth={2.4} />
            Share my code
         </button>

         <p className="mt-3 px-1 text-center text-[13px] leading-[18px] text-white/85">
            {main.personal ? (
               <>
                  Friends sign up with your link, or type <b className="text-white">{main.code}</b>.
               </>
            ) : (
               <>
                  Friends sign up with your link or QR, or type <b className="text-white">{main.code}</b> when they ask for their first
                  loan.
               </>
            )}
         </p>
         {!unlocked ? (
            <p className="mt-2 rounded-[10px] bg-white/15 px-3 py-2 text-center text-[13px] font-semibold leading-[18px] text-white">
               Repay your first loan to unlock. Friends who join now still count.
            </p>
         ) : null}

         {others.length ? (
            <div className="mt-3 rounded-[12px] bg-white/10 px-3 py-2">
               <button
                  type="button"
                  onClick={() => setShowOthers((v) => !v)}
                  className="flex w-full items-center justify-between text-[13px] font-semibold text-white/90"
                  aria-expanded={showOthers}
               >
                  {`Other codes (${others.length})`}
                  <ChevronDown className={clsx('h-4 w-4 transition-transform', showOthers && 'rotate-180')} />
               </button>
               {showOthers ? (
                  <ul className="mt-2 flex flex-col gap-1.5">
                     {others.map((c) => (
                        <li key={c.code} className="flex items-center justify-between gap-2">
                           <span className="font-mono text-[15px] font-bold text-white">{c.code}</span>
                           <button
                              type="button"
                              onClick={() => copy(c.code)}
                              className="flex items-center gap-1 text-[13px] font-semibold text-[#fff6b8]"
                           >
                              {copied === c.code ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              {copied === c.code ? 'Copied' : 'Copy'}
                           </button>
                        </li>
                     ))}
                  </ul>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

/* ---------- 3b · Poster QR: the invite link as a QR to print on posters ---------- */

const POSTER_ORIGIN = 'https://moodeng.app';

function PosterQr({ code }: { code: string }) {
   const link = buildInviteLink(code, POSTER_ORIGIN);
   const { locale } = useLocalization();
   const [copied, setCopied] = useState(false);
   const canvasId = `poster-qr-${code}`;

   const copyLink = async () => {
      try {
         await navigator.clipboard.writeText(link);
         setCopied(true);
         window.setTimeout(() => setCopied(false), 1500);
      } catch {
         window.prompt(say(locale, 'copyLink'), link);
      }
   };

   // A print-ready PNG: white border, the QR, and the link written under it.
   const download = () => {
      const qr = document.getElementById(canvasId) as HTMLCanvasElement | null;
      if (!qr) return;
      const pad = 64;
      const textH = 96;
      const out = document.createElement('canvas');
      out.width = qr.width + pad * 2;
      out.height = qr.height + pad * 2 + textH;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(qr, pad, pad);
      ctx.fillStyle = '#3d2f8f';
      ctx.textAlign = 'center';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText(link.replace(/^https?:\/\//, ''), out.width / 2, qr.height + pad + 70, out.width - pad);
      const a = document.createElement('a');
      a.href = out.toDataURL('image/png');
      a.download = `moodeng-qr-${code}.png`;
      a.click();
   };

   return (
      <section className="mt-6" aria-label="QR code for posters">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">QR for your posters</h2>
         <div className="mt-3 rounded-[14px] bg-dv2-card p-4">
            <div className="flex items-center gap-4">
               <div className="shrink-0 rounded-[10px] bg-white p-2">
                  <QRCodeCanvas id={canvasId} value={link} size={720} level="M" style={{ width: 112, height: 112 }} />
               </div>
               <div className="min-w-0 flex-1">
                  <p className="break-all text-[14px] font-semibold leading-[18px] text-[#6b55f7] dark:text-[#b3a6ff]">
                     {link.replace(/^https?:\/\//, '')}
                  </p>
                  <p className="mt-1 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
                     Friends who scan it and sign up are linked to you.
                  </p>
               </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
               <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="flex min-h-10 items-center justify-center gap-1.5 text-balance rounded-full bg-[#efeaff] px-1 py-0.5 text-[15px] leading-[18px] font-bold text-[#6b55f7] dark:bg-[#2c2439] dark:text-[#b3a6ff]"
               >
                  {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
                  {copied ? 'Copied' : 'Copy link'}
               </button>
               <button
                  type="button"
                  onClick={download}
                  className="flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#6b55f7] text-[15px] font-bold text-white"
               >
                  <Download className="h-4 w-4" />
                  Download
               </button>
            </div>
         </div>
      </section>
   );
}

/* ---------- 4 · Money row (Figma "Loan Summary") ---------- */

function MoneyRow({ owed, pending, paid, paused }: { owed: number; pending: number; paid: number; paused: boolean }) {
   const cells = [
      { label: 'Owed to you', value: owed, strong: owed > 0 },
      { label: 'If they repay', value: pending, strong: false },
      { label: 'Paid so far', value: paid, strong: false }
   ];
   return (
      <section className="mt-6" aria-label="Your money">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">Your Money</h2>
         <div className="mt-3 flex rounded-[14px] bg-dv2-card px-2 py-4">
            {cells.map((c, i) => (
               <div key={c.label} className={clsx('flex-1 px-2', i > 0 && 'border-l border-[#ece9f1] dark:border-[#2c2439]')}>
                  <p
                     className={clsx(
                        'text-[26px] font-bold leading-8',
                        c.strong
                           ? 'text-[#e39b12]'
                           : c.value > 0
                             ? 'text-[#6b55f7] dark:text-[#b3a6ff]'
                             : 'text-[#8f819e] dark:text-[#8f819e]'
                     )}
                  >
                     {money(c.value)}
                  </p>
                  <p className="text-[13px] font-medium leading-4 text-[#7b6b8c] dark:text-[#cfc4dd]">{c.label}</p>
               </div>
            ))}
         </div>
         {paused ? (
            <p className="mt-2 rounded-[10px] bg-[#fff3c4] px-3 py-2 text-[14px] font-semibold leading-[18px] text-[#7a4d00] dark:bg-[#3b3216] dark:text-[#ffd27a]">
               Repay your loan first. Your money waits for you.
            </p>
         ) : pending > 0 ? (
            <p className="mt-2 px-1 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
               Not yours yet. You only get this if those friends repay their loan.
            </p>
         ) : null}
      </section>
   );
}

/* ---------- 10 · Milestones (badges only) ---------- */

/** `repaid` = friends who repaid (your own page: as of the last payday). */
function Milestones({ repaid }: { repaid: number }) {
   const items = affiliateMilestones(repaid);
   const nextIndex = items.findIndex((m) => !m.done);
   return (
      <section className="mt-6" aria-label="Affiliate milestones">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">Milestones</h2>
         <ul className="mt-3 overflow-hidden rounded-[14px] bg-dv2-card">
            {items.map((m, i) => {
               const isNext = i === nextIndex;
               return (
                  <li
                     key={m.goal}
                     className={clsx(
                        'flex items-center gap-3 px-3 py-3',
                        i > 0 && 'border-t border-[#ece9f1] dark:border-[#2c2439]',
                        isNext && 'bg-gradient-to-r from-[#fff3c4] to-transparent dark:from-[#3b3216]'
                     )}
                  >
                     <img
                        src={DASHBOARD_V2_ASSETS.pandesal}
                        alt=""
                        className={clsx('h-9 w-9 shrink-0', !m.done && !isNext && 'opacity-50 grayscale')}
                     />
                     <div className="min-w-0 flex-1">
                        <p
                           className={clsx(
                              'text-[16px] font-medium leading-5',
                              isNext ? 'text-[#a35f00] dark:text-[#ffd27a]' : 'text-[#2f2540] dark:text-[#e6def2]'
                           )}
                        >
                           {m.title}
                        </p>
                        <p className={clsx('text-[13px] leading-4', isNext ? 'text-[#e39b12]' : 'text-[#7b6b8c] dark:text-[#a99cba]')}>
                           {`${m.progress}/${m.goal} friends`}
                        </p>
                     </div>
                     {m.done ? (
                        <span className="text-[13px] font-semibold text-emerald-700 dark:text-emerald-300">Done</span>
                     ) : isNext ? (
                        // A status, not a button: as a purple pill it was tapped and did nothing.
                        <span className="text-[13px] font-semibold text-[#a35f00] dark:text-[#ffd27a]">Next</span>
                     ) : (
                        <Lock className="h-4 w-4 text-[#c0b9c8]" aria-label="Locked" />
                     )}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}

/** The dashboard did not come, or has no code yet: the words said "try again" and "message us" with nothing to tap. */
function TryAgain({ onRetry, withHelp = false }: { onRetry: () => void; withHelp?: boolean }) {
   return (
      <span className="mt-4 flex flex-col items-center gap-1">
         <button
            className="min-h-[48px] w-full rounded-full bg-[#6b55f7] px-5 text-[16px] font-bold text-white active:scale-[0.98]"
            onClick={onRetry}
            type="button"
         >
            Try again
         </button>
         {withHelp ? (
            <a
               {...messengerSupportLinkProps('affiliate_no_code', 'My Moodeng invite code does not show.')}
               className="inline-flex min-h-[44px] items-center text-[16px] font-bold text-[#5a43ea] underline underline-offset-4 dark:text-[#b4a6ff]"
            >
               Message us
            </a>
         ) : null}
      </span>
   );
}

/* ---------- 5–6 · Friends with a 4-step track ---------- */

const STEP_LABELS = ['Signed up', 'Approved', 'Has a loan', 'Repaid'] as const;
const REJECTED_RED = '#e5484d';
const TOO_EARLY_ORANGE = '#f97316';

/** One dot drawn differently: Rejected (step 2, red) or Too early (step 4, orange, dashed line into it). */
type StepFlag = { index: number; label: string; color: string; dashed?: boolean };

function StepTrack({ step, tone, flag }: { step: 1 | 2 | 3 | 4; tone: 'purple' | 'gold' | 'green'; flag?: StepFlag }) {
   const on = tone === 'gold' ? '#f6b73c' : tone === 'green' ? '#10b981' : PURPLE;
   const labels = STEP_LABELS.map((label, i) => (flag && i === flag.index ? flag.label : label));
   return (
      <div className="mt-2.5 grid grid-cols-4" aria-label={`Step ${step} of 4: ${labels[step - 1]}`}>
         {labels.map((label, i) => {
            const reached = i < step;
            const color = flag && i === flag.index ? flag.color : on;
            const dashedNext = Boolean(flag?.dashed && i + 1 === flag.index);
            return (
               <div key={label} className="relative flex flex-col items-center">
                  {i < labels.length - 1 ? (
                     <span
                        className="absolute left-1/2 top-[5px] h-[2px] w-full"
                        style={
                           dashedNext
                              ? { backgroundImage: `repeating-linear-gradient(90deg, ${flag?.color} 0 4px, transparent 4px 7px)` }
                              : { backgroundColor: i + 1 < step ? on : '#e4dfeb' }
                        }
                        aria-hidden
                     />
                  ) : null}
                  <span
                     className="relative h-3 w-3 rounded-full border-2 bg-dv2-card"
                     style={reached ? { backgroundColor: color, borderColor: color } : { borderColor: '#d6cfe0' }}
                  />
                  <span
                     className={clsx(
                        'mt-1 px-1 text-center text-[11px] leading-3',
                        reached ? 'font-semibold' : 'text-[#7b6b8c] dark:text-[#a99cba]'
                     )}
                     style={reached ? { color } : undefined}
                  >
                     {label}
                  </span>
               </div>
            );
         })}
      </div>
   );
}

/** Their Facebook (a link to the profile, or a Facebook search for their name) and @username, so you know who it is. */
function FriendWho({ r }: { r: Pick<AffiliateReferral, 'facebook_url' | 'facebook_name' | 'username'> }) {
   const fbHref = r.facebook_url
      ? r.facebook_url
      : r.facebook_name
        ? `https://www.facebook.com/search/people/?q=${encodeURIComponent(r.facebook_name)}`
        : null;
   if (!fbHref && !r.username) return null;
   return (
      <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">
         {fbHref ? (
            <a
               href={fbHref}
               target="_blank"
               rel="noopener noreferrer"
               className="inline-flex min-w-0 items-center gap-1 font-medium text-[#1877f2] dark:text-[#6aa8ff]"
            >
               <Facebook className="h-3.5 w-3.5 shrink-0" aria-hidden />
               <span className="truncate">{r.facebook_name || 'Facebook'}</span>
            </a>
         ) : null}
         {r.username ? <span className="shrink-0">@{r.username}</span> : null}
      </p>
   );
}

const PILL: Record<AffiliateStage, string> = {
   paid: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
   voucher: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
   repaid: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
   owed: 'bg-[#f6b73c] text-[#5a3b00]',
   locked: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]',
   borrowed: 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]',
   approved: 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]',
   rejected: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
   too_early: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
   checking: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]',
   signed_up: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]'
};

/** A personal-code friend rewarded (or to be rewarded) in Pandesal: its amount and the reader's language. */
type RowPandesal = { n: number; lang: InviteLang } | null;

const noRowPandesal = (): RowPandesal => null;

function pillText(r: AffiliateReferral, stage: AffiliateStage, pdl: RowPandesal = null) {
   if (pdl) {
      if (stage === 'owed' || (stage === 'repaid' && r.personal)) return inviteText(pdl.lang, 'pill', { n: pdl.n });
      if (stage === 'locked') return inviteText(pdl.lang, 'pillLocked', { n: pdl.n });
   }
   if (stage === 'paid') return `Paid ${money(r.payout_amount)}`;
   if (stage === 'voucher') return r.voucher_status === 'sent' ? 'Voucher sent' : 'Voucher coming';
   if (stage === 'owed') return `${money(r.payout_amount)} owed`;
   if (stage === 'locked') return `${money(r.payout_amount)} locked`;
   if (stage === 'repaid') return 'Repaid';
   if (stage === 'too_early') return '⏱ Repaid too early';
   if (stage === 'borrowed') return 'Has a loan';
   if (stage === 'approved') return 'Approved';
   if (stage === 'rejected') return 'Rejected';
   if (stage === 'checking') return 'Being checked';
   return 'Signed up';
}

const CHECK_TONE: Record<AffiliateCheckTone, string> = {
   gray: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]',
   purple: 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]',
   orange: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
   green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
   red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
};

const callTime = (iso: string, locale: LocaleCode) =>
   new Date(iso).toLocaleString(DATE_LOCALE[locale], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
   });

/** Documents + call status for a friend who isn't approved yet. */
function FriendChecks({ checks }: { checks: AffiliateCheck[] }) {
   const { locale } = useLocalization();
   if (checks.length === 0) return null;
   return (
      <div className="mt-2 flex flex-wrap gap-1.5">
         {checks.map((c) => (
            <span key={c.kind} className={clsx('rounded-full px-2.5 py-0.5 text-[12px] font-semibold leading-5', CHECK_TONE[c.tone])}>
               {c.kind === 'docs' ? '📄' : '📞'} {c.label}
               {c.at ? ` · ${callTime(c.at, locale)}` : ''}
            </span>
         ))}
      </div>
   );
}

function hintText(
   r: AffiliateReferral,
   stage: AffiliateStage,
   paused: boolean,
   locale: LocaleCode,
   todo: string | null = null,
   pdl: RowPandesal = null
) {
   if (pdl) {
      const n = { n: pdl.n };
      if (stage === 'owed' || stage === 'repaid')
         return r.pandesal_claimed
            ? inviteText(pdl.lang, 'hintGot', n)
            : r.pandesal != null
              ? inviteText(pdl.lang, 'hintWaiting', n)
              : inviteText(pdl.lang, 'hintLocked', n);
      if (stage === 'locked') return inviteText(pdl.lang, 'hintLocked', n);
      // Its number comes twice (2 weeks … 2 weeks), which the page translator can't follow: say it here.
      if (stage === 'too_early')
         return locale === 'en' || locale === 'fil'
            ? inviteText(pdl.lang, 'hintEarly', n)
            : say(locale, 'tooEarly', { amount: `${pdl.n} Pandesal` });
      if (stage === 'borrowed' && !r.claimed && !r.repaid_not_counted) return inviteText(pdl.lang, 'hintBorrowed', n);
   }
   if (todo && (stage === 'signed_up' || stage === 'checking')) return r.added_by_you ? `Added by you · ${todo}` : todo;
   if (stage === 'paid') return r.paid_at ? say(locale, 'paidOn', { date: shortDate(r.paid_at, locale) }) : 'We paid you';
   if (stage === 'voucher') return `₱${r.voucher_php ?? 250} food voucher instead of ${money(r.payout_amount)}`;
   if (stage === 'owed') {
      if (paused) return 'Repay your loan first — then we send it';
      if (r.funded_reward)
         return say(locale, 'loanOut', {
            date: nextAffiliatePayday().toLocaleDateString(DATE_LOCALE[locale], { month: 'short', day: 'numeric', timeZone: 'UTC' })
         });
      return 'They repaid — we’ll send your money';
   }
   if (stage === 'locked') return 'Repay a loan yourself to unlock it';
   if (stage === 'rejected') return 'Not approved by our team — they can’t borrow';
   if (stage === 'too_early') return say(locale, 'tooEarly', { amount: money(r.payout_amount) });
   if (stage === 'checking') return 'Our team is checking them now';
   if (stage === 'approved') return r.claimed ? 'Approved · tracked, no payout' : 'Approved — they can take a loan now';
   if (r.claimed) return 'Added by you · tracked, no payout';
   if (r.repaid_not_counted) return 'That loan was paid too early or funded by you. Their next one can count.';
   if (stage === 'borrowed') return `You get ${money(r.payout_amount)} only if they repay`;
   return r.added_by_you ? 'Added by you · hasn’t finished signing up' : 'Hasn’t finished signing up yet';
}

function FriendRow({
   r,
   index,
   showCode,
   unlocked,
   paused,
   pdl = null
}: {
   r: AffiliateReferral;
   index: number;
   showCode: boolean;
   unlocked: boolean;
   paused: boolean;
   /** Personal friend in Pandesal mode (or already rewarded in Pandesal); null = money, unchanged. */
   pdl?: RowPandesal;
}) {
   const { locale } = useLocalization();
   const realStage = referralStage(r, unlocked);
   // Pandesal is never "money owed to you": the gold owed look is for money only.
   const stage = pdl && realStage === 'owed' ? 'repaid' : realStage;
   const { checks, todo } = friendChecks(r);
   const tone = stage === 'owed' ? 'gold' : stage === 'paid' || stage === 'repaid' || stage === 'voucher' ? 'green' : 'purple';
   return (
      <li
         className={clsx(
            'px-3 py-3',
            index > 0 && 'border-t border-[#ece9f1] dark:border-[#2c2439]',
            stage === 'owed' && 'bg-gradient-to-r from-[#fff3c4] to-[#fffaf0] dark:from-[#3b3216] dark:to-transparent',
            (stage === 'paid' || stage === 'voucher') && 'bg-emerald-50/60 dark:bg-emerald-900/10',
            stage === 'rejected' && 'bg-red-50/60 dark:bg-red-900/10',
            stage === 'too_early' && 'bg-orange-50/70 dark:bg-orange-900/10'
         )}
      >
         <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
               <p className="truncate text-[17px] font-medium leading-5 text-[#2f2540] dark:text-[#e6def2]">
                  {r.full_name || r.first_name}
               </p>
               <p className="text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">
                  {say(locale, 'joined', { date: shortDate(r.joined_at, locale) })}
                  {showCode ? ` · ${r.code}` : ''}
               </p>
               <FriendWho r={r} />
            </div>
            <span className={clsx('shrink-0 rounded-full px-3 py-1 text-[13px] font-semibold', PILL[stage])}>
               {pillText(r, realStage, pdl)}
            </span>
         </div>
         <StepTrack
            step={referralStep(r)}
            tone={tone}
            flag={
               stage === 'rejected'
                  ? { index: 1, label: 'Rejected', color: REJECTED_RED }
                  : stage === 'too_early'
                    ? { index: 3, label: 'Too early', color: TOO_EARLY_ORANGE, dashed: true }
                    : undefined
            }
         />
         <FriendChecks checks={checks} />
         <p
            className={clsx(
               'mt-1.5 text-[13px] leading-4',
               stage === 'owed'
                  ? 'font-semibold text-[#a35f00] dark:text-[#ffd27a]'
                  : stage === 'too_early'
                    ? 'font-medium text-orange-700 dark:text-orange-300'
                    : 'text-[#7b6b8c] dark:text-[#a99cba]'
            )}
         >
            {hintText(r, realStage, paused, locale, todo, pdl)}
         </p>
      </li>
   );
}

function Friends({
   referrals,
   showCode,
   payout,
   unlocked,
   paused,
   onShare,
   rowPandesal = noRowPandesal
}: {
   referrals: AffiliateReferral[];
   showCode: boolean;
   payout: number;
   unlocked: boolean;
   paused: boolean;
   onShare: () => void;
   /** Which rows are Pandesal (personal friends in Pandesal mode); default none. */
   rowPandesal?: (r: AffiliateReferral) => RowPandesal;
}) {
   return (
      <section className="mt-6" aria-label="Your friends">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">Your Friends</h2>
         <p className="mt-1 text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">
            Signed up → Approved → Has a loan → Repaid = <b className="text-[#6b55f7] dark:text-[#b3a6ff]">{`${money(payout)} for you`}</b>
         </p>
         <p className="mt-1 text-[13px] font-medium leading-4 text-orange-700 dark:text-orange-300">
            ⏱ Repaid counts only in the last 2 weeks before it’s due. Paying earlier doesn’t count.
         </p>
         {referrals.length ? (
            <ul className="mt-3 overflow-hidden rounded-[14px] bg-dv2-card">
               {referrals.map((r, i) => (
                  <FriendRow
                     key={`${r.code}-${r.joined_at}-${i}`}
                     r={r}
                     index={i}
                     showCode={showCode}
                     unlocked={unlocked}
                     paused={paused}
                     pdl={rowPandesal(r)}
                  />
               ))}
            </ul>
         ) : (
            /* 7 · Empty state */
            <div className="mt-3 flex flex-col items-center rounded-[14px] bg-dv2-card px-5 py-6 text-center">
               <img src={DASHBOARD_V2_ASSETS.emptyMoodeng} alt="" className="h-[110px] w-auto" />
               <p className="mt-3 text-[17px] font-semibold text-[#594d65] dark:text-[#e6def2]">
                  {`Share your code to earn your first ${money(payout)}`}
               </p>
               <button
                  type="button"
                  onClick={onShare}
                  className="mt-4 flex h-[46px] items-center gap-2 rounded-full px-6 text-[16px] font-extrabold text-white"
                  style={{ backgroundImage: PURPLE_GRADIENT }}
               >
                  <Share2 className="h-4 w-4" strokeWidth={2.4} />
                  Share my code
               </button>
            </div>
         )}
      </section>
   );
}

/* ---------- 8 · A friend is missing: they send a name, we check the total (we never say what that friend did) ---------- */

function ClaimFriend({ claims, sample }: { claims: AffiliateClaim[]; sample: boolean }) {
   const queryClient = useQueryClient();
   const [open, setOpen] = useState(false);
   const [name, setName] = useState('');
   const [facebook, setFacebook] = useState('');
   const [contact, setContact] = useState('');
   const [sent, setSent] = useState<string | null>(null);
   const mutation = useMutation({
      mutationFn: () => (sample ? Promise.resolve() : submitReferralClaim(name.trim(), contact.trim(), facebook.trim())),
      onSuccess: () => {
         setSent(name.trim());
         setName('');
         setFacebook('');
         setContact('');
         setOpen(false);
         void queryClient.invalidateQueries({ queryKey: ['affiliate-dashboard'] });
      }
   });
   const errorText = claimErrorText((mutation.error as { message?: string } | null)?.message);
   // The server puts the friend's name in this one: keep the name in its own piece so the words around it are translated.
   const alreadyAdded = /^You already added (.+) — we're checking it\.$/.exec(errorText ?? '')?.[1];
   const field =
      'h-[44px] rounded-[10px] border border-[#e1dbe8] bg-white px-3 text-[16px] text-[#594d65] dark:border-[#3a3047] dark:bg-[#1d1726] dark:text-[#e6def2]';

   return (
      <section className="mt-6 px-1" aria-label="A friend is missing">
         {open ? (
            <div className="rounded-[14px] bg-dv2-card p-4">
               <p className="text-[16px] font-semibold text-[#594d65] dark:text-[#e6def2]">Think a friend is missing?</p>
               <p className="mt-1 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
                  Send us their name. We check your total and fix it if it’s wrong. We can’t tell you if they borrowed or repaid.
               </p>
               <form
                  className="mt-3 flex flex-col gap-2"
                  onSubmit={(e) => {
                     e.preventDefault();
                     if (name.trim().length >= 2) mutation.mutate();
                  }}
               >
                  <input
                     value={name}
                     onChange={(e) => setName(e.target.value)}
                     placeholder="Their name (as on Facebook)"
                     maxLength={80}
                     autoFocus
                     className={field}
                  />
                  <input
                     value={facebook}
                     onChange={(e) => setFacebook(e.target.value)}
                     placeholder="Their Facebook profile link (optional)"
                     inputMode="url"
                     autoCapitalize="none"
                     maxLength={300}
                     className={field}
                  />
                  <input
                     value={contact}
                     onChange={(e) => setContact(e.target.value)}
                     placeholder="Their phone number (optional)"
                     inputMode="tel"
                     maxLength={120}
                     className={field}
                  />
                  {errorText ? (
                     <p className="text-[14px] text-red-600 dark:text-red-400">
                        {alreadyAdded ? (
                           <>
                              You already added <span data-i18n-skip>{alreadyAdded}</span> — we&apos;re checking it.
                           </>
                        ) : (
                           errorText
                        )}
                     </p>
                  ) : null}
                  <button
                     type="submit"
                     disabled={name.trim().length < 2 || mutation.isPending}
                     className="h-[44px] rounded-full text-[16px] font-semibold text-white disabled:opacity-50"
                     style={{ backgroundImage: PURPLE_GRADIENT }}
                  >
                     {mutation.isPending ? 'Sending…' : 'Send to Moodeng'}
                  </button>
                  <button
                     type="button"
                     onClick={() => setOpen(false)}
                     className="text-[14px] font-medium text-[#7b6b8c] dark:text-[#a99cba]"
                  >
                     Cancel
                  </button>
               </form>
            </div>
         ) : (
            <button
               type="button"
               onClick={() => {
                  setSent(null);
                  setOpen(true);
               }}
               className="mx-auto flex items-center gap-1.5 text-[14px] font-semibold text-[#6b55f7] dark:text-[#b3a6ff]"
            >
               <UserPlus className="h-4 w-4" />
               Think a friend is missing? Tell us
            </button>
         )}
         {sent ? (
            <p className="mt-3 rounded-[10px] bg-emerald-50 px-3 py-2 text-[14px] font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
               Got it — we&apos;re checking <span data-i18n-skip>{sent}</span>. If something was missing, we fix it in your next update.
            </p>
         ) : null}
         {claims.length ? (
            <ul className="mt-3 flex flex-col gap-1.5">
               {claims.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 text-[14px]">
                     <span className="truncate text-[#594d65] dark:text-[#e6def2]" data-i18n-skip>
                        {c.friend_name}
                     </span>
                     {/* One answer after we look, whatever we found: it must never tell them what that friend did. */}
                     <span
                        className={clsx(
                           'shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                           c.status === 'pending'
                              ? 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        )}
                     >
                        {c.status === 'pending' ? 'We’re checking' : 'Checked ✓'}
                     </span>
                  </li>
               ))}
            </ul>
         ) : null}
         {claims.some((c) => c.status !== 'pending') ? (
            <p className="mt-2 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
               “Checked” means your total is right, or we fix it in your next update.
            </p>
         ) : null}
      </section>
   );
}

/* ---------- Monthly invoice (25th → 5th: send us what we owe you) ---------- */

const shortWallet = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;

function MonthlyInvoice({ state, sample }: { state: AffiliateInvoiceState; sample: boolean }) {
   const queryClient = useQueryClient();
   const { locale } = useLocalization();
   const monthName = (month: string) => {
      const name = invoiceMonthName(month, DATE_LOCALE[locale]);
      // "Tháng 11" always sits mid-sentence here: "Hóa đơn tháng 11 của bạn".
      return locale === 'vi' ? name.toLowerCase() : name;
   };
   const [justSent, setJustSent] = useState(false);
   const mutation = useMutation({
      mutationFn: () => (sample ? Promise.resolve() : submitAffiliateInvoice('')),
      onSuccess: () => {
         setJustSent(true);
         void queryClient.invalidateQueries({ queryKey: ['affiliate-invoice'] });
      }
   });
   const mode = justSent ? 'sent' : invoiceCardMode(state);
   // Nothing to do yet: the totals above already say when their money comes.
   if (mode === 'hidden' || mode === 'waiting') return null;

   if (mode === 'sent') {
      const latest = state.invoices[0];
      const month = latest ? monthName(latest.month) : state.openMonth ? monthName(state.openMonth) : '';
      const paid = !justSent && latest?.paid;
      return (
         <section
            className={clsx(
               'mt-4 rounded-[14px] px-4 py-3 text-[14px] font-medium leading-5',
               paid
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200'
                  : 'bg-[#f1eefe] text-[#4b3db8] dark:bg-[#2a2442] dark:text-[#c9bfff]'
            )}
            aria-label="Your invoice"
         >
            {paid
               ? say(locale, 'invoicePaid', { month, amount: money(latest.amount) })
               : latest && !justSent
                 ? say(locale, 'invoiceSentAmount', { month, amount: money(latest.amount) })
                 : say(locale, 'invoiceSent', { month })}
         </section>
      );
   }

   const month = monthName(state.openMonth ?? '');
   const errorText = mutation.error ? invoiceErrorText((mutation.error as { message?: string }).message) : null;
   return (
      <section className="mt-4 rounded-[14px] bg-dv2-card p-4" aria-label="Send your invoice">
         <h3 className="text-[17px] font-bold text-[#594d65] dark:text-[#e6def2]">{say(locale, 'invoiceTitle', { month })}</h3>
         <p className="mt-1 text-[30px] font-bold leading-9 text-[#e39b12]">{money(state.amount)}</p>
         <ul className="mt-2 flex flex-col gap-1 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
            {state.items.slice(0, 8).map((i) => (
               <li key={i.id} className="flex justify-between gap-3">
                  <span className="truncate">
                     <RewardName n={i.n} tx={i.tx} />
                  </span>
                  <span className="shrink-0">{money(i.amount)}</span>
               </li>
            ))}
            {state.items.length > 8 ? <li>{`…and ${state.items.length - 8} more`}</li> : null}
            {state.ahead > 0 ? (
               <li className="flex justify-between gap-3">
                  <span>Already paid ahead</span>
                  <span className="shrink-0">−{money(state.ahead)}</span>
               </li>
            ) : null}
         </ul>
         <p className="mt-2 text-[13px] text-[#7b6b8c] dark:text-[#a99cba]">
            Paid in USDC to your Moodeng wallet
            {state.walletAddress ? <span data-i18n-skip> {shortWallet(state.walletAddress)}</span> : null}
         </p>
         {errorText ? <p className="mt-2 text-[14px] text-red-600 dark:text-red-400">{errorText}</p> : null}
         <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="mt-3 h-[48px] w-full rounded-full text-[16px] font-semibold text-white disabled:opacity-50"
            style={{ backgroundImage: PURPLE_GRADIENT }}
         >
            {mutation.isPending ? 'Sending…' : 'Send my invoice'}
         </button>
      </section>
   );
}

/* ---------- Money we sent (each transfer, and what's paid ahead) ---------- */

function PaymentsSent({
   payments,
   aheadLeft,
   payout
}: {
   payments: Array<{ amount: number; tx_hash: string | null; sent_at: string }>;
   aheadLeft: number;
   payout: number;
}) {
   const { locale } = useLocalization();
   const friends = payout > 0 ? Math.floor(aheadLeft / payout + 0.001) : 0;
   return (
      <section className="mt-4 rounded-[14px] bg-dv2-card px-4 py-3" aria-label="Money we sent you">
         <h3 className="text-[15px] font-bold text-[#594d65] dark:text-[#d9cfe6]">💸 Money we sent you</h3>
         <ul className="mt-2 flex flex-col gap-1.5">
            {payments.map((p) => (
               <li
                  key={`${p.sent_at}-${p.amount}`}
                  className="flex items-center justify-between gap-3 text-[14px] text-[#594d65] dark:text-[#d9cfe6]"
               >
                  <span>
                     <b className="text-[#6b55f7] dark:text-[#b3a6ff]">{money(p.amount)}</b> · {shortDate(p.sent_at, locale)}
                  </span>
                  {p.tx_hash ? (
                     <a
                        className="text-[13px] font-semibold text-[#7661f9] underline"
                        aria-label="See transfer"
                        href={txExplorerUrl(p.tx_hash)}
                        rel="noreferrer"
                        target="_blank"
                     >
                        <span data-i18n-skip>{`ID ${shortWallet(p.tx_hash)}`}</span>
                     </a>
                  ) : null}
               </li>
            ))}
         </ul>
         {aheadLeft > 0 ? (
            <p className="mt-2 rounded-[10px] bg-emerald-50 px-3 py-2 text-[13px] font-medium leading-5 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
               {friends > 1
                  ? `🎉 ${money(aheadLeft)} is paid ahead — it covers your next ${friends} friends who repay. You already have it.`
                  : friends === 1
                    ? `🎉 ${money(aheadLeft)} is paid ahead — it covers your next friend who repays. You already have it.`
                    : `🎉 ${money(aheadLeft)} is paid ahead. You already have it.`}
            </p>
         ) : null}
      </section>
   );
}

/* ---------- Closed partner: frozen totals, never a friend's name or loan ---------- */

function ClosedSummary({ summary }: { summary: AffiliateClosedSummary }) {
   const { locale } = useLocalization();
   const ended = new Date(summary.endedAt).toLocaleDateString(DATE_LOCALE[locale] ?? 'en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'Asia/Bangkok'
   });
   const cells = [
      { label: 'Paid to you', value: money(summary.sent) },
      { label: summary.paidFriends === 1 ? 'Friend paid for' : 'Friends paid for', value: String(summary.paidFriends) }
   ];
   return (
      <>
         <section className="mt-8 rounded-[14px] bg-dv2-card p-5 text-center">
            <p className="text-[20px] font-semibold text-[#594d65] dark:text-[#e6def2]">Your partner program has ended</p>
            <p className="mt-2 text-[15px] leading-5 text-[#45556c] dark:text-[#b9adc9]">{say(locale, 'ended', { date: ended })}</p>
         </section>
         <section className="mt-4 flex rounded-[14px] bg-dv2-card px-2 py-4" aria-label="Your totals">
            {cells.map((c, i) => (
               <div key={c.label} className={clsx('flex-1 px-2', i > 0 && 'border-l border-[#ece9f1] dark:border-[#2c2439]')}>
                  <p className="text-[26px] font-bold leading-8 text-[#6b55f7] dark:text-[#b3a6ff]">{c.value}</p>
                  <p className="text-[13px] font-medium leading-4 text-[#7b6b8c] dark:text-[#cfc4dd]">{c.label}</p>
               </div>
            ))}
         </section>
         {summary.payments.length > 0 ? <PaymentsSent payments={summary.payments} aheadLeft={0} payout={0} /> : null}
         <p className="mt-4 px-1 text-center text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
            We can&apos;t share anything about other people&apos;s accounts. Your own loan and repayments work as usual.
         </p>
      </>
   );
}

/* ---------- 11 · "You got paid" pop-up ---------- */

function PaidPopup({ amount, onClose }: { amount: number; onClose: () => void }) {
   return (
      <div
         className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 px-6"
         role="dialog"
         aria-modal="true"
         aria-labelledby="aff-paid-title"
         onClick={onClose}
      >
         <div
            className="w-full max-w-[340px] rounded-[24px] bg-white px-5 pb-6 pt-5 text-center dark:bg-[#1d1726]"
            onClick={(e) => e.stopPropagation()}
         >
            <img src="/hippos/party.webp" width={480} height={424} alt="" className="mx-auto h-[130px] w-auto" />
            <p id="aff-paid-title" className="mt-2 text-[30px] font-black italic leading-9 text-[#6b55f7] dark:text-[#b3a6ff]">
               {`You got paid ${money(amount)}!`}
            </p>
            <p className="mt-1 text-[15px] leading-5 text-[#594d65] dark:text-[#cfc4dd]">Thank you for spreading the word!</p>
            <button
               type="button"
               onClick={onClose}
               className="mt-5 h-[48px] w-full rounded-full text-[17px] font-extrabold text-white"
               style={{ backgroundImage: PURPLE_GRADIENT }}
            >
               Nice!
            </button>
         </div>
      </div>
   );
}

/* ---------- Admin view: names, loans and due dates are for the team only ---------- */

const OVERDUE_ID = 'overdue-friends';
const dueDay = (ymd: string, locale: LocaleCode) =>
   ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString(DATE_LOCALE[locale], { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';

/** Top of the page: "2 friends need a reminder" — taps down to the list. */
function OverdueBadge({ count }: { count: number }) {
   return (
      <a
         href={`#${OVERDUE_ID}`}
         onClick={(e) => {
            e.preventDefault();
            document.getElementById(OVERDUE_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
         }}
         className="mt-3 flex items-center justify-center gap-2 rounded-full bg-[#fff1e6] px-4 py-2 text-[15px] font-semibold text-[#c2410c] dark:bg-[#3a2516] dark:text-[#fdba74]"
      >
         <BellRing className="h-4 w-4 shrink-0" aria-hidden />
         {overdueBadgeText(count)}
      </a>
   );
}

/** Friends on your code whose loan is past due, worst first. Only ever your own people (affiliate_overdue_for). */
function OverdueFriends({ friends }: { friends: AffiliateOverdueFriend[] }) {
   const { locale } = useLocalization();
   return (
      <section id={OVERDUE_ID} className="mt-6 scroll-mt-4">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">Overdue Friends</h2>
         <div className="mt-3 overflow-hidden rounded-[14px] bg-dv2-card">
            {friends.map((f, i) => (
               <div
                  key={`${f.username ?? f.full_name ?? f.first_name}-${f.due_date}-${f.owed}`}
                  className={clsx(
                     'flex items-start justify-between gap-3 px-4 py-3',
                     i > 0 && 'border-t border-[#efeaf4] dark:border-[#3a3046]'
                  )}
               >
                  <div className="min-w-0">
                     <p className="truncate text-[16px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">{f.full_name || f.first_name}</p>
                     <FriendWho r={f} />
                     {f.whatsapp ? (
                        <a
                           href={`https://wa.me/${f.whatsapp}`}
                           target="_blank"
                           rel="noopener noreferrer"
                           className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium leading-4 text-[#128c7e] dark:text-[#5fd3bf]"
                        >
                           <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                           WhatsApp {whatsappDisplay(f.whatsapp)}
                        </a>
                     ) : null}
                     <p className="mt-1 text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">
                        {say(locale, 'wasDue', { date: dueDay(f.due_date, locale) })}
                     </p>
                  </div>
                  <div className="shrink-0 text-right">
                     <p className="text-[16px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">{money(f.owed)}</p>
                     <p className="mt-0.5 text-[13px] font-semibold text-[#c2410c] dark:text-[#fdba74]">
                        {f.days_late === 1 ? '1 day late' : `${f.days_late} days late`}
                     </p>
                  </div>
               </div>
            ))}
         </div>
         <p className="mt-2 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
            Remind them kindly to repay in the app. Never share or post their debt publicly.
         </p>
      </section>
   );
}

/**
 * Friends on your code with a payment due in the next 10 days, soonest first, with how to reach them.
 * Only for codes the team switched on (affiliate_due_soon_for); everyone else gets an empty list and sees nothing.
 */
function DueSoonFriends({ friends }: { friends: AffiliateDueSoonFriend[] }) {
   const { locale } = useLocalization();
   return (
      <section className="mt-6">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">Due in the next 10 days</h2>
         <div className="mt-3 overflow-hidden rounded-[14px] bg-dv2-card">
            {friends.map((f, i) => (
               <div
                  key={`${f.username ?? f.full_name ?? f.first_name}-${f.due_date}-${f.owed}`}
                  className={clsx(
                     'flex items-start justify-between gap-3 px-4 py-3',
                     i > 0 && 'border-t border-[#efeaf4] dark:border-[#3a3046]'
                  )}
               >
                  <div className="min-w-0">
                     <p className="truncate text-[16px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">{f.full_name || f.first_name}</p>
                     <FriendWho r={f} />
                     {f.whatsapp ? (
                        <a
                           href={`https://wa.me/${f.whatsapp}`}
                           target="_blank"
                           rel="noopener noreferrer"
                           className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium leading-4 text-[#128c7e] dark:text-[#5fd3bf]"
                        >
                           <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                           WhatsApp {whatsappDisplay(f.whatsapp)}
                        </a>
                     ) : (
                        <p className="mt-1 text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">No WhatsApp number</p>
                     )}
                  </div>
                  <div className="shrink-0 text-right">
                     <p className="text-[16px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">{money(f.owed)}</p>
                     <p className="mt-0.5 text-[13px] font-semibold text-[#6b55f7] dark:text-[#b3a6ff]">{dueSoonText(f.days_left)}</p>
                     <p className="mt-0.5 text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">{dueDay(f.due_date, locale)}</p>
                  </div>
               </div>
            ))}
         </div>
         <p className="mt-2 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
            Remind them kindly to repay in the Moodeng app. Never share their number or their debt with anyone.
         </p>
      </section>
   );
}

function AdminViewBanner({ viewing, who }: { viewing: AffiliateDashboardData['viewing']; who: string }) {
   const name = viewing?.display_name?.trim() || (viewing?.username ? `@${viewing.username}` : who);
   return (
      <div className="sticky top-0 z-20 -mx-5 mb-2 flex items-center justify-between gap-3 bg-[#2f2540] px-5 py-2.5 text-[14px] text-white">
         <span className="min-w-0 truncate">
            Admin view: <strong>{name}</strong>
            {viewing?.username && viewing.display_name ? <span className="text-[#cfc6dd]"> · @{viewing.username}</span> : null}
            <span className="text-[#cfc6dd]"> · pay out below</span>
         </span>
         <Link to="/admin/home" className="shrink-0 font-semibold underline underline-offset-2">
            Admin
         </Link>
      </div>
   );
}

/* ---------- Page ---------- */

export default function AffiliateDashboardPage({ sample = false }: { sample?: boolean }) {
   const [searchParams] = useSearchParams();
   const backPath = useBackPath();
   const navigate = useNavigate();
   const isAffiliateOnly = useSelector((state: RootState) => state.auth.user?.userRole === 'affiliate');
   // /affiliate?user=@username (or a user id): admins see that person's dashboard, read-only.
   const viewAs = sample ? '' : (searchParams.get('user') ?? '').trim();
   const adminView = viewAs !== '';
   // The team sees people (names, loans, late friends). Everyone else sees money and counts, whatever the server sends.
   const teamView = adminView || (sample && searchParams.get('team') === '1');
   const query = useQuery({
      // '' = your own; the voucher pop-up's invalidate of ['affiliate-dashboard'] still matches by prefix.
      queryKey: ['affiliate-dashboard', viewAs],
      queryFn: () => (viewAs ? fetchAdminAffiliateDashboard(viewAs) : fetchAffiliateDashboard()),
      staleTime: 30_000,
      retry: adminView ? false : 3,
      enabled: !sample
   });
   // /affiliate-preview (dev only) renders made-up referrals so the page can be checked signed out:
   // ?as=belle for a team-made code, ?locked=1 before the first repaid loan, ?paused=1 with a past-due loan.
   const sampleData: AffiliateDashboardData | null = sample
      ? {
           ...(searchParams.get('as') === 'belle' ? AFFILIATE_SAMPLE : AFFILIATE_PERSONAL_SAMPLE),
           ...(searchParams.get('locked') === '1' ? { unlocked: false } : {}),
           ...(searchParams.get('paused') === '1' ? { paused: true } : {}),
           ...(searchParams.get('pandesal') === '1' && searchParams.get('as') !== 'belle'
              ? { summary: PARTNER_SUMMARY_PANDESAL_SAMPLE }
              : {}),
           // ?rules=1: a partner who still has to sign the rules.
           ...(searchParams.get('rules') === '1' ? { rules: PARTNER_RULES_TEXT } : {}),
           // ?closed=1: the frozen page of a partner whose program ended.
           ...(searchParams.get('closed') === '1'
              ? {
                   closed: true,
                   closedSummary: {
                      endedAt: '2026-12-01T05:00:00Z',
                      paidFriends: 4,
                      sent: 20,
                      payments: [
                         { amount: 15, tx_hash: '0x' + 'b'.repeat(64), sent_at: '2026-11-30T05:00:00Z' },
                         { amount: 5, tx_hash: '0x' + 'a'.repeat(64), sent_at: '2026-11-15T05:00:00Z' }
                      ]
                   }
                }
              : {})
        }
      : null;
   const { data, isLoading, error } = sampleData ? { data: sampleData, isLoading: false, error: null } : query;
   const referrals = teamView ? (data?.referrals ?? []) : [];
   const codes = data?.codes ?? [];
   const unlocked = data?.unlocked ?? true;
   const paused = data?.paused ?? false;
   // Shark Fighter Card (everyday borrowers' personal code): stamps + bonus from get_my_interest_refunds.
   const stampsQuery = useQuery({
      queryKey: ['friend-referrals', 'interest-refunds', 'affiliate-page'],
      queryFn: getMyInterestRefunds,
      staleTime: 30_000,
      enabled: !sample && !adminView
   });
   // /affiliate-preview?pandesal=1: the personal card with invite_reward = pandesal (one friend waiting to claim).
   const stampData: MyInterestRefunds = sample
      ? searchParams.get('pandesal') === '1'
         ? {
              ...EMPTY_INTEREST_REFUNDS,
              stamps: 3,
              isAffiliate: true,
              inviteReward: 'pandesal',
              pandesalWaiting: [{ id: 'sample-invite', kind: 'invite_friend', amount: EMPTY_INTEREST_REFUNDS.rewardPandesal }]
           }
         : { ...EMPTY_INTEREST_REFUNDS, stamps: 3 }
      : (stampsQuery.data ?? EMPTY_INTEREST_REFUNDS);
   // invite_reward = pandesal: personal friends earn Pandesal, not money. A friend already rewarded in Pandesal
   // stays Pandesal whatever the switch says now; one already paid (or owed) money stays money.
   const { locale } = useLocalization();
   const lang = inviteLang(locale);
   const pdlInvite = pandesalInviteOf(stampData);
   const rowPandesal = (r: AffiliateReferral): RowPandesal => {
      const n = rowPandesalAmount(r, pdlInvite);
      return n == null ? null : { n, lang };
   };
   const totals = affiliateTotals(
      referrals.filter((r) => rowPandesal(r) === null),
      unlocked
   );
   const paymentsQuery = useQuery({
      queryKey: ['affiliate-payments', viewAs],
      queryFn: () => fetchAffiliatePayments(viewAs || undefined),
      staleTime: 30_000,
      retry: false,
      enabled: !sample
   });
   // /affiliate-preview?sent=1: a $20 transfer with $15 paid ahead, to check the card signed out.
   const sent =
      sample && searchParams.get('sent') === '1'
         ? {
              payments: [{ amount: 20, tx_hash: '0x' + 'a'.repeat(64), sent_at: new Date().toISOString() }],
              sent: 20,
              ahead: 15
           }
         : paymentsQuery.data;
   // Money sent ahead covers what's owed first; the rest waits for their next friends.
   const ahead = sent?.ahead ?? 0;
   const shownOwed = Math.max(0, totals.owed - ahead);
   const aheadLeft = Math.max(0, ahead - totals.owed);
   const shownPaid = Math.max(totals.paid, sent?.sent ?? 0);
   const { main, others } = splitCodes(codes, referrals);
   // Monthly invoice: partners (not everyday borrowers' $2 codes) send us what we owe them at month end.
   const invoiceQuery = useQuery({
      queryKey: ['affiliate-invoice'],
      queryFn: fetchMyAffiliateInvoice,
      staleTime: 30_000,
      retry: false,
      enabled: !sample && !adminView
   });
   // /affiliate-preview?invoice=1 shows a sample invoice ready to send.
   const invoiceState: AffiliateInvoiceState | undefined =
      sample && searchParams.get('invoice') === '1'
         ? {
              openMonth: '2026-11-01',
              owed: 15,
              ahead: 0,
              amount: 15,
              items: [
                 { source: 'code', id: 's1', amount: 5, label: '3F9A2C13', n: 3, tx: '3F9A2C13', at: '' },
                 { source: 'code', id: 's2', amount: 5, label: '3F9A2C14', n: 4, tx: '3F9A2C14', at: '' },
                 { source: 'code', id: 's3', amount: 5, label: '3F9A2C15', n: 5, tx: '3F9A2C15', at: '' }
              ],
              walletAddress: '0x' + 'b'.repeat(40),
              invoices: []
           }
         : invoiceQuery.data;
   // Team only: friends on their team-made codes who are past due.
   const overdueQuery = useQuery({
      queryKey: ['affiliate-overdue', viewAs],
      queryFn: () => fetchAffiliateOverdue(viewAs),
      staleTime: 60_000,
      retry: false,
      enabled: adminView
   });
   // /affiliate-preview?team=1&overdue=1 shows two made-up late friends.
   const overdue: AffiliateOverdueFriend[] = sample
      ? teamView && searchParams.get('overdue') === '1'
         ? AFFILIATE_OVERDUE_SAMPLE
         : []
      : (overdueQuery.data ?? []);
   // Team only: friends with a payment due in the next 10 days, with contacts.
   const dueSoonQuery = useQuery({
      queryKey: ['affiliate-due-soon', viewAs],
      queryFn: () => fetchAffiliateDueSoon(viewAs),
      staleTime: 60_000,
      retry: false,
      enabled: adminView
   });
   // /affiliate-preview?team=1&duesoon=1 shows two made-up friends.
   const dueSoon: AffiliateDueSoonFriend[] = sample
      ? teamView && searchParams.get('duesoon') === '1'
         ? AFFILIATE_DUE_SOON_SAMPLE
         : []
      : (dueSoonQuery.data ?? []);
   const queryClient = useQueryClient();
   /** The friend_referral_id the voucher claim points at. */
   const [voucherFor, setVoucherFor] = useState<string | null>(null);
   const voucherPhp = !adminView && data?.voucher.available ? data.voucher.amountPhp : null;

   const [sharing, setSharing] = useState(false);
   const [shareCopied, setShareCopied] = useState(false);
   const [paidPopup, setPaidPopup] = useState<{ amount: number; latest: string } | null>(null);

   const payments = sent?.payments;
   useEffect(() => {
      if (adminView) return;
      // ?popup=1 forces the pop-up in the preview so it can be checked.
      if (sample) {
         if (searchParams.get('popup') === '1') setPaidPopup({ amount: 10, latest: new Date().toISOString() });
         return;
      }
      const fresh = newPayments(payments ?? [], readSeen());
      if (fresh.latest) setPaidPopup({ amount: fresh.amount, latest: fresh.latest });
   }, [payments, sample, searchParams, adminView]);

   const closePaidPopup = () => {
      if (paidPopup && !sample) writeSeen(paidPopup.latest);
      setPaidPopup(null);
   };

   // Every owned code has an invite link now (influencer codes too): it links the friend on sign-up.
   const shareLink = main ? buildInviteLink(main.code) : 'https://moodeng.app';
   const shareText = !main
      ? ''
      : isAffiliateOnly && !adminView
        ? say(locale, 'sharePartner', { code: main.code })
        : say(locale, 'shareUser', { code: main.code });
   const isShark = main?.personal === true && !isAffiliateOnly;
   const sharkPdl = isShark ? pdlInvite : null;
   // Your own page: totals and numbers. Null until the server sends them (never the friends list instead).
   const summary: PartnerSummary | null = teamView ? null : (data?.summary ?? null);
   const copyInviteMessage = () => {
      if (!main) return;
      void navigator.clipboard?.writeText(inviteMessage(main.code, shareLink, locale)).then(() => {
         setShareCopied(true);
         window.setTimeout(() => setShareCopied(false), 1500);
      });
   };

   if (data?.closed && !adminView) {
      return (
         <div className="min-h-screen bg-dv2-page">
            <div className="mx-auto max-w-[440px] px-5 pb-28">
               <header className="relative flex h-16 items-end justify-center pb-1">
                  <Link
                     to={backPath}
                     className="absolute bottom-1 left-0 text-[#594d65] dark:text-[#d9cfe6]"
                     aria-label="Back to dashboard"
                  >
                     <ChevronLeft className="h-6 w-6" strokeWidth={2} />
                  </Link>
                  <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">
                     Affiliate dashboard
                  </h1>
               </header>
               {data.closedSummary ? (
                  <ClosedSummary summary={data.closedSummary} />
               ) : (
                  <div className="mt-8 rounded-[12px] bg-dv2-card p-5 text-center">
                     <p className="text-[20px] font-semibold text-[#594d65] dark:text-[#e6def2]">This page is closed</p>
                     <p className="mt-2 text-[15px] leading-5 text-[#45556c] dark:text-[#b9adc9]">
                        Your own loan and repayments work as usual.
                     </p>
                  </div>
               )}
            </div>
         </div>
      );
   }

   // Partners sign the rules once before they see their code and totals.
   if (data?.rules && !adminView) {
      return (
         <div className="min-h-screen bg-dv2-page">
            <div className="mx-auto max-w-[440px] px-5 pb-28 pt-6">
               <PartnerRulesCard
                  locale={locale}
                  onBack={() => navigate(backPath)}
                  onSign={(name, signedIn) => (sample ? Promise.resolve({ ok: true }) : signPartnerRules(name, signedIn))}
                  onSigned={() => void queryClient.invalidateQueries({ queryKey: ['affiliate-dashboard'] })}
                  rules={data.rules}
               />
            </div>
         </div>
      );
   }

   if (isLoading || error || !main) {
      return (
         <div className="min-h-screen bg-dv2-page">
            <div className="mx-auto max-w-[440px] px-5 pb-28">
               <header className="relative flex h-16 items-end justify-center pb-1">
                  <Link
                     to={backPath}
                     className="absolute bottom-1 left-0 text-[#594d65] dark:text-[#d9cfe6]"
                     aria-label="Back to dashboard"
                  >
                     <ChevronLeft className="h-6 w-6" strokeWidth={2} />
                  </Link>
                  <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">
                     Affiliate dashboard
                  </h1>
               </header>
               {isLoading ? (
                  <div className="mt-8 flex flex-col gap-3" aria-busy="true" aria-label="Loading affiliate dashboard">
                     {['a1', 'a2', 'a3'].map((id) => (
                        <div key={id} className="h-[90px] animate-pulse rounded-[12px] bg-[#ece9f1] dark:bg-dv2-card" />
                     ))}
                  </div>
               ) : error ? (
                  <p className="mt-8 rounded-[12px] bg-dv2-card p-4 text-[16px] text-[#45556c] dark:text-[#b9adc9]">
                     {adminView
                        ? `Couldn't open ${viewAs}'s dashboard: ${error instanceof Error ? error.message : ((error as { message?: string }).message ?? 'unknown error')}`
                        : 'We couldn\u2019t load your dashboard. Check your internet, then try again.'}
                     {adminView ? null : <TryAgain onRetry={() => void query.refetch()} />}
                  </p>
               ) : (
                  <div className="mt-8 rounded-[12px] bg-dv2-card p-5 text-center">
                     <p className="text-[20px] font-semibold text-[#594d65] dark:text-[#e6def2]">
                        {adminView ? `${viewAs} has no invite code yet` : 'Your code isn\u2019t ready yet'}
                     </p>
                     <p className="mt-2 text-[15px] leading-5 text-[#45556c] dark:text-[#b9adc9]">
                        Try again in a minute. If it still doesn&apos;t show, message us and we&apos;ll set it up.
                     </p>
                     {adminView ? null : <TryAgain onRetry={() => void query.refetch()} withHelp />}
                  </div>
               )}
            </div>
         </div>
      );
   }

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] px-5 pb-28">
            <h1 className="sr-only">Moo affiliate</h1>
            {adminView ? <AdminViewBanner viewing={data?.viewing ?? null} who={viewAs} /> : null}
            {overdue.length ? <OverdueBadge count={overdue.length} /> : null}
            <Hero
               payout={main.payout_amount}
               onFunding={main.pay_on_funding === true}
               big={sharkPdl ? inviteText(lang, 'heroBig', { n: sharkPdl.perFriend }) : undefined}
               sub={sharkPdl ? inviteText(lang, 'heroSub') : undefined}
            />
            <CodeCard
               main={main}
               others={others}
               unlocked={unlocked || !main.personal}
               onShare={() => setSharing(true)}
               pdl={sharkPdl ? { big: String(sharkPdl.perFriend), unit: inviteText(lang, 'stubUnit') } : null}
            />
            {isShark ? (
               <SharkFighterCard
                  stamps={stampData.stamps}
                  every={stampData.bonusEvery}
                  rewardUsd={main.payout_amount}
                  bonusUsd={stampData.bonusUsd}
                  bonusesEarned={stampData.bonusesEarned}
                  unlocked={unlocked}
                  pandesal={sharkPdl}
                  claim={sharkPdl ? <InvitePandesalClaim waiting={stampData.pandesalWaiting} /> : null}
               />
            ) : null}
            {adminView ? null : isShark ? (
               <HowToInvite
                  code={main.code}
                  link={shareLink}
                  rewardUsd={main.payout_amount}
                  onShare={() => setSharing(true)}
                  onCopy={copyInviteMessage}
                  pandesal={sharkPdl}
               />
            ) : (
               <HowItWorks
                  payout={main.payout_amount}
                  open={isAffiliateOnly || summary?.joined === 0}
                  onFunding={main.pay_on_funding === true}
               />
            )}
            {teamView ? null : <NeverTakeAPayment />}
            <PosterQr code={main.code} />
            {teamView ? <MoneyRow owed={shownOwed} pending={totals.pending} paid={shownPaid} paused={paused} /> : null}
            {summary ? <PartnerTotals summary={summary} paused={paused} pandesal={sharkPdl !== null} /> : null}
            {invoiceState && !isShark ? <MonthlyInvoice state={invoiceState} sample={sample} /> : null}
            {sent?.payments.length ? (
               <PaymentsSent
                  payments={sent.payments}
                  aheadLeft={summary ? summary.aheadLeft : teamView ? aheadLeft : 0}
                  payout={main.payout_amount}
               />
            ) : null}
            {overdue.length ? <OverdueFriends friends={overdue} /> : null}
            {dueSoon.length ? <DueSoonFriends friends={dueSoon} /> : null}
            {teamView ? (
               <Friends
                  referrals={referrals}
                  showCode={codes.length > 1}
                  payout={main.payout_amount}
                  unlocked={unlocked}
                  paused={paused}
                  onShare={() => setSharing(true)}
                  rowPandesal={rowPandesal}
               />
            ) : null}
            {summary ? (
               <PartnerLines
                  lines={summary.friends}
                  empty={
                     sharkPdl
                        ? inviteText(lang, 'friendsEmpty', { n: sharkPdl.perFriend })
                        : `Share your code to earn your first ${money(main.payout_amount)}`
                  }
                  voucherPhp={voucherPhp}
                  onVoucher={setVoucherFor}
                  onShare={() => setSharing(true)}
                  paidOnFunding={main.pay_on_funding === true}
               />
            ) : null}
            {teamView || summary ? (
               <Milestones repaid={summary ? summary.friends.filter((f) => f.n !== null).length : repaidFriends(referrals)} />
            ) : null}
            {adminView && data?.viewing?.id ? <AffiliatePayoutPanel userId={data.viewing.id} /> : null}
            {adminView ? null : <ClaimFriend claims={data?.claims ?? []} sample={sample} />}
         </div>

         {voucherFor && voucherPhp !== null ? (
            <VoucherClaimPopup
               voucher={{ reward: 'affiliate_payout', friendReferralId: voucherFor, amountPhp: voucherPhp }}
               isPreview={sample}
               onClose={() => {
                  setVoucherFor(null);
                  void queryClient.invalidateQueries({ queryKey: ['affiliate-dashboard'] });
               }}
            />
         ) : null}

         {sharing ? (
            <ShareSheet
               link={shareLink}
               text={isShark ? inviteShareLine(main.code, locale) : shareText}
               title={say(locale, 'shareTitle')}
               copyText={isShark ? inviteMessage(main.code, shareLink, locale) : `${shareText} ${shareLink}`}
               onClose={() => setSharing(false)}
               onCopied={() => {
                  setShareCopied(true);
                  window.setTimeout(() => setShareCopied(false), 1500);
               }}
            />
         ) : null}
         {shareCopied ? (
            <div className="fixed bottom-24 left-1/2 z-[95] -translate-x-1/2 rounded-full bg-[#2f2540] px-4 py-2 text-[14px] font-semibold text-white">
               Message copied
            </div>
         ) : null}
         {paidPopup ? <PaidPopup amount={paidPopup.amount} onClose={closePaidPopup} /> : null}
      </div>
   );
}

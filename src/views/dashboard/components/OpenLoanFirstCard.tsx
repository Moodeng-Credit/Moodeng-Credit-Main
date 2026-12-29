import type { ReactNode } from 'react';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import type { OpenLoanFirst } from '@/lib/openLoanFirst';
import { CONNECT_HIPPOS, ConnectHero } from '@/views/dashboard/components/connectKit';
import { GoldButton } from '@/views/indonesia/ui';

interface Copy {
   title: (loans: number) => string;
   partsDone: (done: number, of: number) => string;
   left: string;
   due: (day: string) => string;
   repay: string;
   close: string;
}

// Its own words in every language (data-i18n-skip): a month name inside a sentence has no page translation.
// FIL, ID, TH, VI: NEEDS A NATIVE SPEAKER CHECK.
const COPY: Record<LocaleCode, Copy> = {
   en: {
      title: (loans) => (loans > 1 ? 'Finish paying your loans first' : 'Finish paying this loan first'),
      partsDone: (done, of) => `${done} of ${of} payments done. Thank you!`,
      left: 'left to pay',
      due: (day) => `Due ${day}`,
      repay: 'Repay',
      close: 'Not now'
   },
   fil: {
      title: (loans) => (loans > 1 ? 'Bayaran muna ang mga loan mo' : 'Bayaran muna ang loan na ito'),
      partsDone: (done, of) => `Tapos na ang ${done} sa ${of} bayad. Salamat!`,
      left: 'na lang ang babayaran',
      due: (day) => `Due sa ${day}`,
      repay: 'Magbayad',
      close: 'Mamaya na'
   },
   id: {
      title: () => 'Lunasi dulu pinjamanmu',
      partsDone: (done, of) => `${done} dari ${of} pembayaran selesai. Terima kasih!`,
      left: 'lagi yang harus dibayar',
      due: (day) => `Jatuh tempo ${day}`,
      repay: 'Bayar',
      close: 'Nanti saja'
   },
   th: {
      title: () => 'ชำระเงินกู้นี้ให้ครบก่อน',
      partsDone: (done, of) => `ชำระแล้ว ${done} จาก ${of} งวด ขอบคุณ!`,
      left: 'ที่ยังต้องชำระ',
      due: (day) => `ครบกำหนด ${day}`,
      repay: 'ชำระเงิน',
      close: 'ไว้ทีหลัง'
   },
   vi: {
      title: () => 'Hãy trả hết khoản vay này trước',
      partsDone: (done, of) => `Đã trả ${done}/${of} lần. Cảm ơn bạn!`,
      left: 'còn phải trả',
      due: (day) => `Hạn trả ${day}`,
      repay: 'Trả nợ',
      close: 'Để sau'
   }
};

// Month names the way borrowers write them: English in Taglish.
const DATE_LOCALE: Record<LocaleCode, string> = { en: 'en-US', fil: 'en-US', id: 'id-ID', th: 'th-TH', vi: 'vi-VN' };
const dayText = (day: string, locale: LocaleCode) =>
   new Intl.DateTimeFormat(DATE_LOCALE[locale], { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
const usd = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

const NotNow = ({ label, onClose }: { label: string; onClose: () => void }) => (
   <button className="min-h-[44px] text-center text-[15px] font-bold text-[#7b6b8c] dark:text-[#b9abcc]" onClick={onClose} type="button">
      {label}
   </button>
);

/** One card on its own screen before the loan form: the old loan's offer or agreement, or a raise still to claim. */
export function OldLoanFirst({
   children,
   onClose,
   testId = 'old-loan-first',
   label
}: {
   children: ReactNode;
   /** "Not now". Null = no such button (the card's own button is the only way on). */
   onClose: (() => void) | null;
   testId?: string;
   /** Its name for a screen reader. */
   label?: string;
}) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   return (
      <div
         aria-label={label}
         aria-modal="true"
         className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page"
         data-testid={testId}
         role="dialog"
      >
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            {children}
            {onClose ? <NotNow label={(COPY[locale] ?? COPY.en).close} onClose={onClose} /> : null}
         </div>
      </div>
   );
}

/**
 * Shown instead of the loan request form when funded loans use the whole limit: what is still to pay and when. Before
 * this the form opened on "Current Limit: $0" and a borrower who had just made the first of two payments was lost
 * (2026-12-18). It never says what they can borrow afterwards.
 */
export default function OpenLoanFirstCard({
   open,
   offer,
   onRepay,
   onClose
}: {
   open: OpenLoanFirst;
   /** We offered to close this loan (src/lib/oldLoanPlan.ts): that card stands here instead of "finish paying". */
   offer?: ReactNode;
   onRepay: () => void;
   onClose: () => void;
}) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const copy = COPY[locale] ?? COPY.en;
   const [only] = open.payments;
   const notNow = <NotNow label={copy.close} onClose={onClose} />;
   if (offer) return <OldLoanFirst onClose={onClose}>{offer}</OldLoanFirst>;
   return (
      <div
         aria-label={copy.title(open.loanCount)}
         aria-modal="true"
         className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page"
         data-i18n-skip
         data-testid="open-loan-first"
         role="dialog"
      >
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <ConnectHero
                  image={CONNECT_HIPPOS.waiting}
                  subtitle={open.partsDone ? copy.partsDone(open.partsDone.done, open.partsDone.of) : undefined}
                  title={copy.title(open.loanCount)}
               />
               <div className="flex flex-col items-center gap-1 text-center text-[#3b2f4a] dark:text-[#f5f0ff]">
                  <p className="text-[44px] font-extrabold leading-[48px] tracking-[-0.02em]">{usd(open.left)}</p>
                  <p className="text-[16px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">{copy.left}</p>
                  {open.payments.length === 1 ? <p className="mt-1 text-[18px] font-bold">{copy.due(dayText(only.due, locale))}</p> : null}
               </div>
               {open.payments.length > 1 ? (
                  <ul className="flex flex-col gap-2">
                     {open.payments.map((payment) => (
                        <li
                           className="flex items-center justify-between rounded-[14px] bg-[#f8f1ff] px-4 py-3 text-[16px] font-bold text-[#3b2f4a] dark:bg-[#211735] dark:text-[#f5f0ff]"
                           key={`${payment.loanId}-${payment.due}`}
                        >
                           <span>{usd(payment.amount)}</span>
                           <span className="font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">
                              {copy.due(dayText(payment.due, locale))}
                           </span>
                        </li>
                     ))}
                  </ul>
               ) : null}
               <GoldButton onClick={onRepay}>{copy.repay}</GoldButton>
               {notNow}
            </div>
         </div>
      </div>
   );
}

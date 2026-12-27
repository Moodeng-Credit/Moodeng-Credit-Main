import { useState } from 'react';

import clsx from 'clsx';
import { Share2 } from 'lucide-react';

import { money, PURPLE_GRADIENT, shortDay } from '@/app/affiliate/format';
import { useLocalization } from '@/i18n';
import type { LocaleCode } from '@/i18n/translations';
import type { PartnerLine, PartnerSummary } from '@/lib/affiliateDashboard';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';

/*
 * What a partner or an inviter sees about the friends they brought: money and counts, never a person. No name, no
 * loan, no due date, and nothing that moves between paydays (it would tell who just repaid). Everything here comes
 * from PartnerSummary; do not add a field about a friend.
 */

// Lines with a date inside: the page translator swaps whole pieces of text, so these are written in every language.
// FIL: native check
const SAY: Record<LocaleCode, { coming: string; updated: string }> = {
   en: { coming: 'Coming {date}', updated: 'Updated {date}. Next update {next}.' },
   fil: { coming: 'Darating sa {date}', updated: 'Na-update noong {date}. Susunod na update: {next}.' },
   id: { coming: 'Akan dibayar {date}', updated: 'Diperbarui {date}. Pembaruan berikutnya {next}.' },
   th: { coming: 'จะจ่ายวันที่ {date}', updated: 'อัปเดตเมื่อ {date} อัปเดตครั้งต่อไป {next}' },
   vi: { coming: 'Sẽ trả vào {date}', updated: 'Cập nhật {date}. Lần cập nhật tiếp theo: {next}.' }
};

const say = (locale: LocaleCode, key: 'coming' | 'updated', vars: Record<string, string>): string =>
   (SAY[locale] ?? SAY.en)[key].replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

const TITLE = 'text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]';
const SMALL = 'text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]';

/** Repayments go through the app only. Shown to everyone who has a code. */
export function NeverTakeAPayment() {
   return (
      <p className="mt-4 rounded-[14px] border border-[#f1d58a] bg-[#fff8e1] px-4 py-3 text-[14px] font-semibold leading-5 text-[#6b4a00] dark:border-[#5a4818] dark:bg-[#2a2210] dark:text-[#ffe27a]">
         ⚠️ Never take a friend’s payment. They pay only in their own account at moodeng.app.
      </p>
   );
}

export function PartnerTotals({ summary, paused, pandesal }: { summary: PartnerSummary; paused: boolean; pandesal: boolean }) {
   const { locale } = useLocalization();
   // Pandesal instead of money: no row of $0 (unless they earned money before the switch).
   const onlyPandesal = pandesal && summary.earned === 0 && summary.paid === 0;
   const cells: Array<{ label: string; value: string; tone: 'gold' | 'purple' | 'gray' }> = [
      { label: 'Friends joined', value: String(summary.joined), tone: summary.joined > 0 ? 'purple' : 'gray' },
      ...(onlyPandesal
         ? [
              {
                 label: 'Pandesal earned',
                 value: String(summary.pandesal),
                 tone: summary.pandesal > 0 ? ('purple' as const) : ('gray' as const)
              }
           ]
         : [
              { label: 'Earned', value: money(summary.earned), tone: summary.earned > 0 ? ('purple' as const) : ('gray' as const) },
              { label: 'Paid to you', value: money(summary.paid), tone: summary.paid > 0 ? ('purple' as const) : ('gray' as const) },
              {
                 label: say(locale, 'coming', { date: shortDay(summary.nextPayday, locale) }),
                 value: money(summary.coming),
                 tone: summary.coming > 0 ? ('gold' as const) : ('gray' as const)
              }
           ])
   ];
   return (
      <section className="mt-6" aria-label="Your totals" data-testid="partner-totals">
         <h2 className={TITLE}>{onlyPandesal ? 'Your Pandesal' : 'Your Money'}</h2>
         <div className="mt-3 grid grid-cols-2 overflow-hidden rounded-[14px] bg-dv2-card">
            {cells.map((c, i) => (
               <div
                  key={c.label}
                  className={clsx('px-4 py-3.5 border-[#ece9f1] dark:border-[#2c2439]', i % 2 === 1 && 'border-l', i > 1 && 'border-t')}
               >
                  <p
                     className={clsx(
                        'text-[26px] font-bold leading-8',
                        c.tone === 'gold' ? 'text-[#e39b12]' : c.tone === 'purple' ? 'text-[#6b55f7] dark:text-[#b3a6ff]' : 'text-[#8f819e]'
                     )}
                  >
                     {c.value}
                  </p>
                  <p className="text-[13px] font-medium leading-4 text-[#7b6b8c] dark:text-[#cfc4dd]">{c.label}</p>
               </div>
            ))}
         </div>
         <p className={clsx('mt-2 px-1', SMALL)}>
            {say(locale, 'updated', { date: shortDay(summary.asOf, locale), next: shortDay(summary.nextUpdate, locale) })}
         </p>
         {paused ? (
            <p className="mt-2 rounded-[10px] bg-[#fff3c4] px-3 py-2 text-[14px] font-semibold leading-[18px] text-[#7a4d00] dark:bg-[#3b3216] dark:text-[#ffd27a]">
               Repay your loan first. Your money waits for you.
            </p>
         ) : null}
      </section>
   );
}

const PILL: Record<PartnerLine['status'], { text: string; className: string }> = {
   paid: { text: 'Paid', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
   claimed: { text: 'Claimed', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
   voucher: { text: 'Food voucher', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
   coming: { text: 'Coming', className: 'bg-[#f6b73c] text-[#5a3b00]' },
   waiting: { text: 'Not claimed', className: 'bg-[#f6b73c] text-[#5a3b00]' }
};

/** "ID 3F9A2C1B", or "Bonus". Never a name, not even a first name: whoever invited them knows who it is. */
export function RewardName({ n, tx }: { n?: number | null; tx?: string | null }) {
   if (!n) return 'Bonus';
   return tx ? <span data-i18n-skip>{`ID ${tx}`}</span> : `Friend ${n}`;
}

/** Rows shown before "Show all". */
const FIRST_ROWS = 8;

export function PartnerLines({
   lines,
   empty,
   voucherPhp,
   onVoucher,
   onShare,
   paidOnFunding = false
}: {
   lines: PartnerLine[];
   /** "Share your code to earn your first $5" */
   empty: string;
   voucherPhp: number | null;
   onVoucher: (friendReferralId: string) => void;
   onShare: () => void;
   /** A code that pays when the friend is funded: when they repay doesn't matter. */
   paidOnFunding?: boolean;
}) {
   const [all, setAll] = useState(false);
   const shown = all ? lines : lines.slice(0, FIRST_ROWS);
   return (
      <section className="mt-6" aria-label="What you earned" data-testid="partner-lines">
         <h2 className={TITLE}>What you earned</h2>
         {paidOnFunding ? null : (
            <p className="mt-1 text-[13px] font-medium leading-4 text-orange-700 dark:text-orange-300">
               ⏱ Repaid counts only in the last 2 weeks before it’s due. Paying earlier doesn’t count.
            </p>
         )}
         {lines.length ? (
            <>
               <ul className="mt-3 overflow-hidden rounded-[14px] bg-dv2-card">
                  {shown.map((line, i) => (
                     <li
                        key={line.n ?? `bonus-${i}`}
                        className={clsx('px-4 py-3', i > 0 && 'border-t border-[#ece9f1] dark:border-[#2c2439]')}
                     >
                        <div className="flex items-center justify-between gap-3">
                           <p className="whitespace-nowrap text-[16px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">
                              <RewardName n={line.n} tx={line.tx} />
                           </p>
                           <div className="flex shrink-0 items-center gap-2.5">
                              <span className="text-[16px] font-bold text-[#6b55f7] dark:text-[#b3a6ff]">
                                 {line.unit === 'pandesal' ? `${line.amount} Pandesal` : money(line.amount)}
                              </span>
                              <span className={clsx('rounded-full px-2.5 py-0.5 text-[12px] font-semibold', PILL[line.status].className)}>
                                 {PILL[line.status].text}
                              </span>
                           </div>
                        </div>
                        {voucherPhp !== null && line.ref ? (
                           <button
                              type="button"
                              onClick={() => onVoucher(line.ref as string)}
                              className="mt-1.5 text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b3a6ff]"
                           >
                              {`Take a ₱${voucherPhp} food voucher instead`}
                           </button>
                        ) : null}
                     </li>
                  ))}
               </ul>
               {lines.length > FIRST_ROWS && !all ? (
                  <button
                     type="button"
                     onClick={() => setAll(true)}
                     className="mx-auto mt-3 block min-h-[44px] px-4 text-[15px] font-semibold text-[#6b55f7] dark:text-[#b3a6ff]"
                  >
                     {`Show all ${lines.length}`}
                  </button>
               ) : null}
            </>
         ) : (
            <div className="mt-3 flex flex-col items-center rounded-[14px] bg-dv2-card px-5 py-6 text-center">
               <img src={DASHBOARD_V2_ASSETS.emptyMoodeng} alt="" className="h-[110px] w-auto" />
               <p className="mt-3 text-[17px] font-semibold text-[#594d65] dark:text-[#e6def2]">{empty}</p>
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
         <p className={clsx('mt-2 px-1', SMALL)}>🔒 We don’t show names or loans. It keeps your friends safe from scams.</p>
      </section>
   );
}

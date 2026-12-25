import { useQuery } from '@tanstack/react-query';

import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { limitNoticeQuery } from '@/lib/ladderGate';
import EarlyRepayPlayCard from '@/views/dashboard-v2/components/EarlyRepayPlayCard';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';

// "Your limit stays at $X" (George, 2026-11-18): for borrowers whose limit didn't go up because they
// repaid too early (in the loan's first half since 2026-11-27; within 48 hours before), or whose limit
// the team reset for it. Says why, and gives
// one button to talk to us on Messenger, plus a link to add proof of income.
// Who sees it: public.my_limit_notice() (migration 20261118190000).
//
// Since 2026-11-30 the same answer also carries "late" / "late_since": their last full-limit loan was paid
// after its due day, so the limit did not grow this time. That is its own short notice (no Messenger button:
// there is nothing to discuss, only "pay on time next time"). Like the first one it is not closed by a tap:
// the server stops sending it (30 days after that repayment, or as soon as the limit grows).

// Since 2026-12-02 (owner: "repaid super early = no raise, play games to grow"): the "stays" notice is the
// "Repaid early 🎉 ... Play now" card (EarlyRepayPlayCard), no longer "talk to us on Messenger". The old copy stays
// below (COPY) for the team-reset case wording, unused by the borrower card.

// Since 2026-12-01 (spec 6w, gate open only) also "grace" / "grace_since": their latest repayment was late but
// within 48 hours after the end of the due day, so the limit grew by HALF the usual step (or saved a half).
// The server leaves such a loan out of "late" (it did grow). An older server never sends "grace".
export type LimitNotice = {
   show: boolean;
   limit?: number;
   since?: string | null;
   late?: boolean;
   late_since?: string | null;
   grace?: boolean;
   grace_since?: string | null;
};

/**
 * Which notice to show (pure, for tests): 'late', 'grace', 'stays' (repaid too early / reset), or null. Only
 * strictly true counts. When the server says more than one, the one about the LATEST repayment wins (it is
 * the news); when the times can't be compared, late first, then grace (the ones they can still act on next
 * time), then stays.
 */
export const limitNoticeKind = (notice: LimitNotice | null | undefined): 'late' | 'grace' | 'stays' | null => {
   if (!notice || typeof notice !== 'object') return null;
   const at = (value: unknown) => (typeof value === 'string' ? Date.parse(value.replace(/(\.\d{3})\d+/, '$1')) : Number.NaN);
   // In priority order (used when the times can't be compared).
   const shown = (
      [
         ['late', notice.late === true, at(notice.late_since)],
         ['grace', notice.grace === true, at(notice.grace_since)],
         ['stays', notice.show === true, at(notice.since)]
      ] as const
   ).filter(([, on]) => on);
   if (shown.length === 0) return null;
   if (shown.length === 1 || shown.some(([, , time]) => !Number.isFinite(time))) return shown[0][0];
   return shown.reduce((best, next) => (next[2] > best[2] ? next : best))[0];
};

export const LIMIT_GRACE_COPY: Record<DashboardV2Language, { title: string; body: string }> = {
   en: {
      title: 'You paid a little late, so your Moodeng grew half as much this time.',
      body: 'Pay on time next time and it can grow more.'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      title: 'Medyo late ang bayad mo, kaya kalahati lang ang inilaki ng Moodeng mo ngayon.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      body: 'Magbayad on time sa susunod para mas lumaki pa ito.'
   }
};

export const LIMIT_LATE_COPY: Record<DashboardV2Language, { title: string; body: string }> = {
   en: {
      title: 'Paid late, so your limit did not grow this time.',
      body: 'Pay on time next time and it can grow.'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      title: 'Late ang bayad, kaya hindi lumaki ang limit mo ngayon.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      body: 'Magbayad on time sa susunod at puwede itong lumaki.'
   }
};

const PAGE_ID = '61589106561061';

const COPY: Record<DashboardV2Language, { title: (limit: number) => string; body: string; ask: string; button: string; docs: string }> = {
   en: {
      title: (limit) => `Your limit stays at $${limit}`,
      body: 'That loan was paid back too early to count. Next time, borrow your full limit and pay between the dates on your home screen.',
      ask: 'Want to talk about it, or show us more about your income?',
      button: 'Message us on Messenger',
      docs: 'Add proof of income'
   },
   fil: {
      title: (limit) => `Mananatili sa $${limit} ang limit mo`,
      body: 'Masyadong maaga nabayaran ang loan na iyon kaya hindi ito nabilang. Sa susunod, hiramin ang buong limit mo at magbayad sa mga petsang nasa home screen mo.',
      ask: 'Gusto mo bang pag-usapan ito, o may ipapakita ka pa tungkol sa kita mo?',
      button: 'Mag-message sa Messenger',
      docs: 'Magdagdag ng proof of income'
   }
};

const messengerLink = () => {
   // Android Chrome can't open m.me links; messenger.com/t works everywhere.
   const isAndroid = detectInAppBrowser().os === 'android';
   return isAndroid ? `https://www.messenger.com/t/${PAGE_ID}` : `https://m.me/${PAGE_ID}?ref=limit_stays`;
};

export default function LimitStaysCard({
   language,
   preview,
   previewLate,
   previewGrace,
   hideStays = false
}: {
   language: DashboardV2Language;
   preview?: boolean;
   /** Preview pages only: show the "paid late" notice instead. */
   previewLate?: boolean;
   /** Preview pages only: show the "paid a little late, grew half as much" notice instead. */
   previewGrace?: boolean;
   /** +$1 rule on (spec design-plus-one §3): "Repaid early … doesn't jump yet" no longer true; late / grace notices stay. */
   hideStays?: boolean;
}) {
   // The same read src/lib/ladderGate.ts judges the ladder gate from (one call, one cache entry).
   const { data } = useQuery(limitNoticeQuery(!preview));
   const notice: LimitNotice | undefined = preview
      ? previewGrace
         ? { show: false, late: false, grace: true }
         : previewLate
           ? { show: false, late: true }
           : { show: true, limit: 15 }
      : data;
   const kind = limitNoticeKind(notice);
   if (!kind || !notice) return null;
   if (hideStays && kind !== 'late' && kind !== 'grace') return null;
   if (kind === 'late' || kind === 'grace') {
      const late =
         kind === 'grace' ? (LIMIT_GRACE_COPY[language] ?? LIMIT_GRACE_COPY.en) : (LIMIT_LATE_COPY[language] ?? LIMIT_LATE_COPY.en);
      return (
         <section
            className="mx-5 flex flex-col gap-2 rounded-[20px] border border-[#f1d58a] bg-[#fff8e1] px-4 py-4 dark:border-[#5a4818] dark:bg-[#2a2210]"
            aria-label="Your limit"
            data-testid={kind === 'grace' ? 'limit-grace-notice' : 'limit-late-notice'}
         >
            <p className="text-[18px] font-black leading-6 text-[#6b4a00] dark:text-[#ffe27a]">{late.title}</p>
            <p className="text-[14px] leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">{late.body}</p>
         </section>
      );
   }
   // Repaid too early to grow (or the team reset it for that): the play-to-grow card (2026-12-02).
   if (kind === 'stays')
      return (
         <EarlyRepayPlayCard
            className="mx-5"
            language={language}
            enabled={!preview}
            preview={preview ? { quest: null, bump: null } : undefined}
         />
      );
   const copy = COPY[language] ?? COPY.en;

   return (
      <section
         className="mx-5 flex flex-col gap-3 rounded-[20px] border border-[#f1d58a] bg-[#fff8e1] px-4 py-4 dark:border-[#5a4818] dark:bg-[#2a2210]"
         aria-label="Your limit"
      >
         <p className="text-[18px] font-black leading-6 text-[#6b4a00] dark:text-[#ffe27a]">{copy.title(notice.limit ?? 15)}</p>
         <p className="text-[14px] leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">{copy.body}</p>
         <p className="text-[14px] font-bold leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">{copy.ask}</p>
         <a
            className="flex h-[42px] w-full items-center justify-center rounded-full bg-[#ffce1b] text-[15px] font-bold text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)]"
            href={messengerLink()}
            rel="noreferrer"
            target="_blank"
         >
            {copy.button}
         </a>
         <a className="text-center text-[14px] font-semibold text-[#7a5d10] underline dark:text-[#ffe27a]" href="/documents">
            {copy.docs}
         </a>
      </section>
   );
}

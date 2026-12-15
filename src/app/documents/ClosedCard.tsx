import { useNavigate } from 'react-router-dom';

import type { ClosedAccount } from '@/app/documents/closedAccount';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';
import { GoldButton } from '@/views/indonesia/ui';

import { CLOSED_WORDS } from '../../../supabase/functions/_shared/closedWords';

/**
 * Shown instead of everything else on the page when we can't lend to them: a thank-you, the answer, and a clear
 * end. No upload, no "we'll reply by", no question. Still owing: the one thing left to do is repay.
 */
export function ClosedCard({ closed }: { closed: ClosedAccount }) {
   const navigate = useNavigate();
   const retryMs = closed.retryAt ? Date.parse(closed.retryAt) : NaN;
   const retryDay = Number.isNaN(retryMs) ? null : new Date(retryMs).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
   const words = CLOSED_WORDS[closed.kind];
   const owing = closed.kind === 'owing';
   // Closed only for now: the day they can ask again, and no final-sounding words.
   const title = retryDay ? "We can't offer you a loan yet" : words.title;
   const lines = retryDay
      ? [
           `You can ask again from ${retryDay}.`,
           owing ? 'Please repay your current loan by its due date.' : "You don't need to send anything until then."
        ]
      : words.lines;
   return (
      <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card" data-testid="closed-card">
         <ConnectHero image={CONNECT_HIPPOS.missed} title={title} subtitle={lines[0]} />
         <p className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-center text-[16px] leading-[22px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
            {lines[1]}
         </p>
         {owing ? (
            <GoldButton onClick={() => navigate('/repay')}>Repay my loan</GoldButton>
         ) : (
            <PrimaryButton onClick={() => navigate('/dashboard')}>Back to dashboard</PrimaryButton>
         )}
      </div>
   );
}

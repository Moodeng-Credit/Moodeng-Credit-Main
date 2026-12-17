import { useNavigate } from 'react-router-dom';

import { type ClosedAccount, closedText } from '@/app/documents/closedAccount';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';
import { GoldButton } from '@/views/indonesia/ui';

/**
 * Shown instead of everything else on the page when we can't lend to them: a thank-you, the answer, and a clear
 * end. No upload, no "we'll reply by", no question. Still owing: the one thing left to do is repay.
 */
export function ClosedCard({ closed }: { closed: ClosedAccount }) {
   const navigate = useNavigate();
   const { title, answer, next, owing } = closedText(closed);
   return (
      <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card" data-testid="closed-card">
         <ConnectHero image={CONNECT_HIPPOS.missed} title={title} subtitle={answer} />
         <p className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-center text-[16px] leading-[22px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
            {next}
         </p>
         {owing ? (
            <GoldButton onClick={() => navigate('/repay')}>Repay my loan</GoldButton>
         ) : (
            <PrimaryButton onClick={() => navigate('/dashboard')}>Back to dashboard</PrimaryButton>
         )}
      </div>
   );
}

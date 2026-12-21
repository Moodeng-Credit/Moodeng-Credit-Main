import { useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { useLocalization } from '@/i18n';
import type { MyInterestRefunds } from '@/lib/friendReferrals';
import { PANDESAL_KEYS, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { inviteLang, inviteText } from '@/views/referral/inviteRewardCopy';

// Pandesal mode (invite_reward = pandesal): "Claim N Pandesal" for every invite reward waiting (a friend who paid
// on time, a full card), with the existing public.claim_pandesal(id), one id after the other. The card's one
// purple button. Nothing waiting = nothing rendered.

const PRIMARY_GRADIENT = 'linear-gradient(77.66deg, #9584ff 0.5%, #6b55f7 98.16%)';

export default function InvitePandesalClaim({ waiting }: { waiting: MyInterestRefunds['pandesalWaiting'] }) {
   const { locale } = useLocalization();
   const lang = inviteLang(locale);
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const once = useOnce();
   const [claimed, setClaimed] = useState<number | null>(null);
   const [line, setLine] = useState<'notNow' | 'failed' | null>(null);
   const total = waiting.reduce((sum, w) => sum + w.amount, 0);

   if (claimed !== null) {
      return (
         <p className="mt-3 text-[16px] font-bold text-[#3c8248]" role="status" data-testid="invite-pandesal-claimed">
            {inviteText(lang, 'claimed', { n: claimed })}
         </p>
      );
   }
   if (!(total > 0)) return null;

   const onClaim = () =>
      void once.run(async () => {
         setLine(null);
         let got = 0;
         for (const w of waiting) {
            const r = await api.claimPandesal(w.id);
            if (!r.ok) {
               setLine(r.reason === 'not_now' || r.reason === 'overdue' ? 'notNow' : 'failed');
               break;
            }
            got += r.claimed || 0;
         }
         if (got > 0) setClaimed(got);
         void queryClient.invalidateQueries({ queryKey: ['friend-referrals'] });
         void queryClient.invalidateQueries({ queryKey: ['affiliate-dashboard'] });
         void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
      });

   return (
      <>
         <button
            type="button"
            disabled={once.busy}
            onClick={onClaim}
            className="mt-4 flex h-[52px] w-full items-center justify-center rounded-[35px] text-[18px] font-semibold text-white active:scale-[0.99] disabled:opacity-60"
            style={{ backgroundImage: PRIMARY_GRADIENT }}
            data-testid="invite-pandesal-claim"
         >
            {once.busy ? inviteText(lang, 'claiming') : inviteText(lang, 'claim', { n: total })}
         </button>
         {line ? <p className="mt-2 text-[13px] font-semibold text-[#7a6fa3]">{inviteText(lang, line)}</p> : null}
      </>
   );
}

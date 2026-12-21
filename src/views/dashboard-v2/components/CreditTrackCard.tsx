import { useState } from 'react';

import { ladderCardView } from '@/lib/ladderWording';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';

// "Your next limits" (2026-11-22, reworded 2026-11-29). The wording follows the real growth rule
// (src/lib/ladderWording.ts), not the old October "track" date: only legacy joiners (before 2026-09-01,
// the same isLegacyJoiner the step function uses) see a row of next limits, because only their steps are
// fixed ($20 → $40 → $60). Everyone else, September joiners included, grows by their own rule and sees
// their next limit on the Dashboard, so no card. The copy never says they joined early or that anyone else
// has other rules. One "Got it" hides it until their limit changes. Not mounted anywhere at the moment.
// Preview: pass `preview` for a sample at $20.

const seenKey = (userId: string, limit: number) => `credit-track-card:${userId}:legacy:${limit}`;

const readSeen = (key: string) => {
   try {
      return window.localStorage.getItem(key) === '1';
   } catch {
      return false;
   }
};

export default function CreditTrackCard({
   language,
   userId,
   joinedAt,
   limit,
   preview
}: {
   language: DashboardV2Language;
   userId: string;
   joinedAt?: string | null;
   /** The effective limit (0 when unverified). */
   limit: number;
   /** Sample card on preview hosts (a legacy borrower at $20). */
   preview?: boolean;
}) {
   const shownLimit = preview ? 20 : limit;
   const joined = preview ? '2026-08-01T00:00:00+07:00' : joinedAt;
   const key = seenKey(userId || 'preview', shownLimit);
   const [dismissed, setDismissed] = useState(false);
   const view = ladderCardView(joined, shownLimit, language === 'fil' ? 'fil' : 'en');
   if (!view || dismissed || (!preview && readSeen(key))) return null;

   const dismiss = () => {
      setDismissed(true);
      try {
         window.localStorage.setItem(key, '1');
      } catch {
         // Storage blocked: it shows again next visit.
      }
   };

   return (
      <section
         className="mx-5 flex flex-col gap-3 rounded-[20px] border border-[#e3dcfb] bg-white px-4 py-4 dark:border-[#40354f] dark:bg-[#1f1830]"
         aria-label={view.title}
         data-testid="credit-track-card"
      >
         <p className="text-[18px] font-black leading-6 text-[#2a1453] dark:text-[#efe9ff]">{view.title}</p>
         <div className="flex items-center gap-2">
            {view.steps.map((amount, i) => (
               <span key={amount} className="flex items-center gap-2">
                  {i > 0 ? <span className="text-[16px] font-bold text-[#8a7fb0]">→</span> : null}
                  <span
                     className={`rounded-full px-3 py-1 text-[16px] font-black ${
                        i === 0
                           ? 'bg-[#efeaff] text-[#3e0a88] dark:bg-[#2a1740] dark:text-[#f8f4ff]'
                           : 'border border-[#e3dcfb] bg-white text-[#3e0a88] dark:border-[#40354f] dark:bg-[#1f1830] dark:text-[#efe9ff]'
                     }`}
                  >
                     ${amount}
                  </span>
               </span>
            ))}
         </div>
         <p className="text-[14px] leading-[20px] text-[#5c5670] dark:text-[#cfc6e6]">{view.body}</p>
         <button
            type="button"
            className="flex h-[42px] w-full items-center justify-center rounded-full bg-[#6b55f7] text-[15px] font-bold text-white"
            onClick={dismiss}
         >
            {view.button}
         </button>
      </section>
   );
}

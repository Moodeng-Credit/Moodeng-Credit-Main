import { useQuery } from '@tanstack/react-query';
import posthog from 'posthog-js';
import { useNavigate } from 'react-router-dom';

import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { limitNoticeQuery } from '@/lib/ladderGate';
import { type LimitWhyAnswer, limitWhyView, parseLimitWhy } from '@/lib/limitWhy';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { limitNoticeKind } from '@/views/dashboard-v2/components/LimitStaysCard';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';
import { usePlayEntry } from '@/views/pandesal/entry';

// "Why didn't my limit go up?" (George, 2026-12-03). One home-screen card that answers it outright: the reason as
// the heading, the next step in one line, Moodeng acting it out on the right (like "Your next loan"), and one
// button only when there is something to do. No pop-up: the first version hid one sentence behind a pill and a
// modal. The reason is about THEIR latest repayment (public.my_limit_why). Hidden while the "paid late / repaid
// early" notice (LimitStaysCard) shows, since that card already says why. Previews: ?why=top|team_top|small|check.

const PAGE_ID = '61589106561061';

export const LIMIT_WHY_QUERY_KEY = ['my-limit-why'] as const;

const messengerLink = () =>
   detectInAppBrowser().os === 'android' ? `https://www.messenger.com/t/${PAGE_ID}` : `https://m.me/${PAGE_ID}?ref=limit_why`;

const fetchLimitWhy = async (): Promise<LimitWhyAnswer | null> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_limit_why');
   if (error) return null;
   return parseLimitWhy(data);
};

export default function LimitWhyCard({
   language,
   className = '',
   preview,
   previewCanPlay = false
}: {
   language: DashboardV2Language;
   className?: string;
   /** Sample screens: the answer to show (no reads at all). */
   preview?: LimitWhyAnswer | null;
   previewCanPlay?: boolean;
}) {
   const real = preview === undefined;
   const navigate = useNavigate();
   const { data } = useQuery({ queryKey: LIMIT_WHY_QUERY_KEY, queryFn: fetchLimitWhy, enabled: real, staleTime: 5 * 60_000 });
   const { data: notice, isSuccess: noticeKnown } = useQuery(limitNoticeQuery(real));
   const answer = real ? (data ?? null) : preview;
   // "Borrowed less than your limit": today's games can still add a little, so offer them when they're open.
   const play = usePlayEntry(real && answer?.reason === 'small');
   // Wait for the notice read so the card never flashes in and out next to the one that already explains it.
   if (!answer || (real && (!noticeKnown || limitNoticeKind(notice) !== null))) return null;

   const view = limitWhyView(answer, language, real ? Boolean(play) : previewCanPlay);
   const onTap = () => {
      if (!view.button) return;
      if (real) posthog.capture('limit_why_action', { reason: view.reason, action: view.button.action });
      if (view.button.action === 'documents') navigate('/documents');
      if (view.button.action === 'messenger') window.open(messengerLink(), '_blank', 'noreferrer');
      if (view.button.action === 'play' && play) navigate(play.to);
   };

   return (
      <section
         className={`relative flex items-end gap-2 overflow-hidden rounded-[20px] bg-white py-4 pl-4 pr-2 shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
         aria-labelledby="limit-why-title"
         data-testid="limit-why-card"
      >
         <div className="flex min-w-0 flex-1 flex-col self-center">
            <h2 id="limit-why-title" className="text-balance text-[18px] font-semibold leading-6 text-[#040033] dark:text-[#f5f0ff]">
               {view.title}
            </h2>
            <p className="mt-1 text-pretty text-[14px] leading-5 text-[#70617f] dark:text-[#cfc6e0]">{view.body}</p>
            {view.button ? (
               <button
                  type="button"
                  onClick={onTap}
                  className="mt-3 h-10 self-start rounded-full bg-[#6b55f7] px-4 text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 ease-out hover:bg-[#5b45e6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7] active:scale-[0.97]"
                  data-testid="limit-why-action"
               >
                  {view.button.label}
               </button>
            ) : null}
         </div>
         <img
            src={view.art}
            alt=""
            aria-hidden="true"
            className="-mb-2 h-[104px] w-auto max-w-[112px] shrink-0 object-contain object-bottom drop-shadow-[0_4px_6px_rgba(44,19,82,0.14)]"
            draggable={false}
         />
      </section>
   );
}

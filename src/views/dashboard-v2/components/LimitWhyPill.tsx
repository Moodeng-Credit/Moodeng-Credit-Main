import { useEffect, useState } from 'react';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight, HelpCircle } from 'lucide-react';
import posthog from 'posthog-js';
import { useNavigate } from 'react-router-dom';

import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { limitNoticeQuery } from '@/lib/ladderGate';
import { type LimitWhyAnswer, limitWhyView, parseLimitWhy } from '@/lib/limitWhy';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { limitNoticeKind } from '@/views/dashboard-v2/components/LimitStaysCard';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';

// "Why didn't my limit go up?" (George, 2026-12-03): a small pill near the top of the home screen. Tapping it
// opens one pop-up with Moodeng art, the reason for THEIR latest repayment (public.my_limit_why) and one button.
// Hidden while the "paid late / repaid early" notice (LimitStaysCard) shows: that card already says why.
// Same pop-up look as the dashboard's other ones (FastRepayNotice). Previews: ?why=top|team_top|small|check.

const PAGE_ID = '61589106561061';
const PRIMARY_GRADIENT = 'linear-gradient(77.66deg, #9584ff 0.5%, #6b55f7 98.16%)';

export const LIMIT_WHY_QUERY_KEY = ['my-limit-why'] as const;

const messengerLink = () =>
   detectInAppBrowser().os === 'android' ? `https://www.messenger.com/t/${PAGE_ID}` : `https://m.me/${PAGE_ID}?ref=limit_why`;

const fetchLimitWhy = async (): Promise<LimitWhyAnswer | null> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_limit_why');
   if (error) return null;
   return parseLimitWhy(data);
};

export default function LimitWhyPill({
   language,
   className = '',
   preview
}: {
   language: DashboardV2Language;
   className?: string;
   /** Sample screens: the answer to show (no reads at all). */
   preview?: LimitWhyAnswer | null;
}) {
   const real = preview === undefined;
   const navigate = useNavigate();
   const [open, setOpen] = useState(false);
   const { data } = useQuery({ queryKey: LIMIT_WHY_QUERY_KEY, queryFn: fetchLimitWhy, enabled: real, staleTime: 5 * 60_000 });
   const { data: notice, isSuccess: noticeKnown } = useQuery(limitNoticeQuery(real));
   const answer = real ? (data ?? null) : preview;
   // Wait for the notice read so the pill never flashes in and out next to the card that already explains it.
   const hidden = !answer || (real && (!noticeKnown || limitNoticeKind(notice) !== null));

   useEffect(() => {
      if (!open) return;
      const onKey = (event: KeyboardEvent) => {
         if (event.key === 'Escape') setOpen(false);
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
   }, [open]);

   if (hidden || !answer) return null;
   const view = limitWhyView(answer, language);

   const onOpen = () => {
      setOpen(true);
      if (real) posthog.capture('limit_why_opened', { reason: view.reason });
   };
   const onAction = () => {
      if (real) posthog.capture('limit_why_action', { reason: view.reason, action: view.action });
      setOpen(false);
      if (view.action === 'documents') navigate('/documents');
      if (view.action === 'messenger') window.open(messengerLink(), '_blank', 'noreferrer');
   };

   return (
      <>
         <div className={`flex justify-center ${className}`}>
            <button
               type="button"
               onClick={onOpen}
               className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd4ff] bg-[#f3efff] pl-2.5 pr-2 text-[14px] font-bold text-[#5a45e0] shadow-[0_1px_2px_rgba(60,40,140,0.08)] active:scale-[0.98] dark:border-[#3b2f63] dark:bg-[#231b3a] dark:text-[#c9bcff]"
               data-testid="limit-why-pill"
            >
               <HelpCircle aria-hidden="true" className="size-[18px]" strokeWidth={2.4} />
               {view.pill}
               <ChevronRight aria-hidden="true" className="size-4 opacity-70" strokeWidth={2.6} />
            </button>
         </div>
         {open ? (
            <div
               className="fixed inset-0 z-[80] flex overflow-y-auto overscroll-contain bg-[#140e22]/85 px-5 py-6 backdrop-blur-[3px]"
               role="dialog"
               aria-modal="true"
               aria-labelledby="limit-why-title"
               data-testid="limit-why-sheet"
               onClick={(event) => {
                  if (event.target === event.currentTarget) setOpen(false);
               }}
            >
               <div className="m-auto flex w-full max-w-[400px] flex-col items-center">
                  <div className="connect-stat-in w-full overflow-hidden rounded-[26px] bg-gradient-to-b from-[#f3ecff] via-white via-40% to-white dark:from-dv2-tab dark:via-dv2-card dark:to-dv2-card">
                     <div className="flex justify-center pt-5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#efeaff] px-3 py-1 text-[13px] font-bold uppercase tracking-[0.06em] text-[#6b55f7] dark:bg-[#2a1f45] dark:text-[#c9bcff]">
                           {view.chip}
                        </span>
                     </div>
                     <div className="flex flex-col items-center">
                        <img
                           src={view.art}
                           alt=""
                           className="mt-4 size-[176px] rounded-full bg-white object-cover shadow-[0_6px_20px_rgba(91,69,224,0.18)] ring-4 ring-white dark:ring-[#2a1f45]"
                           draggable={false}
                        />
                        <div className="flex w-full flex-col items-center gap-2.5 px-6 pb-6 pt-5 text-center">
                           <p id="limit-why-title" className="text-[22px] font-extrabold leading-7 text-[#2b2140] dark:text-[#f5f0ff]">
                              {view.title}
                           </p>
                           <p className="text-[15px] leading-[22px] text-[#5d5470] dark:text-[#cfc6e0]">{view.body}</p>
                           <button
                              type="button"
                              onClick={onAction}
                              className="mt-3 flex h-[48px] w-full items-center justify-center rounded-full text-[16px] font-bold text-white shadow-[0_4px_12px_rgba(107,85,247,0.35)] active:scale-[0.99]"
                              style={{ backgroundImage: PRIMARY_GRADIENT }}
                              data-testid="limit-why-action"
                           >
                              {view.button}
                           </button>
                           {view.action !== 'close' ? (
                              <button
                                 type="button"
                                 onClick={() => setOpen(false)}
                                 className="mt-1 text-[14px] font-semibold text-[#8a80a0] dark:text-[#a99cb8]"
                              >
                                 {view.close}
                              </button>
                           ) : null}
                        </div>
                     </div>
                  </div>
               </div>
            </div>
         ) : null}
      </>
   );
}

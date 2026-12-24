import { useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

// The guard on the real admin pages loads this one.
import '@/app/admin/adminFigmaLook.css';
import { applyAdminLook } from '@/app/admin/adminLook';
import { STUCK_FIXTURES, STUCK_NOW } from '@/app/admin/stuck/stuckFixtures';
import StuckHomePanel from '@/app/admin/stuck/StuckHomePanel';
import StuckLine from '@/app/admin/stuck/StuckLine';
import StuckPeopleSection from '@/app/admin/stuck/StuckPeopleSection';

/**
 * Dev only: Approvals → Stuck people with made-up people, no account and no calls.
 * ?state=rows (default) | empty | off (the database does not have the list yet) | home (the Home panel and the person
 * page's line). The page's own links work here too: &list=them | system | all, &step=papers, &person=u-bea.
 */
export default function StuckPreview() {
   const [params] = useSearchParams();
   useEffect(() => applyAdminLook(), []);
   const state = params.get('state');
   const preview = { facts: STUCK_FIXTURES, now: STUCK_NOW };
   return (
      <main className="min-h-screen bg-[#120429] px-4 py-6 text-white">
         {state === 'home' ? (
            <div className="mx-auto max-w-5xl space-y-4">
               <StuckHomePanel onOpen={() => undefined} preview={preview} />
               <section className="rounded-2xl border border-[#2a1453] bg-[#1a0838] p-5">
                  <h1 className="break-words text-2xl font-bold text-white">Ana Reyes</h1>
                  <p className="mt-0.5 text-sm text-[#a89bb8]">@borrower-a, joined Dec 21, PH</p>
                  <StuckLine preview={preview} userId="u-ana" />
               </section>
               <section className="rounded-2xl border border-[#2a1453] bg-[#1a0838] p-5">
                  <h1 className="break-words text-2xl font-bold text-white">Faye Villanueva</h1>
                  <p className="mt-0.5 text-sm text-[#a89bb8]">@borrower-f, joined Nov 20, PH</p>
                  <StuckLine preview={preview} userId="u-faye" />
               </section>
            </div>
         ) : (
            <StuckPeopleSection preview={{ facts: state === 'off' ? null : state === 'empty' ? [] : STUCK_FIXTURES, now: STUCK_NOW }} />
         )}
      </main>
   );
}

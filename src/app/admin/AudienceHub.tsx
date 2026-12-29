'use client';

import { useSearchParams } from 'react-router-dom';

import AudienceSection from '@/app/admin/AudienceSection';
import BorrowerProfileSection from '@/app/admin/BorrowerProfileSection';
import { Tabs } from '@/app/admin/creditLineUi';
import { PageIcon } from '@/app/admin/PageIcon';
import SignupSourcesSection from '@/app/admin/SignupSourcesSection';

// Admin → Audience: who our borrowers are, in three views. The view is in the address
// (?view=sources, ?view=repay) so a link opens the right one; no view = who signs up.

type View = 'who' | 'sources' | 'repay';

const TABS: Array<{ id: View; label: string }> = [
   { id: 'who', label: 'Who signs up' },
   { id: 'sources', label: 'Where they come from' },
   { id: 'repay', label: 'Who pays back' }
];

export default function AudienceHub() {
   const [params, setParams] = useSearchParams();
   const asked = params.get('view');
   const view: View = asked === 'sources' || asked === 'repay' ? asked : 'who';
   const pick = (next: View) =>
      setParams((old) => {
         const query = new URLSearchParams(old);
         if (next === 'who') query.delete('view');
         else query.set('view', next);
         return query;
      });

   return (
      <div className="space-y-6">
         <Tabs active={view} onChange={pick} tabs={TABS} />
         {view === 'who' ? <AudienceSection /> : null}
         {view === 'sources' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="audience" />
                     Sign-up sources
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Where new accounts came from, which browser or app they signed up in, how, and how far they got.
                  </p>
               </div>
               <SignupSourcesSection />
            </section>
         ) : null}
         {view === 'repay' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="audience" />
                     Borrower profile
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Who our users are — age, gender, where they live, income — and which groups repay best, to decide who to target next.
                  </p>
               </div>
               <BorrowerProfileSection />
            </section>
         ) : null}
      </div>
   );
}

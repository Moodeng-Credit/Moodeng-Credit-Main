'use client';

import { useSearchParams } from 'react-router-dom';

import BorrowerCostSection from '@/app/admin/BorrowerCostSection';
import { Tabs } from '@/app/admin/creditLineUi';
import { PageIcon } from '@/app/admin/PageIcon';

// Admin → Real cost: what loans really cost borrowers, for all recent loans or for the credit line only.
// The choice is in the address (?scope=credit-line); no scope = all recent loans.

type Scope = 'all' | 'credit-line';

const TABS: Array<{ id: Scope; label: string }> = [
   { id: 'all', label: 'All loans, last 40 days' },
   { id: 'credit-line', label: 'Credit line (BitRepo) loans' }
];

export default function CostSection() {
   const [params, setParams] = useSearchParams();
   const scope: Scope = params.get('scope') === 'credit-line' ? 'credit-line' : 'all';
   const pick = (next: Scope) =>
      setParams((old) => {
         const query = new URLSearchParams(old);
         if (next === 'all') query.delete('scope');
         else query.set('scope', next);
         return query;
      });

   return (
      <section className="space-y-6">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="real-cost" />
               Borrower real cost
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               {scope === 'credit-line'
                  ? 'Team only. The same real-cost analytics for the loans funded from the credit line (BitRepo) only, since it started: our fee, the exchange-rate move and exchange fees.'
                  : 'Team only. What loans really cost borrowers in pesos and rupiah: our fee, plus the exchange-rate move between cashing out and buying USDC back, plus exchange fees.'}
            </p>
         </div>
         <Tabs active={scope} onChange={pick} tabs={TABS} />
         {/* The key starts the page afresh on a switch, so one scope's numbers never show under the other's name. */}
         <BorrowerCostSection key={scope} scope={scope === 'credit-line' ? 'credit_line' : 'all'} />
      </section>
   );
}

'use client';

import { useSearchParams } from 'react-router-dom';

import CallTodaySection from '@/app/admin/CallTodaySection';
import ChaseView from '@/app/admin/collect/ChaseView';
import { Tabs } from '@/app/admin/creditLineUi';
import LoanExtensionSection from '@/app/admin/LoanExtensionSection';
import { PageIcon } from '@/app/admin/PageIcon';
import RefundSection from '@/app/admin/RefundSection';

// Admin → Collect (/admin/collect): one page for everyone who owes money soon or is late. Four views in the address:
//  ?view=chase  the list by how late (the default; ?band= or ?day= picks a part of it, ?q= searches)
//  ?view=calls  today's call list
//  ?view=extend move a due date (?loan= picks the loan)
//  ?view=refund refund or close a loan (?q= searches)
// Never recorded: names, phone numbers and notes (ph-no-capture: PostHog, data-clarity-mask: Clarity).

type View = 'chase' | 'calls' | 'extend' | 'refund';
const VIEWS: Array<{ id: View; label: string }> = [
   { id: 'chase', label: 'Who to chase' },
   { id: 'calls', label: 'Call today' },
   { id: 'extend', label: 'Extend a loan' },
   { id: 'refund', label: 'Refund or close' }
];

export default function CollectSection({ actorUserId }: { actorUserId: string | null }) {
   const [params, setParams] = useSearchParams();
   const view = VIEWS.find((option) => option.id === params.get('view'))?.id ?? 'chase';
   return (
      <section className="ph-no-capture space-y-5" data-clarity-mask="true" data-testid="collect">
         <div>
            <h2 className="text-3xl font-black text-white">
               <PageIcon tab="collect" />
               Collect
            </h2>
            <p className="mt-1 text-sm text-[#a89bb8]">
               Everyone who has to pay soon or is late. What you send or save here shows as the last contact.
            </p>
         </div>
         <Tabs active={view} onChange={(id) => setParams(id === 'chase' ? {} : { view: id })} tabs={VIEWS} />
         {view === 'chase' ? <ChaseView /> : null}
         {view === 'calls' ? <CallTodaySection /> : null}
         {view === 'extend' ? <LoanExtensionSection actorUserId={actorUserId} initialLoanId={params.get('loan')} /> : null}
         {view === 'refund' ? <RefundSection /> : null}
      </section>
   );
}

'use client';

import { lazy, Suspense, useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { listRequestPipeline } from '@/app/admin/adminSupabase';
import AreaTestSection from '@/app/admin/areaTest/AreaTestSection';
import { PageIcon } from '@/app/admin/PageIcon';
import { errorMessage, FOCUS, TAP } from '@/app/admin/requestLook';
import { pipelineRow } from '@/app/admin/requestPipeline';
import { loadSignups } from '@/app/admin/rulesMap/mapData';
import { loanPeople, newPeople } from '@/app/admin/rulesMap/mapPeople';
import { EFFECT, type Effect, groupsOf, rulesOf, type Side } from '@/app/admin/rulesMap/rulesCatalog';
import type { MapPeople } from '@/app/admin/rulesMap/RulesMap';

const RulesMapView = lazy(() => import('@/app/admin/rulesMap/RulesMapView'));

// Approvals → AI rules (/admin/ai-rules): every rule behind a yes, a no or a question, already drawn. The same map sits
// closed above the lists in Pre-screening and Requests. The rules themselves are written in rulesMap/rulesCatalog.ts.

const SIDES: Array<{ id: Side; label: string }> = [
   { id: 'new', label: 'New people' },
   { id: 'loan', label: 'Loan requests' }
];
const rulesFor = (side: Side) => groupsOf(side).flatMap((g) => rulesOf(g.id));

async function loadPeople(side: Side): Promise<MapPeople> {
   if (side === 'new') return { side, people: newPeople(await loadSignups()) };
   const facts = await listRequestPipeline(7);
   const now = Date.now();
   return {
      side,
      people: loanPeople(
         facts,
         facts.map((f) => pipelineRow(f, now))
      )
   };
}

export default function AiRulesSection() {
   const [side, setSide] = useState<Side>('new');
   const [people, setPeople] = useState<Partial<Record<Side, MapPeople>>>({});
   const [error, setError] = useState<string | null>(null);

   // The rules are drawn at once; the names to pick from follow.
   useEffect(() => {
      let gone = false;
      setError(null);
      loadPeople(side)
         .then((got) => !gone && setPeople((was) => ({ ...was, [side]: got })))
         .catch((err) => !gone && setError(`The rules are all here, but the list of people did not load: ${errorMessage(err)}`));
      return () => {
         gone = true;
      };
   }, [side]);

   const effects = (Object.keys(EFFECT) as Effect[]).map((e) => ({ e, count: rulesFor(side).filter((r) => r.effect === e).length }));
   return (
      <section className="ph-no-capture space-y-4" data-clarity-mask="true" data-testid="ai-rules">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="ai-rules" />
               AI rules
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               Our AI reads what people send. These rules decide what happens next. Tap a group to open it, then a rule to see when it goes
               off. Under “Show” you can pick a person and see which rules they set off. Nothing can be changed here.
            </p>
         </div>

         <AreaTestSection />

         <div className="flex flex-wrap gap-2" role="group" aria-label="Which rules">
            {SIDES.map((s) => (
               <button
                  aria-pressed={side === s.id}
                  className={`rounded-full px-4 text-sm font-black ${TAP} ${FOCUS} ${side === s.id ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                  key={s.id}
                  onClick={() => setSide(s.id)}
                  type="button"
               >
                  {s.label} <span className="opacity-70">({rulesFor(s.id).length})</span>
               </button>
            ))}
         </div>

         <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
            <h3 className="text-[15px] font-semibold text-white">What a rule can do</h3>
            <dl className="mt-2 grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
               {effects.map(({ e, count }) => (
                  <div key={e}>
                     <dt className="font-semibold text-white">
                        {EFFECT[e].name}{' '}
                        <span className="font-normal text-[#a89bb8]">
                           ({count} {count === 1 ? 'rule' : 'rules'})
                        </span>
                     </dt>
                     <dd className="text-[#a89bb8]">{EFFECT[e].about}</dd>
                  </div>
               ))}
            </dl>
         </div>

         {error ? (
            <p className="text-sm font-bold text-red-300" role="alert">
               {error}
            </p>
         ) : null}
         <div className="overflow-hidden rounded-2xl border border-[#2a1453] bg-[#1c0a3a]">
            <Suspense fallback={<p className="p-4 text-[13px] text-[#a89bb8]">Drawing the map</p>}>
               <RulesMapView key={side} {...(people[side] ?? { side, people: [] })} />
            </Suspense>
         </div>

         <p className="text-sm text-[#a89bb8]">
            What the AI learned from past loans is a different page:{' '}
            <Link className="font-bold text-[#b99cff] underline" to="/admin/ai-brain">
               AI brain
            </Link>
            .
         </p>
      </section>
   );
}

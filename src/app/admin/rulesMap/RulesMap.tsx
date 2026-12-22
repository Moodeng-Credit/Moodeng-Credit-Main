'use client';

import { lazy, Suspense, useState } from 'react';

import { Waypoints } from 'lucide-react';

import { FOCUS, TAP } from '@/app/admin/requestLook';
import type { PipelineFacts } from '@/app/admin/requestPipeline';
import { BUTTON } from '@/app/admin/user/pageParts';

const RulesMapView = lazy(() => import('@/app/admin/rulesMap/RulesMapView'));

export type MapPeople =
   | { side: 'new'; people: Array<{ id: string; name: string; note: string }> }
   | { side: 'loan'; people: Array<{ id: string; name: string; note: string; facts: PipelineFacts }> };

/** One line above a list. Opened, it draws every rule for that list; pick a person to see which ones they set off. */
export default function RulesMap(props: MapPeople) {
   const [open, setOpen] = useState(false);
   return (
      <section aria-label="Rules map" className="mb-6 rounded-2xl border border-[#2a1453] bg-[#1c0a3a]">
         <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
            <Waypoints aria-hidden className="size-5 shrink-0 text-[#c9a7ff]" />
            <div className="min-w-0 flex-1 basis-52">
               <h2 className="text-[15px] font-semibold text-white">
                  {props.side === 'new' ? 'Rules for new people' : 'Rules for loan requests'}
               </h2>
               <p className="text-[13px] text-[#a89bb8]">See every rule, or pick a person and see what led to their answer.</p>
            </div>
            <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${BUTTON} ${TAP} ${FOCUS}`}>
               {open ? 'Hide the map' : 'Show the map'}
            </button>
         </div>
         {open ? (
            <Suspense fallback={<p className="px-4 pb-4 text-[13px] text-[#a89bb8]">Drawing the map</p>}>
               <RulesMapView {...props} />
            </Suspense>
         ) : null}
      </section>
   );
}

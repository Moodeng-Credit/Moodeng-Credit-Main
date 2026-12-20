import { useEffect, useState } from 'react';

import { Pill } from '@/app/admin/user/pageParts';
import { loadReachAdmin, type ReachAdmin, reachFrom, reachTeamView } from '@/lib/reach';

// "Reach" on the person page: the line they check most and when they are awake, whether each line can carry a message
// today, and whether they agreed to "our deal" (the "How do we reach you?" card, src/lib/reach.ts). Hidden while the
// reach_card switch is off for them and they never answered, so nothing changes with the switch off.

/** The block itself, from its data. Every colour comes with its words. */
export function ReachBlockView({ data, now }: { data: ReachAdmin; now: number }) {
   const view = reachTeamView(data, now);
   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] px-5 py-4" data-testid="admin-reach">
         <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="text-sm font-bold text-white">Reach</h3>
            <span className="text-[13px] font-semibold text-[#a89bb8]">{view.deal}</span>
         </div>
         {view.checks ? <p className="mt-1 text-sm font-semibold text-white">{view.checks}</p> : null}
         <ul className="mt-2 space-y-1.5">
            {view.lines.map((l) => (
               <li className="flex items-center gap-2 text-sm" key={l.label}>
                  <span className="w-20 shrink-0 text-[#a89bb8]">{l.label}</span>
                  <Pill tone={l.tone}>{l.text}</Pill>
               </li>
            ))}
         </ul>
      </section>
   );
}

export function ReachBlock({ userId }: { userId: string }) {
   const [data, setData] = useState<ReachAdmin | null>(null);
   useEffect(() => {
      let live = true;
      void loadReachAdmin(userId).then((d) => {
         if (live) setData(d);
      });
      return () => {
         live = false;
      };
   }, [userId]);
   if (!data || (!data.on && !reachFrom(data.reach))) return null;
   return <ReachBlockView data={data} now={Date.now()} />;
}

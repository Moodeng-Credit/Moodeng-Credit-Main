import { useEffect, useState } from 'react';

import { Pill } from '@/app/admin/user/pageParts';
import { markNumberRight } from '@/lib/callQueue';
import { loadReachAdmin, type ReachAdmin, reachFrom, reachTeamView } from '@/lib/reach';

// "Reach" on the person page: the line they check most and when they are awake, whether each line can carry a message
// today, and whether they agreed to "our deal" (the "How do we reach you?" card, src/lib/reach.ts). Hidden while the
// reach_card switch is off for them and they never answered, so nothing changes with the switch off. A number marked
// wrong on the "Call today" page always shows, with "Number is right" to take the mark off (call_queue_number_right: a
// new row, history is kept).

/** The block itself, from its data. Every colour comes with its words. */
export function ReachBlockView({
   data,
   now,
   onNumberRight,
   busy = false,
   failed = false
}: {
   data: ReachAdmin;
   now: number;
   onNumberRight?: () => void;
   busy?: boolean;
   failed?: boolean;
}) {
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
         {data.phone_wrong_at && onNumberRight ? (
            <div className="mt-3">
               <button
                  className="min-h-[44px] rounded-xl border border-[#3d1f6e] px-4 text-sm font-black text-[#c9bde0] hover:bg-[#2a1453] disabled:opacity-50"
                  data-testid="reach-number-right"
                  disabled={busy}
                  onClick={onNumberRight}
                  type="button"
               >
                  Number is right
               </button>
               {failed ? <p className="mt-1 text-sm font-bold text-red-300">Could not save. Try again.</p> : null}
            </div>
         ) : null}
      </section>
   );
}

export function ReachBlock({ userId }: { userId: string }) {
   const [data, setData] = useState<ReachAdmin | null>(null);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   useEffect(() => {
      let live = true;
      void loadReachAdmin(userId).then((d) => {
         if (live) setData(d);
      });
      return () => {
         live = false;
      };
   }, [userId]);
   const numberRight = async () => {
      setBusy(true);
      setFailed(false);
      const status = await markNumberRight(userId);
      if (status === 'error') {
         setBusy(false);
         return setFailed(true);
      }
      const fresh = await loadReachAdmin(userId);
      setBusy(false);
      if (fresh) setData(fresh);
   };
   if (!data || (!data.on && !reachFrom(data.reach) && !data.phone_wrong_at)) return null;
   return <ReachBlockView busy={busy} data={data} failed={failed} now={Date.now()} onNumberRight={() => void numberRight()} />;
}

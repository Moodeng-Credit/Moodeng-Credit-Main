import { useEffect, useState } from 'react';

import { adminPaperChecks } from '@/app/admin/adminSupabase';
import { APPROVE_ANYWAY, approveWarnings, checkLines, type PaperChecksLoad, withPaperChecks } from '@/app/admin/paperCheckLines';

// What nobody checked on a person's papers (photos not read for betting, a paper our AI could not read), said right above
// every button that can put a request on the board: Approve, "Allow one loan" and "Looks good". The button waits until
// these are read (or could not be read, which is said too), so nobody taps before the answer. After that it never stops it.

export type Warnings = {
   /** Not read yet: keep the button off. */
   loading: boolean;
   lines: string[];
   /** The database's time of this read. Sent with an approval: it settles only what was on the screen. */
   at: string | null;
};
const NONE: Warnings = { loading: false, lines: [], at: null };
const LOADING: Warnings = { ...NONE, loading: true };
export const CHECKING = 'Checking what nobody looked at…';
/** A read that hangs must not keep the button off for good. */
const GIVE_UP_MS = 15_000;

/**
 * Each person's warnings. One read for all of them; pass [] while the button is not on screen or the page itself is
 * loading. Every time the list is filled again they are read again: an old answer is never shown for a new one.
 */
export function usePaperWarnings(userIds: readonly string[]): (userId: string) => Warnings {
   const [read, setRead] = useState<{ key: string; load: PaperChecksLoad } | null>(null);
   const key = [...new Set(userIds)].sort().join(',');
   useEffect(() => {
      if (!key) return;
      let live = true;
      const done = (load: PaperChecksLoad) => {
         if (!live) return;
         live = false;
         window.clearTimeout(timer);
         setRead({ key, load });
      };
      const failed = () => done({ people: {}, not_checked: {}, failed: true });
      const timer = window.setTimeout(failed, GIVE_UP_MS);
      adminPaperChecks(key.split(',')).then(done, failed);
      return () => {
         live = false;
         window.clearTimeout(timer);
         setRead(null);
      };
   }, [key]);
   const asked = new Set(userIds);
   return (userId) => {
      if (!asked.has(userId)) return NONE;
      if (read?.key !== key) return LOADING;
      return {
         loading: false,
         lines: approveWarnings(checkLines(withPaperChecks({}, userId, read.load))),
         at: read.load.failed ? null : (read.load.at ?? null)
      };
   };
}

export function PaperWarnings({ warnings, ask = APPROVE_ANYWAY }: { warnings: Warnings; ask?: string }) {
   if (warnings.loading)
      return (
         <p className="w-full text-sm font-bold text-[#a89bb8]" role="status">
            {CHECKING}
         </p>
      );
   if (!warnings.lines.length) return null;
   return (
      <div className="w-full rounded-xl bg-amber-900/50 px-3 py-2 text-sm font-bold text-amber-300" data-testid="paper-warnings">
         <ul className="space-y-1">
            {warnings.lines.map((l) => (
               <li className="break-words" key={l}>
                  {l}
               </li>
            ))}
         </ul>
         <p className="mt-1.5">{ask}</p>
      </div>
   );
}

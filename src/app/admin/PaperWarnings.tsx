import { useEffect, useState } from 'react';

import { adminPaperChecks } from '@/app/admin/adminSupabase';
import { APPROVE_ANYWAY, approveWarnings, checkLines, withPaperChecks } from '@/app/admin/paperCheckLines';

// What nobody checked on a person's papers (photos not read for betting, a paper our AI could not read), said right above
// every button that can put a request on the board: Approve, "Allow one loan" and "Looks good". It never stops the button.

/** Each person's lines, by user id. One read for all of them; pass [] while the button is not on screen. */
export function usePaperWarnings(userIds: readonly string[]): Record<string, string[]> {
   const [lines, setLines] = useState<Record<string, string[]>>({});
   const key = [...new Set(userIds)].sort().join(',');
   useEffect(() => {
      if (!key) return;
      let live = true;
      const ids = key.split(',');
      void adminPaperChecks(ids).then((load) => {
         if (live) setLines(Object.fromEntries(ids.map((id) => [id, approveWarnings(checkLines(withPaperChecks({}, id, load)))])));
      });
      return () => {
         live = false;
      };
   }, [key]);
   return lines;
}

export function PaperWarnings({ lines, ask = APPROVE_ANYWAY }: { lines: readonly string[] | undefined; ask?: string }) {
   if (!lines?.length) return null;
   return (
      <div className="w-full rounded-xl bg-amber-900/50 px-3 py-2 text-sm font-bold text-amber-300" data-testid="paper-warnings">
         <ul className="space-y-1">
            {lines.map((l) => (
               <li className="break-words" key={l}>
                  {l}
               </li>
            ))}
         </ul>
         <p className="mt-1.5">{ask}</p>
      </div>
   );
}

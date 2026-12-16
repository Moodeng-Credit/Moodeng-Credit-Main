'use client';

import { useEffect, useState } from 'react';

import { sharedEvidenceRows } from '@/app/admin/user/evidenceApi';
import { callOpenItems } from '@/lib/evidence/callItems';

// The call sheet's open items (evidence spec phase 5): things still open or left for the call, worked out in code
// from the evidence record each time the sheet is shown (never cached with the AI brief, so never stale). Shown
// next to the AI call brief; nothing when there is nothing open.

export default function CallOpenItems({ userId, light = false }: { userId: string; light?: boolean }) {
   const [items, setItems] = useState<string[]>([]);
   useEffect(() => {
      let live = true;
      setItems([]);
      sharedEvidenceRows(userId)
         .then((rows) => live && setItems(callOpenItems(rows, Date.now())))
         .catch(() => live && setItems([]));
      return () => {
         live = false;
      };
   }, [userId]);
   if (!items.length) return null;
   const dim = light ? 'text-[#7a7a7a]' : 'text-[color:var(--ct-dim,#a89bb8)]';
   const text = light ? 'text-[#1f1f1f]' : 'text-[color:var(--ct-ink,#fff)]';
   return (
      <div className="mt-3" data-testid="call-open-items">
         <p className={`text-[13px] font-semibold ${dim}`}>Still open</p>
         <ul className="mt-1 space-y-1">
            {items.map((item) => (
               <li className={`flex gap-2 text-[15px] leading-snug ${text}`} key={item}>
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-current opacity-50" />
                  <span>{item}</span>
               </li>
            ))}
         </ul>
      </div>
   );
}

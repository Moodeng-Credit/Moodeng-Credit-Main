'use client';

import { type ReactNode, useState } from 'react';

// The small pictures beside the key words of the Facebook ads page (public/icons/bento/spend-*.webp). They only
// decorate: the word beside each one says the same. A picture that is missing leaves no hole: `fallback` stands in.

export type AdsIconName =
   | 'spend-shown'
   | 'spend-click'
   | 'spend-page'
   | 'spend-account'
   | 'spend-chat'
   | 'spend-form'
   | 'spend-approved'
   | 'spend-request'
   | 'spend-loan'
   | 'spend-paid'
   | 'spend-spent'
   | 'spend-days'
   | 'spend-age'
   | 'spend-gender'
   | 'spend-place'
   | 'spend-phone'
   | 'spend-where'
   | 'spend-target'
   | 'spend-item'
   | 'spend-back'
   | 'spend-booked'
   | 'spend-interview'
   | 'spend-budget'
   | 'spend-know';

export function AdsIcon({ name, size = 32, fallback = null }: { name: AdsIconName; size?: number; fallback?: ReactNode }) {
   const [gone, setGone] = useState(false);
   if (gone) return fallback;
   return (
      <img
         alt=""
         className="spend-icon"
         decoding="async"
         height={size}
         onError={() => setGone(true)}
         src={`/icons/bento/${name}.webp`}
         width={size}
      />
   );
}

'use client';

import { type ReactNode, useState } from 'react';

// The small pictures beside the key words of the Facebook ads page (public/icons/bento/ads-*.webp). They only
// decorate: the word beside each one says the same. A picture that is missing leaves no hole: `fallback` stands in.

export type AdsIconName =
   | 'ads-shown'
   | 'ads-click'
   | 'ads-page'
   | 'ads-account'
   | 'ads-chat'
   | 'ads-form'
   | 'ads-approved'
   | 'ads-request'
   | 'ads-loan'
   | 'ads-paid'
   | 'ads-spent'
   | 'ads-days'
   | 'ads-age'
   | 'ads-gender'
   | 'ads-place'
   | 'ads-phone'
   | 'ads-where'
   | 'ads-target'
   | 'ads-ad'
   | 'ads-back';

export function AdsIcon({ name, size = 32, fallback = null }: { name: AdsIconName; size?: number; fallback?: ReactNode }) {
   const [gone, setGone] = useState(false);
   if (gone) return fallback;
   return (
      <img
         alt=""
         className="ads-icon"
         decoding="async"
         height={size}
         onError={() => setGone(true)}
         src={`/icons/bento/${name}.webp`}
         width={size}
      />
   );
}

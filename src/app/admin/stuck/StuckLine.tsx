'use client';

import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { loadStuckPeople } from '@/app/admin/stuck/stuckApi';
import { type StuckFacts, whereNow } from '@/app/admin/stuck/stuckModel';

// The person page, near the top: the step this person stands on, what stops them and for how long, in the same words
// as the Stuck people list and the team's Telegram post. Nothing when they are not stuck, when the database does not
// have the list yet, or when it could not be read.

type Props = {
   userId: string;
   /** For tests and the look check: skip the database. */
   preview?: { facts: StuckFacts[]; now: number };
};

const WHOSE = { us: 'Needs you', them: 'Waiting on them', system: 'Our system', other: '' } as const;

export default function StuckLine({ userId, preview }: Props) {
   const [got, setGot] = useState<{ facts: StuckFacts[]; now: number } | null>(preview ?? null);

   useEffect(() => {
      if (preview) return undefined;
      let cancelled = false;
      loadStuckPeople()
         .then((load) => !cancelled && load.on && setGot({ facts: load.facts, now: Date.now() }))
         .catch(() => undefined);
      return () => {
         cancelled = true;
      };
   }, [preview, userId]);

   const where = got ? whereNow(got.facts, userId, got.now) : null;
   if (!where) return null;
   const whose = WHOSE[where.row.list];
   return (
      <p className="ph-no-capture mt-2.5 break-words text-sm text-[#a89bb8]" data-clarity-mask="true" data-testid="where-now">
         Where they are now: <span className="font-semibold text-white">{where.words}</span>
         {whose ? (
            <>
               {' · '}
               <Link className="font-semibold text-[#b99cff] underline underline-offset-2" to={`/admin/stuck?person=${userId}`}>
                  {whose}
               </Link>
            </>
         ) : null}
      </p>
   );
}

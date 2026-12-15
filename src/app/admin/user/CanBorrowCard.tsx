import { useEffect, useState } from 'react';

import { type CanBorrow, canBorrowHeadline, heldText, parseCanBorrow, raiseText, whyText } from '@/app/admin/user/canBorrowModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Can borrow now $19, limit $20", why, and when it changes, on /admin/user/:id. Read only:
// public.admin_can_borrow_now(p_user). All wording is in canBorrowModel.ts.

const CARD = 'rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5';

export function CanBorrowView({ data, now }: { data: CanBorrow; now?: number }) {
   const head = canBorrowHeadline(data);
   const held = heldText(data);
   const raise = raiseText(data, now);
   return (
      <section className={CARD} data-testid="admin-can-borrow">
         <p className="flex flex-wrap items-baseline gap-x-3 text-2xl font-black text-white">
            {head.big}
            {head.side ? <span className="text-base font-bold text-[#a89bb8]">{head.side}</span> : null}
         </p>
         <p className="mt-1 text-sm text-[#d9c9f5]">{whyText(data, now)}</p>
         {held ? <p className="mt-1 text-sm text-amber-300">{held}</p> : null}
         {raise ? <p className="mt-2 text-sm text-[#a89bb8]">{raise}</p> : null}
      </section>
   );
}

export default function CanBorrowCard({ userId }: { userId: string }) {
   const [data, setData] = useState<CanBorrow | null>(null);
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      let live = true;
      setData(null);
      setFailed(false);
      void getSupabaseBrowserClient()
         .rpc('admin_can_borrow_now' as never, { p_user: userId } as never)
         .then(({ data: res, error }: { data: unknown; error: unknown }) => {
            if (!live) return;
            if (error) setFailed(true);
            else setData(parseCanBorrow(res));
         });
      return () => {
         live = false;
      };
   }, [userId]);

   if (failed) return <section className={`${CARD} text-sm text-red-300`}>Could not load what they can borrow.</section>;
   return data ? <CanBorrowView data={data} /> : null;
}

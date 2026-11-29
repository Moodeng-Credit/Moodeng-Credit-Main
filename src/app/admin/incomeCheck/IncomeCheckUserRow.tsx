import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { fetchUserIncomeChecks } from '@/app/admin/incomeCheck/incomeCheckApi';
import { type RawListRow, userRowText } from '@/app/admin/incomeCheck/incomeCheckModel';

// The compact "Income check" line on /admin/user/:id: their latest income questions, linking to the detail
// (/admin/income-checks/:id). Nothing shows for someone who never did them.

export default function IncomeCheckUserRow({ userId }: { userId: string }) {
   const [rows, setRows] = useState<RawListRow[] | null>(null);
   const [note, setNote] = useState<string | null>(null);

   useEffect(() => {
      let gone = false;
      fetchUserIncomeChecks(userId)
         .then((r) => {
            if (gone) return;
            setRows(r.rows);
            setNote(r.missing ? 'not deployed yet' : null);
         })
         .catch((err: unknown) => {
            if (!gone) setNote(`⚠️ ${err instanceof Error ? err.message : 'Could not load'}`);
         });
      return () => {
         gone = true;
      };
   }, [userId]);

   if (!note && (!rows || rows.length === 0)) return null;
   const latest = rows?.[0];
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0" data-testid="income-check-row">
         <span className="w-36 shrink-0 text-[#a89bb8]">Income check</span>
         <span className="min-w-0 flex-1 break-words font-bold text-white">
            {latest && typeof latest.id === 'string' ? (
               <>
                  {userRowText(latest)}{' '}
                  <Link to={`/admin/income-checks/${latest.id}`} className="text-[#c9a7ff] underline">
                     Open
                  </Link>
                  {rows && rows.length > 1 ? <span className="font-normal text-[#a89bb8]"> · {rows.length - 1} earlier</span> : null}
               </>
            ) : (
               <span className="font-normal text-[#a89bb8]">{note}</span>
            )}
         </span>
      </div>
   );
}

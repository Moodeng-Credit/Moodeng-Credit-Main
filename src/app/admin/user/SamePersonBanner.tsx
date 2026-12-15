import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { bkkDate } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "This looks like a second, empty account. Their real one is …", at the very top of /admin/user/:id.
// A hint, not proof (same full name + something shared; public.admin_same_person). Accounts PROVEN to be one
// person stay in OtherAccountsRow. Without this the team read an empty second account as missing data.

export interface SamePersonRow {
   user_id: string;
   username: string | null;
   name: string | null;
   status: string | null;
   created_at: string;
   via: string[] | null;
   loans: number;
   open_loans: number;
}

export interface SamePersonText {
   title: string;
   body: string;
   /** true = the person is looking at the empty account and should go to the other one. */
   goThere: boolean;
}

const statusWord = (s: string | null) => (s === 'approved' ? 'approved' : s === 'rejected' ? 'rejected' : 'not approved');
const loansWord = (n: number) => (n === 0 ? 'no loans' : n === 1 ? '1 loan' : `${n} loans`);

/** What the banner says for one other account. Pure. */
export function samePersonText(here: { loans: number; status: string | null }, other: SamePersonRow): SamePersonText {
   const why = `Same name${other.via?.length ? ` and ${other.via.join(', ')}` : ''}, so probably the same person. Not proven.`;
   const facts = `${statusWord(other.status)}, ${loansWord(other.loans)}${other.open_loans ? ` (${other.open_loans} open)` : ''}, joined ${bkkDate(other.created_at)}`;
   const hereEmpty = here.loans === 0 && here.status !== 'approved';
   const otherEmpty = other.loans === 0 && other.status !== 'approved';
   if (hereEmpty && !otherEmpty) {
      return { title: 'This looks like an empty second account', body: `Their main account is ${facts}. ${why}`, goThere: true };
   }
   if (!hereEmpty && otherEmpty) {
      return {
         title: 'They also have an empty second account',
         body: `This page is the main one. The other is ${facts}. ${why}`,
         goThere: false
      };
   }
   return { title: 'They may have another account', body: `The other is ${facts}. ${why}`, goThere: false };
}

export function SamePersonBanner({ userId, loans, status }: { userId: string; loans: number; status: string | null }) {
   const [rows, setRows] = useState<SamePersonRow[]>([]);
   useEffect(() => {
      let live = true;
      setRows([]);
      void getSupabaseBrowserClient()
         .rpc('admin_same_person' as never, { p_user_id: userId } as never)
         .then(({ data, error }: { data: unknown; error: unknown }) => {
            if (live && !error && Array.isArray(data)) setRows(data as SamePersonRow[]);
         });
      return () => {
         live = false;
      };
   }, [userId]);
   if (!rows.length) return null;
   return (
      <div className="space-y-3" data-testid="admin-same-person">
         {rows.map((r) => {
            const t = samePersonText({ loans, status }, r);
            return (
               <section
                  key={r.user_id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-3xl border p-5 ${
                     t.goThere ? 'border-amber-500/50 bg-amber-950/40' : 'border-[#2a1453] bg-[#1c0a3a]'
                  }`}
               >
                  <div className="min-w-0 flex-1">
                     <p className={`text-base font-black ${t.goThere ? 'text-amber-200' : 'text-white'}`}>👥 {t.title}</p>
                     <p className={`mt-1 text-sm ${t.goThere ? 'text-amber-200' : 'text-[#d9c9f5]'}`}>{t.body}</p>
                  </div>
                  <Link
                     to={`/admin/user/${r.user_id}`}
                     className={`rounded-2xl px-4 py-2 text-sm font-black text-white no-underline ${t.goThere ? 'bg-[#8336f0]' : 'bg-[#34234f]'}`}
                  >
                     Open @{r.username ?? r.user_id.slice(0, 8)}
                  </Link>
               </section>
            );
         })}
      </div>
   );
}

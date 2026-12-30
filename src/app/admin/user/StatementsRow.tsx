import { useEffect, useState } from 'react';

import { incomeDocumentUrl } from '@/app/admin/adminSupabase';
import { openPdfCopy } from '@/app/admin/openPdfCopy';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import {
   bettingNotes,
   bettingView,
   clashOf,
   madeUpOnFile,
   type MarkedFile,
   stampedFile,
   unusedPhotoNotes
} from '../../../../supabase/functions/_shared/photoGambling';

// "Statements" on /admin/user/:id (statement step, spec 3.11 update): every 30-day history the borrower gave,
// newest first: date range, days covered, money in, betting, other lenders, how a locked file was opened, and
// the files (10-minute links: loan-request files live in income-docs, registration files in pre-screenings).
// public.admin_user_statements(p_user).

export type AdminStatement = {
   id: string;
   context: string;
   status: string;
   source_app: string | null;
   route: string | null;
   alternative: string | null;
   files: Array<MarkedFile & { path: string; from?: string | null; to?: string | null }>;
   income_in_php: number | null;
   date_from: string | null;
   date_to: string | null;
   days_covered: number | null;
   bet_total_php: number;
   bet_days: number;
   bet_names: string[];
   lender_out_php: number;
   lender_names: string[];
   holder_match: boolean | null;
   holder_said_mine: boolean;
   unlock: string | null;
   problems: string[];
   /** A long PDF: not every page was read for amounts. */
   page_capped?: boolean | null;
   loan_id: string | null;
   submitted_at: string | null;
   created_at: string;
};

const peso = (n: number | null | undefined) => `₱${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });

/** One statement as one line for the team. Pure. */
export function statementText(s: AdminStatement): string {
   const when = s.submitted_at ? bkk(s.submitted_at) : 'not sent';
   if (s.status === 'no_statement' || s.status === 'alternative')
      return [
         `${when} · no statement (${s.alternative ?? 'nothing sent instead'})`,
         ...unusedPhotoNotes(s),
         ...(s.loan_id ? ['at a request'] : [])
      ].join(' · ');
   const parts = [
      when,
      s.status === 'open' ? 'open' : s.status,
      s.date_from && s.date_to ? `${s.date_from} → ${s.date_to}` : 'no dates',
      `${Math.min(30, s.days_covered ?? 0)}/30 days`
   ];
   // Betting and other lenders are saved as 0 until the statement is read: a 0 there would look like a clean one.
   if (s.income_in_php == null) parts.push('money in, betting and other lenders: not read yet');
   else {
      // "betting ₱0" only when every photo was checked line by line (photoGambling.ts).
      const bet = bettingNotes(bettingView(s));
      parts.push(
         clashOf(s) ? 'money in not counted' : `${peso(s.income_in_php)} in`,
         bet.instead ??
            `betting ${peso(s.bet_total_php)}${s.bet_days ? ` on ${s.bet_days} days` : ''}${s.bet_names?.length ? ` (${s.bet_names.slice(0, 3).join(', ')})` : ''}`,
         ...bet.more,
         `other lenders ${peso(s.lender_out_php)}${s.lender_names?.length ? ` (${s.lender_names.slice(0, 3).join(', ')})` : ''}`
      );
   }
   if (s.page_capped) parts.push('not all pages read');
   if (s.source_app) parts.push(s.source_app);
   if (s.unlock)
      parts.push(`${s.unlock === 'standard' ? 'standard password' : s.unlock === 'typed' ? 'typed by borrower' : 'could not open'}`);
   if (s.holder_match === false) parts.push(s.holder_said_mine ? 'in another name (says it is theirs)' : 'in another name');
   if (s.problems?.length) parts.push(`hit: ${s.problems.join(', ')}`);
   return parts.join(' · ');
}

const openFile = async (path: string) => {
   const bucket = /^[0-9a-f]{32}\//.test(path) ? 'pre-screenings' : 'income-docs';
   const url =
      bucket === 'income-docs'
         ? await incomeDocumentUrl(path)
         : ((
              await getSupabaseBrowserClient()
                 .storage.from(bucket)
                 .createSignedUrl(await openPdfCopy('pre-screenings', path), 600)
           ).data?.signedUrl ?? null);
   if (url) window.open(url, '_blank', 'noopener,noreferrer');
};

export default function StatementsRow({ userId }: { userId: string }) {
   const [rows, setRows] = useState<AdminStatement[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   useEffect(() => {
      let live = true;
      void (async () => {
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
            'admin_user_statements' as never,
            { p_user: userId } as never
         );
         if (!live) return;
         // Before the migration is applied the function is missing: say nothing rather than an error.
         if (rpcError) setError(/admin_user_statements|PGRST202|does not exist/i.test(rpcError.message) ? null : rpcError.message);
         setRows(rpcError ? [] : ((data ?? []) as AdminStatement[]));
      })();
      return () => {
         live = false;
      };
   }, [userId]);
   // The Pre Screening card's "Open this document" links here with #statements (statementCard.ts): bring the row
   // into view once it has loaded.
   useEffect(() => {
      if (rows !== null && window.location.hash === '#statements') {
         document.getElementById('statements')?.scrollIntoView({ block: 'center' });
      }
   }, [rows]);
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0" id="statements">
         <span className="w-36 shrink-0 text-[#a89bb8]">Statements</span>
         <span className="min-w-0 flex-1 break-words font-bold text-white">
            {error ? `${error}` : rows === null ? '…' : rows.length === 0 ? 'none' : null}
            {rows?.map((s) => (
               <span className="block" key={s.id}>
                  {clashOf(s) ? <span className="block text-red-400">🔴 {clashOf(s)}</span> : null}
                  {madeUpOnFile(s) ? <span className="block text-red-400">🔴 {madeUpOnFile(s)}</span> : null}
                  {stampedFile(s) ? (
                     <span className="block text-red-400">🔴 AI stamp on a file, maybe a photo enhancer: ask for the original photo</span>
                  ) : null}
                  {statementText(s)}
                  {s.files.length ? ' · ' : null}
                  {s.files.map((f, i) => (
                     <button
                        className="mr-1 underline"
                        key={f.path}
                        onClick={() => void openFile(f.path).catch(() => undefined)}
                        type="button"
                     >
                        file {i + 1}
                     </button>
                  ))}
               </span>
            ))}
         </span>
      </div>
   );
}

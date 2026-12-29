'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import {
   type NextClaim,
   type NextDraft,
   type NextLoan,
   nextLoanRows,
   type NextRead,
   type NextRow,
   type NextSpin,
   type NextStage,
   type NextUser
} from '@/app/admin/outstandingModel';
import { PageIcon } from '@/app/admin/PageIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Loans → Repaid → next loan: approved borrowers who paid back and have nothing out right now.
// Asked again (a Requested loan waiting to be funded), a limit spin still waiting to unlock, or free to borrow
// and haven't asked yet. With the AI's "ready for the next loan?" read from the repayment.

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

async function chunked<T>(ids: string[], run: (slice: string[]) => Promise<T[]>): Promise<T[]> {
   const out: T[] = [];
   for (let i = 0; i < ids.length; i += 200) out.push(...(await run(ids.slice(i, i + 200))));
   return out;
}

const reasonsText = (v: unknown) =>
   Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(' · ') || null : typeof v === 'string' ? v : null;

async function fetchNext(): Promise<NextRow[]> {
   const supabase = getSupabaseBrowserClient();
   const { data: userData, error } = await supabase
      .from('users')
      .select('id,username,display_name,facebook_name,cs,credit_progression_paused,account_status,market')
      .eq('loan_access_status', 'approved')
      .limit(2000);
   if (error) throw new Error(error.message);
   const users: NextUser[] = ((userData ?? []) as Row[]).map((u) => ({
      id: u.id as string,
      name: str(u.display_name) ?? str(u.facebook_name) ?? str(u.username) ?? 'Borrower',
      username: str(u.username),
      cs: num(u.cs),
      paused: u.credit_progression_paused === true,
      accountStatus: str(u.account_status),
      market: str(u.market)
   }));
   const ids = users.map((u) => u.id);
   const loans = await chunked(ids, async (slice) => {
      const { data, error: e } = await supabase
         .from('loans')
         .select('id,borrower_user_id,loan_amount,loan_status,repayment_status,repaid_at,created_at,refunded_at,is_test')
         .in('borrower_user_id', slice);
      if (e) throw new Error(e.message);
      return ((data ?? []) as Row[])
         .filter((l) => l.is_test !== true)
         .map(
            (l): NextLoan => ({
               id: l.id as string,
               userId: l.borrower_user_id as string,
               amount: Number(l.loan_amount ?? 0),
               loanStatus: String(l.loan_status),
               repaymentStatus: str(l.repayment_status),
               repaidAt: str(l.repaid_at),
               createdAt: l.created_at as string,
               refundedAt: str(l.refunded_at)
            })
         );
   });
   const repaidIds = [...new Set(loans.filter((l) => l.repaymentStatus === 'Paid').map((l) => l.userId))];
   const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
   const [spins, reads, drafts, claims] = await Promise.all([
      chunked(repaidIds, async (slice) => {
         const { data, error: e } = await supabase
            .from('limit_boost_spins')
            .select('user_id,unlocks_at,held_reason,applied_at')
            .in('user_id', slice)
            .is('applied_at', null);
         if (e) return []; // older database without the admin read policy: show the rest.
         return ((data ?? []) as Row[]).map(
            (s): NextSpin => ({
               userId: s.user_id as string,
               unlocksAt: str(s.unlocks_at),
               heldReason: str(s.held_reason),
               appliedAt: str(s.applied_at)
            })
         );
      }),
      chunked(repaidIds, async (slice) => {
         const { data, error: e } = await supabase
            .from('repay_next_loan_reads')
            .select('user_id,verdict,reasons,created_at')
            .in('user_id', slice);
         if (e) return [];
         return ((data ?? []) as Row[]).map(
            (r): NextRead => ({
               userId: r.user_id as string,
               verdict: String(r.verdict),
               createdAt: r.created_at as string,
               reasons: reasonsText(r.reasons)
            })
         );
      }),
      // Started a new loan request in the app and never sent it (last 14 days).
      chunked(repaidIds, async (slice) => {
         const { data, error: e } = await supabase
            .from('loan_request_drafts')
            .select('user_id,amount,updated_at')
            .in('user_id', slice)
            .is('sent_at', null)
            .is('loan_id', null)
            .gte('updated_at', since);
         if (e) return [];
         return ((data ?? []) as Row[]).map(
            (d): NextDraft => ({
               userId: d.user_id as string,
               amount: num(d.amount),
               updatedAt: d.updated_at as string
            })
         );
      }),
      // Limit raises they earned and haven't claimed.
      chunked(repaidIds, async (slice) => {
         const { data, error: e } = await supabase
            .from('limit_claims')
            .select('user_id,amount,earned_at')
            .in('user_id', slice)
            .is('claimed_at', null);
         if (e) return [];
         return ((data ?? []) as Row[]).map(
            (c): NextClaim => ({
               userId: c.user_id as string,
               amount: num(c.amount),
               earnedAt: c.earned_at as string
            })
         );
      })
   ]);
   return nextLoanRows(users, loans, spins, reads, Date.now(), drafts, claims);
}

const when = (iso: string | null) =>
   iso
      ? new Date(iso).toLocaleString('en-GB', {
           timeZone: 'Asia/Bangkok',
           day: 'numeric',
           month: 'short',
           hour: 'numeric',
           minute: '2-digit'
        })
      : '';
const money = (n: number | null) => (n == null ? '—' : `$${Number.isInteger(n) ? n : n.toFixed(2)}`);
const VERDICT: Record<string, { label: string; tone: string }> = {
   ready: { label: '✅ AI: ready', tone: 'text-emerald-300' },
   check: { label: '🟡 AI: check', tone: 'text-amber-300' },
   hold: { label: '🛑 AI: hold', tone: 'text-red-300' }
};
const STAGES: Array<{ id: NextStage; label: string }> = [
   { id: 'asked', label: 'Asked for a loan' },
   { id: 'draft', label: "Started, didn't send" },
   { id: 'spin', label: 'Limit spin waiting' },
   { id: 'claim', label: 'Limit raise not claimed' },
   { id: 'ready', label: "Can borrow, hasn't asked" }
];

export default function NextLoanSection({ onCountChange }: { onCountChange?: (count: number) => void }) {
   const [rows, setRows] = useState<NextRow[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [filter, setFilter] = useState<NextStage | 'all'>('all');

   const load = useCallback(async () => {
      try {
         setRows(await fetchNext());
         setError(null);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load.');
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);
   useAdminLiveReload(['users', 'loans'], () => load());

   const count = (s: NextStage) => (rows ?? []).filter((r) => r.stage === s).length;
   useEffect(() => {
      if (rows) onCountChange?.(rows.filter((r) => r.stage === 'asked' || r.stage === 'draft').length);
   }, [rows, onCountChange]);
   const shown = useMemo(() => (rows ?? []).filter((r) => filter === 'all' || r.stage === filter), [rows, filter]);

   const trail = { label: 'Repaid → next loan', ids: shown.map((r) => r.userId) };

   const chip = (id: NextStage | 'all', label: string) => (
      <button
         key={id}
         type="button"
         onClick={() => setFilter(id)}
         className={`rounded-full px-4 py-1.5 text-sm font-black ${filter === id ? 'bg-[#8336f0] text-white' : 'border border-[#3d1f6e] text-[#c9bde0] hover:bg-[#2a1453]'}`}
      >
         {label}
      </button>
   );

   return (
      <section className="space-y-6">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="next-loans" />
               Repaid → next loan {rows ? <span className="text-[#a89bb8]">{rows.length}</span> : null}
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               Approved borrowers who paid back and have nothing out now. Asked for a new loan first, then started a request and didn't send
               it, then limit spins and limit raises waiting, then everyone free to borrow.
            </p>
         </div>
         {error ? <p className="rounded-2xl border border-red-900 bg-red-950/60 p-4 text-base font-bold text-red-300">{error}</p> : null}
         {!rows && !error ? <p className="text-lg text-[#a89bb8]">Loading…</p> : null}
         <div className="flex flex-wrap items-center gap-3">
            {chip('all', `All ${rows?.length ?? 0}`)}
            {STAGES.map((s) => chip(s.id, `${s.label} ${count(s.id)}`))}
         </div>
         {rows ? (
            shown.length ? (
               <ul className="space-y-3">
                  {shown.map((row) => {
                     const verdict = row.read
                        ? (VERDICT[row.read.verdict] ?? { label: `AI: ${row.read.verdict}`, tone: 'text-[#c9bde0]' })
                        : null;
                     return (
                        <li key={row.userId} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
                           <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                 <p className="break-words text-lg font-black text-white">
                                    <PersonLink userId={row.userId} trail={trail} className="hover:underline">
                                       {row.name}
                                    </PersonLink>
                                    {row.market === 'ID' ? <span className="ml-2 text-sm font-bold text-[#a89bb8]">🇮🇩</span> : null}
                                 </p>
                                 {row.username ? <p className="break-words text-sm text-[#c9bde0]">@{row.username}</p> : null}
                                 {row.stage === 'asked' && row.asked ? (
                                    <p className="mt-0.5 text-sm font-black text-amber-300">
                                       🙋 Asked for {money(row.asked.amount)} · {when(row.asked.at)}
                                    </p>
                                 ) : row.stage === 'draft' && row.draft ? (
                                    <p className="mt-0.5 text-sm font-black text-amber-300">
                                       ✏️ Started a request{row.draft.amount != null ? ` for ${money(row.draft.amount)}` : ''}, didn&apos;t
                                       send · {when(row.draft.at)}
                                    </p>
                                 ) : row.stage === 'claim' && row.claim ? (
                                    <p className="mt-0.5 text-sm font-black text-amber-300">
                                       ⬆️ Limit raise{row.claim.amount != null ? ` +${money(row.claim.amount)}` : ''} not claimed · earned{' '}
                                       {when(row.claim.at)}
                                    </p>
                                 ) : row.stage === 'spin' && row.spin ? (
                                    <p className="mt-0.5 text-sm font-black text-amber-300">
                                       🎡 Limit spin{' '}
                                       {row.spin.heldReason
                                          ? `held: ${row.spin.heldReason}`
                                          : `unlocks ${when(row.spin.unlocksAt) || 'soon'}`}
                                    </p>
                                 ) : (
                                    <p className="mt-0.5 text-sm font-black text-emerald-300">
                                       Can borrow {money(row.limit)} — hasn&apos;t asked
                                       {row.daysSinceRepaid != null
                                          ? ` · ${row.daysSinceRepaid} day${row.daysSinceRepaid === 1 ? '' : 's'} since repaying`
                                          : ''}
                                    </p>
                                 )}
                                 <p className="mt-0.5 text-sm text-[#c9bde0]">
                                    Limit {money(row.limit)} · last loan {money(row.lastAmount)} repaid {when(row.lastRepaidAt)} ·{' '}
                                    {row.repaidCount} repaid
                                 </p>
                                 {row.paused || row.blocked ? (
                                    <p className="mt-0.5 text-sm font-bold text-red-300">
                                       {[row.paused ? 'Limit growth paused' : null, row.blocked ? 'Account not active' : null]
                                          .filter(Boolean)
                                          .join(' · ')}
                                    </p>
                                 ) : null}
                                 {verdict ? (
                                    <p className={`mt-0.5 break-words text-sm font-bold ${verdict.tone}`}>
                                       {verdict.label}
                                       {row.read?.reasons ? (
                                          <span className="font-normal text-[#a89bb8]"> — {row.read.reasons}</span>
                                       ) : null}
                                    </p>
                                 ) : null}
                              </div>
                              <div className="flex flex-wrap gap-2">
                                 <PersonLink
                                    userId={row.userId}
                                    trail={trail}
                                    className="rounded-xl border border-[#8336f0] px-4 py-2 text-sm font-black text-white hover:bg-[#2a1453]"
                                 >
                                    Account
                                 </PersonLink>
                                 {row.stage === 'asked' ? (
                                    <Link
                                       to={`/admin/requests?user=${row.userId}`}
                                       className="rounded-xl border border-[#3d1f6e] px-4 py-2 text-sm font-black text-[#c9bde0] hover:bg-[#2a1453]"
                                    >
                                       Fund in Requests
                                    </Link>
                                 ) : null}
                              </div>
                           </div>
                        </li>
                     );
                  })}
               </ul>
            ) : (
               <p className="text-base text-[#a89bb8]">Nobody here.</p>
            )
         ) : null}
      </section>
   );
}

'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';

import IndonesiaBadge from '@/components/IndonesiaBadge';

import { deriveLoanStatus } from '@/app/admin/adminStatus';
import AdminStatusBadge from '@/app/admin/AdminStatusBadge';
import { dueNow, partText } from '@/app/admin/lateRule';
import LoanBehaviourExport from '@/app/admin/LoanBehaviourExport';
import { dueWording, summarizeLoans } from '@/app/admin/loanExplorerModel';
import { AdminLiveRow, useAdminLiveReload } from '@/app/admin/useAdminLive';

import AdminDeadline from './AdminDeadline';
import { type AdminLoanRecord, listAdminLoans, type LoanExplorerStatus, setEntityTest } from './adminSupabase';
import RemoveLoanRequestDialog from './RemoveLoanRequestDialog';

const FILTERS: Array<{ id: LoanExplorerStatus; label: string }> = [
   { id: 'all', label: 'All' },
   { id: 'requested', label: 'Requested' },
   { id: 'active', label: 'Active' },
   { id: 'overdue', label: 'Not paid back' },
   { id: 'repaid', label: 'Paid back' }
];

function money(value: number | null | undefined): string {
   return Number(value ?? 0).toLocaleString(undefined, { style: 'currency', currency: 'USD' });
}

function shortDate(value: string | null): string {
   if (!value) return '—';
   const d = new Date(value);
   return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export default function LoanExplorerSection() {
   const [loans, setLoans] = useState<AdminLoanRecord[]>([]);
   const [loading, setLoading] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [filter, setFilter] = useState<LoanExplorerStatus>('all');
   const [search, setSearch] = useState('');
   const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
   const [hideTest, setHideTest] = useState(true);
   const [busy, setBusy] = useState<string | null>(null);
   const [removing, setRemoving] = useState<AdminLoanRecord | null>(null);
   // The one row whose details (tracking, lender, dates, test tag) are open.
   const [openId, setOpenId] = useState<string | null>(null);

   const load = useCallback(async (status: LoanExplorerStatus, includeTest: boolean) => {
      setLoading(true);
      setError(null);
      try {
         setLoans(await listAdminLoans(status, { includeTest }));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load loans.');
      } finally {
         setLoading(false);
      }
   }, []);

   useEffect(() => {
      void load(filter, !hideTest);
   }, [filter, hideTest, load]);
   useAdminLiveReload(['loans', 'loan_refunds'], () => load(filter, !hideTest));

   const toggleTest = useCallback(async (loan: AdminLoanRecord) => {
      setBusy(loan.id);
      setError(null);
      try {
         await setEntityTest('loan', loan.id, !loan.is_test);
         setLoans((prev) => prev.map((row) => (row.id === loan.id ? { ...row, is_test: !loan.is_test } : row)));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not update loan.');
      } finally {
         setBusy(null);
      }
   }, []);

   const shown = useMemo(() => {
      const q = search.trim().toLowerCase();
      const filtered = !q
         ? loans
         : loans.filter((l) => {
              const fields = [
                 l.tracking_id,
                 l.borrower?.username,
                 l.lender?.username,
                 l.borrower_wallet,
                 l.lender_wallet,
                 l.reason,
                 // "indonesia" / "🇮🇩" finds the Indonesia-track loans.
                 l.market === 'ID' ? 'indonesia 🇮🇩' : null
              ];
              return fields.some((f) => (f ?? '').toLowerCase().includes(q));
           });
      // Sort by Requested date (created_at); newest first by default, oldest when toggled.
      const dir = sortOrder === 'newest' ? -1 : 1;
      return [...filtered].sort((a, b) => {
         const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
         const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
         return (ta - tb) * dir;
      });
   }, [loans, search, sortOrder]);

   // One line over the table, counted from the rows on screen. Parts at zero are left out.
   const summaryParts = useMemo(() => {
      const summary = summarizeLoans(shown);
      return [
         summary.overdue ? { text: `${summary.overdue} overdue`, className: 'text-red-300' } : null,
         summary.active ? { text: `${summary.active} active`, className: 'text-blue-300' } : null,
         summary.requested ? { text: `${summary.requested} requested`, className: 'text-purple-300' } : null,
         summary.repaid ? { text: `${summary.repaid} paid back`, className: 'text-emerald-300' } : null,
         summary.outNow > 0 ? { text: `${money(summary.outNow)} still out`, className: 'text-white' } : null
      ].filter((part): part is { text: string; className: string } => part !== null);
   }, [shown]);

   return (
      <div className="space-y-4">
         <LoanBehaviourExport />
         <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-3xl font-black">
               Loans <span className="text-xl font-bold text-[#a89bb8]">({shown.length})</span>
            </h3>
            <div className="flex flex-wrap items-center gap-2">
               {FILTERS.map((f) => (
                  <button
                     key={f.id}
                     type="button"
                     onClick={() => setFilter(f.id)}
                     className={`rounded-full px-4 py-1.5 text-sm font-black ${filter === f.id ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                  >
                     {f.label}
                  </button>
               ))}
               <button
                  type="button"
                  onClick={() => setSortOrder((v) => (v === 'newest' ? 'oldest' : 'newest'))}
                  title="Sort by requested date"
                  className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
               >
                  {sortOrder === 'newest' ? 'Newest first ↓' : 'Oldest first ↑'}
               </button>
               <button
                  type="button"
                  onClick={() => setHideTest((v) => !v)}
                  className={`rounded-full px-4 py-1.5 text-sm font-black ${hideTest ? 'bg-emerald-900/50 text-emerald-300' : 'bg-amber-900/50 text-amber-300'}`}
               >
                  {hideTest ? 'Test data hidden' : 'Showing test data'}
               </button>
               <button
                  type="button"
                  onClick={() => load(filter, !hideTest)}
                  disabled={loading}
                  className="rounded-full bg-[#1c053d] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
               >
                  {loading ? '…' : 'Refresh'}
               </button>
            </div>
         </div>

         <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by tracking ID, borrower, lender, wallet, or reason"
            className="w-full rounded-xl border border-[#3d1f6e] bg-[#241044] px-4 py-3 text-base font-bold text-white placeholder:text-[#6f6385]"
         />

         {error ? <div className="rounded-2xl border border-red-900 bg-red-950/40 p-4 text-lg font-bold text-red-300">{error}</div> : null}

         {summaryParts.length ? (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-black">
               {summaryParts.map((part) => (
                  <span key={part.text} className={part.className}>
                     {part.text}
                  </span>
               ))}
            </p>
         ) : null}

         {shown.length ? (
            <div className="overflow-x-auto rounded-2xl border border-[#2a1453]">
               <table className="w-full min-w-[640px] border-collapse text-left">
                  <thead>
                     <tr className="bg-[#1c0a3a] text-xs font-black uppercase tracking-wide text-[#a89bb8]">
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Borrower</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3 text-right">Repaid</th>
                        <th className="px-4 py-3">Due</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                     </tr>
                  </thead>
                  <tbody>
                     {shown.map((l) => {
                        const status = deriveLoanStatus(l);
                        const overdue = status === 'overdue';
                        const dueNote = dueWording(status, dueNow(l), l.due_timezone);
                        const part = status === 'requested' || status === 'repaid' ? null : partText(l);
                        const open = openId === l.id;
                        return (
                           <Fragment key={l.id}>
                              <tr className="border-t border-[#241044] bg-[#150730] align-top">
                                 <td className="px-4 py-3">
                                    <AdminLiveRow ids={[l.id]} className="rounded-xl">
                                       <AdminStatusBadge status={status} />
                                    </AdminLiveRow>
                                 </td>
                                 <td className="px-4 py-3 text-sm font-bold text-white">
                                    <span className="inline-flex items-center gap-1.5">
                                       {l.borrower?.username ?? '—'}
                                       {l.market === 'ID' ? <IndonesiaBadge compact /> : null}
                                    </span>
                                 </td>
                                 <td className="whitespace-nowrap px-4 py-3 text-right text-sm font-black text-white">
                                    {money(l.loan_amount)} <span className="font-bold text-[#a89bb8]">→</span>{' '}
                                    <span className="text-emerald-300">{money(l.total_repayment_amount)}</span>
                                 </td>
                                 <td className="px-4 py-3 text-right text-sm font-bold text-[#cfc6dd]">
                                    {l.repaid_amount == null ? '—' : money(l.repaid_amount)}
                                 </td>
                                 <td className="px-4 py-3 text-sm font-medium text-[#a89bb8]">
                                    {dueNote ? (
                                       <span className={`block font-black ${overdue ? 'text-red-300' : 'text-white'}`}>{dueNote}</span>
                                    ) : null}
                                    {part ? <span className="block font-bold">{part}</span> : null}
                                    <AdminDeadline dueDate={part ? (dueNow(l) ?? l.due_date) : l.due_date} dueTimezone={l.due_timezone} />
                                 </td>
                                 <td className="px-4 py-3 text-right">
                                    <span className="inline-flex items-center justify-end gap-2">
                                       {status === 'requested' ? (
                                          <button
                                             type="button"
                                             onClick={() => setRemoving(l)}
                                             title="Remove this request and tell the borrower why"
                                             className="rounded-full bg-red-900/50 px-3 py-1 text-xs font-black uppercase text-red-300"
                                          >
                                             Remove
                                          </button>
                                       ) : null}
                                       <button
                                          type="button"
                                          aria-expanded={open}
                                          aria-label={open ? 'Show less' : 'Show more'}
                                          title="Tracking, lender, requested date, test tag"
                                          onClick={() => setOpenId(open ? null : l.id)}
                                          className="rounded-full bg-[#241044] px-3 py-1 text-xs font-black text-[#a89bb8]"
                                       >
                                          {open ? '▴' : '▾'}
                                       </button>
                                    </span>
                                 </td>
                              </tr>
                              {open ? (
                                 <tr className="bg-[#150730]">
                                    <td colSpan={6} className="px-4 pb-4 pt-0">
                                       <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-[#2a1453] bg-[#1c0a3a] px-4 py-3 text-sm font-bold text-[#a89bb8]">
                                          <span>
                                             Tracking <span className="font-mono text-[#cfc6dd]">{l.tracking_id}</span>
                                          </span>
                                          <span>
                                             Lender <span className="text-white">{l.lender?.username ?? '—'}</span>
                                          </span>
                                          <span>
                                             Interest <span className="text-white">{money(l.total_repayment_amount - l.loan_amount)}</span>
                                          </span>
                                          <span>
                                             Requested <span className="text-white">{shortDate(l.created_at)}</span>
                                          </span>
                                          <button
                                             type="button"
                                             onClick={() => toggleTest(l)}
                                             disabled={busy === l.id}
                                             title={l.is_test ? 'Marked as test — click to mark real' : 'Real loan — click to mark as test'}
                                             className={`rounded-full px-3 py-1 text-xs font-black uppercase disabled:opacity-50 ${l.is_test ? 'bg-amber-900/50 text-amber-300' : 'bg-[#241044] text-[#a89bb8]'}`}
                                          >
                                             {l.is_test ? 'Test' : 'Real'}
                                          </button>
                                       </div>
                                    </td>
                                 </tr>
                              ) : null}
                           </Fragment>
                        );
                     })}
                  </tbody>
               </table>
            </div>
         ) : (
            <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-xl font-black text-[#a89bb8]">
               {loading ? 'Loading loans…' : 'No loans match.'}
            </div>
         )}

         {removing ? (
            <RemoveLoanRequestDialog
               loan={removing}
               onClose={() => setRemoving(null)}
               onRemoved={() => setLoans((prev) => prev.filter((row) => row.id !== removing.id))}
            />
         ) : null}
      </div>
   );
}

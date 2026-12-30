'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronDown, FlaskConical, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import IndonesiaBadge from '@/components/IndonesiaBadge';

import { ADMIN_STATUS_META, type AdminStatus, deriveLoanStatus } from '@/app/admin/adminStatus';
import { BentoPhoto, BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { BentoChips, BentoFold, BentoPageHead } from '@/app/admin/bento/BentoPage';
import { directoryNames, partyName } from '@/app/admin/directoryLoanFilter';
import { dueNow, partText } from '@/app/admin/lateRule';
import LoanBehaviourExport from '@/app/admin/LoanBehaviourExport';
import { countAdminLoans, LOAN_READ_LIMIT } from '@/app/admin/loanExplorerCount';
import { cappedNote, dueWording, LOAN_SORTS, type LoanSort, sortLoans, summarizeLoans } from '@/app/admin/loanExplorerModel';
import { countsLate, labelOf, loadLoanLabels, type LoanLabels, NO_LABELS, NOT_COUNTED_VIEW } from '@/app/admin/loanLabels';
import { LoanCode, MoneyNote } from '@/app/admin/moneyLook';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useKeepInAddress } from '@/app/admin/trail/useKeepInAddress';
import { AdminLiveRow, useAdminLiveReload } from '@/app/admin/useAdminLive';
import { DEFAULT_LOAN_TIMEZONE, formatDeadlineForViewer, getLoanTimezone } from '@/lib/loanDeadline';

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

const STATE_TONE: Partial<Record<AdminStatus, BentoTone>> = { overdue: 'bad', repaid: 'good', funded: 'plain', requested: 'plain' };
const SORT_WORDS: Record<LoanSort, string> = { newest: 'Newest first', oldest: 'Oldest first', due: 'By due date' };

export default function LoanExplorerSection({ top }: { /** Shown under the title, over the list: the chart. */ top?: ReactNode }) {
   const [loans, setLoans] = useState<AdminLoanRecord[]>([]);
   const [loading, setLoading] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [params] = useSearchParams();
   const [filter, setFilter] = useState<LoanExplorerStatus>(() => FILTERS.find((f) => f.id === params.get('show'))?.id ?? 'all');
   const [search, setSearch] = useState(() => params.get('find') ?? '');
   const [sortOrder, setSortOrder] = useState<LoanSort>(() => LOAN_SORTS.find((s) => s === params.get('order')) ?? 'newest');
   useKeepInAddress({
      show: filter === 'all' ? '' : filter,
      find: search.trim(),
      order: sortOrder === 'newest' ? '' : sortOrder
   });
   // Loans the database has for this filter; the table reads the newest 500.
   const [total, setTotal] = useState<number | null>(null);
   const [hideTest, setHideTest] = useState(true);
   const [busy, setBusy] = useState<string | null>(null);
   const [removing, setRemoving] = useState<AdminLoanRecord | null>(null);
   // The team's "not counted" marks: such a loan is never in the overdue number, only named next to it. Null = not read yet.
   const [marks, setMarks] = useState<LoanLabels | null>(null);
   const labels = marks ?? NO_LABELS;
   // The one row whose details (tracking, lender, dates, test tag) are open.
   const [openId, setOpenId] = useState<string | null>(null);

   // Another filter can be picked while a read is still under way: only the newest one fills the table.
   const newest = useRef(0);
   const load = useCallback(async (status: LoanExplorerStatus, includeTest: boolean) => {
      newest.current += 1;
      const mine = newest.current;
      setLoading(true);
      setError(null);
      try {
         const [rows, count, read] = await Promise.all([
            listAdminLoans(status, { includeTest, limit: LOAN_READ_LIMIT }),
            countAdminLoans(status, includeTest).catch(() => null),
            // With the loans, never after them: the overdue number would first have the marked loans in it.
            loadLoanLabels().catch(() => null)
         ]);
         if (mine !== newest.current) return;
         setLoans(rows);
         setTotal(count);
         if (read) setMarks(read);
      } catch (err) {
         if (mine === newest.current) setError(err instanceof Error ? err.message : 'Could not load loans.');
      } finally {
         if (mine === newest.current) setLoading(false);
      }
   }, []);

   useEffect(() => {
      void load(filter, !hideTest);
   }, [filter, hideTest, load]);
   // A mark set on another screen only writes to the log, so then just the marks are read again.
   useAdminLiveReload(['admin_audit_logs'], () =>
      loadLoanLabels()
         .then(setMarks)
         .catch(() => undefined)
   );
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
                 ...directoryNames(l.borrower),
                 ...directoryNames(l.lender),
                 l.borrower_wallet,
                 l.lender_wallet,
                 l.reason,
                 // "indonesia" / "🇮🇩" finds the Indonesia-track loans.
                 l.market === 'ID' ? 'indonesia 🇮🇩' : null
              ];
              return fields.some((f) => (f ?? '').toLowerCase().includes(q));
           });
      return sortLoans(filtered, sortOrder);
   }, [loans, search, sortOrder]);

   const capped = cappedNote(total, loans.length, LOAN_READ_LIMIT);
   const trail = useMemo(() => ({ label: 'All loans', ids: shown.map((l) => l.borrower_user_id) }), [shown]);

   // One line over the table: every loan that matches the filter and the search. Parts at zero are left out.
   const summaryParts = useMemo(() => {
      const summary = summarizeLoans(shown);
      const leftOut = summarizeLoans(shown.filter((loan) => !countsLate(loan, labels))).overdue;
      const overdue = summary.overdue - leftOut;
      return {
         parts: [
            overdue ? { figure: String(overdue), words: 'overdue', tone: 'bad' } : null,
            leftOut ? { figure: String(leftOut), words: 'late, not counted' } : null,
            summary.active ? { figure: String(summary.active), words: 'active' } : null,
            summary.requested ? { figure: String(summary.requested), words: 'requested' } : null,
            summary.repaid ? { figure: String(summary.repaid), words: 'paid back' } : null,
            summary.outNow > 0 ? { figure: money(summary.outNow), words: 'still out', tone: 'nori' } : null
         ].filter((part): part is { figure: string; words: string; tone?: string } => part !== null),
         marksMissing: Boolean(overdue && !marks)
      };
   }, [shown, labels, marks]);

   return (
      <section className="bento money" data-testid="all-loans">
         <BentoPageHead
            help="Every loan: requested, active, paid back or not paid back. Pick a group, search, or tap a row for its details."
            loading={loading}
            onRefresh={() => void load(filter, !hideTest)}
            tab="loans"
            title="Loans"
         />
         {top}

         <section className="money-section">
            <header>
               <h2>
                  All loans <span className="money-count">{shown.length}</span>
               </h2>
            </header>
            <BentoChips chips={FILTERS} label="Which loans" onPick={setFilter} picked={filter} />
            <div className="money-tools">
               <label className="money-search">
                  <span className="sr-only">Search the loans</span>
                  <Search aria-hidden strokeWidth={2.4} />
                  <input
                     className="bento-field"
                     onChange={(e) => setSearch(e.target.value)}
                     placeholder="Search a name, wallet, reason or loan code"
                     value={search}
                  />
               </label>
               <label className="money-pick">
                  Order
                  <select onChange={(e) => setSortOrder(e.target.value as LoanSort)} value={sortOrder}>
                     {LOAN_SORTS.map((order) => (
                        <option key={order} value={order}>
                           {SORT_WORDS[order]}
                        </option>
                     ))}
                  </select>
               </label>
               <button aria-pressed={!hideTest} className="money-switch" onClick={() => setHideTest((v) => !v)} type="button">
                  <FlaskConical aria-hidden strokeWidth={2.4} />
                  {hideTest ? 'Test data hidden' : 'Showing test data'}
               </button>
            </div>

            {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
            {summaryParts.marksMissing ? (
               <MoneyNote tone="warn">Could not read the “not counted” marks, so those loans are in the overdue number for now.</MoneyNote>
            ) : null}
            {capped ? <MoneyNote tone="warn">{capped}</MoneyNote> : null}

            {summaryParts.parts.length ? (
               <p className="money-sum" data-testid="loans-summary">
                  {summaryParts.parts.map((part) => (
                     <span data-tone={part.tone} key={part.words}>
                        <b>{part.figure}</b> {part.words}
                     </span>
                  ))}
               </p>
            ) : null}

            {shown.length ? (
               <ul className="money-rows">
                  {shown.map((l) => {
                     const status = deriveLoanStatus(l);
                     const overdue = status === 'overdue';
                     const dueNote = dueWording(status, dueNow(l), l.due_timezone);
                     const part = status === 'requested' || status === 'repaid' ? null : partText(l);
                     const mark = labelOf(l, labels)?.notCounted;
                     const open = openId === l.id;
                     const dueAt = part ? (dueNow(l) ?? l.due_date) : l.due_date;
                     // The day only on the row ("Dec 26"); the clock time is in the opened part.
                     const dueDay =
                        dueAt && !Number.isNaN(new Date(dueAt).getTime())
                           ? formatDeadlineForViewer(
                                dueAt,
                                getLoanTimezone({ dueTimezone: l.due_timezone }, DEFAULT_LOAN_TIMEZONE)
                             ).borrower.split(',')[0]
                           : 'No date';
                     const name = partyName(l.borrower, 'No name');
                     const username = l.borrower?.username && l.borrower.username !== name ? `@${l.borrower.username}` : null;
                     return (
                        <li
                           className="money-row money-loan"
                           data-loan={l.id}
                           data-open={open ? '' : undefined}
                           data-tone={overdue && !mark ? 'late' : undefined}
                           key={l.id}
                        >
                           <BentoPhoto className="money-row-lead money-row-photo" name={name} trail={trail} userId={l.borrower_user_id} />
                           <div className="money-row-who">
                              <h3>
                                 <PersonLink trail={trail} userId={l.borrower_user_id}>
                                    {name}
                                 </PersonLink>{' '}
                                 {l.market === 'ID' ? <IndonesiaBadge compact /> : null}
                              </h3>
                              {username ? <p>{username}</p> : null}
                           </div>
                           <div className="money-loan-state">
                              <AdminLiveRow className="rounded-xl" ids={[l.id]}>
                                 <BentoState tone={STATE_TONE[status] ?? 'plain'}>{ADMIN_STATUS_META[status].label}</BentoState>
                              </AdminLiveRow>
                              {mark ? (
                                 <span className="money-tag" data-tone="ask" title={NOT_COUNTED_VIEW[mark].title}>
                                    {NOT_COUNTED_VIEW[mark].label}, not counted
                                 </span>
                              ) : null}
                              {l.is_test ? <span className="money-tag">Test</span> : null}
                           </div>
                           <div className="money-row-amount">
                              <span
                                 aria-label={`${money(l.loan_amount)} lent, ${money(l.total_repayment_amount)} to repay`}
                                 className="money-num"
                                 role="text"
                              >
                                 {money(l.loan_amount)} → {money(l.total_repayment_amount)}
                              </span>
                              {Number(l.repaid_amount ?? 0) > 0 ? <small>repaid {money(l.repaid_amount)}</small> : null}
                           </div>
                           <div className="money-loan-due" data-tone={overdue ? 'bad' : undefined}>
                              {dueNote ? <b>{dueNote}</b> : null}
                              <span>{dueDay}</span>
                           </div>
                           <div className="money-row-acts">
                              {status === 'requested' ? (
                                 <button
                                    className="bento-btn"
                                    data-kind="bad"
                                    onClick={() => setRemoving(l)}
                                    title="Remove this request and tell the borrower why"
                                    type="button"
                                 >
                                    Remove
                                 </button>
                              ) : null}
                              <button
                                 aria-expanded={open}
                                 aria-label={open ? 'Show less' : 'Show more'}
                                 className="bento-btn"
                                 onClick={() => setOpenId(open ? null : l.id)}
                                 title="Due time, loan code, lender, requested date, test tag"
                                 type="button"
                              >
                                 More
                                 <ChevronDown aria-hidden className={`size-[18px] ${open ? 'rotate-180' : ''}`} strokeWidth={2.6} />
                              </button>
                           </div>
                           {open ? (
                              <div className="money-row-panel">
                                 <dl className="money-facts">
                                    <div>
                                       <dt>Due</dt>
                                       <dd>
                                          <AdminDeadline dueDate={dueAt} dueTimezone={l.due_timezone} />
                                          {part ? <span className="block">{part}</span> : null}
                                       </dd>
                                    </div>
                                    <div>
                                       <dt>Repaid</dt>
                                       <dd>{l.repaid_amount == null ? 'Nothing yet' : money(l.repaid_amount)}</dd>
                                    </div>
                                    <div>
                                       <dt>Lender</dt>
                                       <dd>
                                          <PersonLink className="hover:underline" userId={l.lender_user_id}>
                                             {partyName(l.lender)}
                                          </PersonLink>
                                       </dd>
                                    </div>
                                    <div>
                                       <dt>Interest</dt>
                                       <dd>{money(l.total_repayment_amount - l.loan_amount)}</dd>
                                    </div>
                                    <div>
                                       <dt>Requested</dt>
                                       <dd>{shortDate(l.created_at)}</dd>
                                    </div>
                                    <div>
                                       <dt>Counts as</dt>
                                       <dd>
                                          <button
                                             className="bento-btn"
                                             disabled={busy === l.id}
                                             onClick={() => toggleTest(l)}
                                             title={
                                                l.is_test ? 'Marked as test. Tap to mark it real.' : 'A real loan. Tap to mark it as test.'
                                             }
                                             type="button"
                                          >
                                             {l.is_test ? 'Test' : 'Real'}
                                          </button>
                                       </dd>
                                    </div>
                                 </dl>
                                 <LoanCode code={l.tracking_id} />
                              </div>
                           ) : null}
                        </li>
                     );
                  })}
               </ul>
            ) : loading ? (
               <p className="bento-tray money-wait" role="status">
                  <span aria-hidden />
                  Loading loans
               </p>
            ) : (
               <p className="bento-tray money-none">No loans match.</p>
            )}
         </section>

         <BentoFold art="folder" hint="One row per loan, as a file" title="Download loan data">
            <LoanBehaviourExport />
         </BentoFold>

         {removing ? (
            <RemoveLoanRequestDialog
               loan={removing}
               onClose={() => setRemoving(null)}
               onRemoved={() => setLoans((prev) => prev.filter((row) => row.id !== removing.id))}
            />
         ) : null}
      </section>
   );
}

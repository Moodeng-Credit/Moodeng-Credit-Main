'use client';

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import {
   addFacilityLoan,
   addLedgerEntry,
   type CreditLineData,
   deleteLedgerEntry,
   loadCreditLine,
   removeFacilityLoan,
   setFacilityLoanRationale
} from '@/app/admin/adminFinance';
import BitrepoReturnCard from '@/app/admin/BitrepoReturnCard';
import { CreditLineChart } from '@/app/admin/charts/lazyCharts';
import {
   buildFacilityLoans,
   daysBetween,
   directReturnsToRecord,
   draftRationale,
   facilityExceptions,
   type FacilityLoan,
   facilityReturnDue,
   facilitySummary,
   type LedgerKind,
   lenderLoanRows,
   manilaDate,
   reportingPeriods,
   toCsv
} from '@/app/admin/creditLineModel';
import {
   Chips,
   DoNowRow,
   Panel,
   pct,
   Pill,
   primaryButton,
   secondaryButton,
   SplitBar,
   Stat,
   Tabs,
   type Tone,
   TxLinks,
   usd,
   usdcBase
} from '@/app/admin/creditLineUi';
import FeeDiscountReserveSection from '@/app/admin/FeeDiscountReserveSection';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { useVaultLoans, type VaultLoansState } from '@/app/admin/useVaultLoans';
import VaultLoansCard from '@/app/admin/VaultLoansCard';
import { BITREPO_RETURN_ADDRESS } from '@/lib/web3/bitrepoReturn';
import { BITREPO_VAULT_URL } from '@/lib/web3/bitrepoVault';

// Admin → Finance → Credit line. Top: what to do now, then the two money pots side by side (the BitRepo vault,
// and the original advance being paid back). Below, one tab at a time: vault loans, the advance send-back,
// the lender's monthly report (every loan, its txs and approval reason), the fund-flow ledger, the fee
// discount reserve. Exports use private borrower IDs only.

const LEDGER_KINDS: LedgerKind[] = [
   'advance',
   'transfer',
   'draw',
   'disbursement',
   'repayment',
   'interest_payment',
   'principal_return',
   'fee',
   'other'
];
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');

type TabId = 'vault' | 'advance' | 'report' | 'ledger' | 'reserve';
type LoanFilter = 'all' | 'Current' | 'Late' | 'Closed';

function download(name: string, rows: unknown[][]) {
   const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
   const url = URL.createObjectURL(blob);
   const a = document.createElement('a');
   a.href = url;
   a.download = name;
   a.click();
   URL.revokeObjectURL(url);
}

export default function CreditLineSection() {
   const [data, setData] = useState<CreditLineData | null>(null);
   const [facilityId, setFacilityId] = useState<string | undefined>();
   const [error, setError] = useState<string | null>(null);
   const vault = useVaultLoans();

   const load = useCallback(async () => {
      setError(null);
      try {
         setData(await loadCreditLine(facilityId));
      } catch (err) {
         setError((err as { message?: string })?.message ?? 'Could not load the credit line.');
      }
   }, [facilityId]);

   useEffect(() => {
      void load();
   }, [load]);

   // Live: new facility loans and repayments show up without a refresh.
   useAdminLiveReload(['loans'], load);

   if (error && !data) return <p className="text-red-300">{error}</p>;
   if (!data) return <p className="text-[#a89bb8]">Loading…</p>;
   if (!data.facility) return <p className="text-[#a89bb8]">No credit facility set up yet.</p>;
   return <CreditLineDashboard data={data} onFacility={setFacilityId} reload={load} vault={vault} />;
}

export function CreditLineDashboard({
   data,
   vault,
   reload,
   onFacility
}: {
   data: CreditLineData;
   vault: VaultLoansState;
   reload: () => Promise<void>;
   onFacility: (id: string) => void;
}) {
   const today = manilaDate(new Date().toISOString());
   const facility = data.facility!;
   const [asOf, setAsOf] = useState(today);
   const [tab, setTab] = useState<TabId>('vault');
   const [loanFilter, setLoanFilter] = useState<LoanFilter>('all');
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);

   const loans = useMemo(() => buildFacilityLoans(data.loans, data.ledger, asOf), [data, asOf]);
   const summary = useMemo(() => facilitySummary(facility, loans, data.ledger, asOf), [facility, data, loans, asOf]);
   const periods = useMemo(() => reportingPeriods(facility, today), [facility, today]);
   const currentPeriod = periods.find((p) => asOf >= p.start && asOf <= p.end) ?? periods[periods.length - 1];
   const reportPeriod = periods.find((p) => today >= p.start && today <= p.end) ?? periods[periods.length - 1];
   const pastMonthsInterest = useMemo(() => {
      const thisMonth = asOf.slice(0, 7);
      const owedPast = summary.interest.filter((m) => m.month < thisMonth).reduce((s, m) => s + m.interest, 0);
      return Math.max(0, owedPast - summary.interestPaid);
   }, [summary, asOf]);
   const exceptions = useMemo(() => facilityExceptions(facility, loans, pastMonthsInterest), [facility, loans, pastMonthsInterest]);
   // The original advance (loans lent from it, not the vault): what goes back to BitRepo.
   const due = useMemo(() => facilityReturnDue(facility, loans, data.ledger), [facility, loans, data.ledger]);
   const toRecord = useMemo(() => directReturnsToRecord(loans, data.ledger, BITREPO_RETURN_ADDRESS), [loans, data.ledger]);
   const toRecordTotal = toRecord.reduce((s, r) => s + r.amount, 0);

   const run = async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
         await fn();
         await reload();
      } catch (err) {
         setError((err as { message?: string })?.message ?? 'Save failed.');
      } finally {
         setBusy(false);
      }
   };

   const openLoans = (filter: LoanFilter) => {
      setLoanFilter(filter);
      setTab('report');
   };

   // ── What to do now ──
   const reportDays = reportPeriod ? daysBetween(today, reportPeriod.due) : null;
   const doNow: ReactNode[] = [];
   if (vault.waiting.length) {
      doNow.push(
         <DoNowRow
            action={
               vault.payable.length ? (
                  <button className={primaryButton} disabled={vault.payingId !== null} onClick={() => void vault.payAll()} type="button">
                     {vault.payingId === 'all' ? 'Paying…' : 'Pay all'}
                  </button>
               ) : !vault.address ? (
                  <button className={primaryButton} onClick={() => vault.connect?.()} type="button">
                     Connect wallet
                  </button>
               ) : (
                  <span className="text-xs text-amber-300">Connect the lending wallet {short(vault.waiting[0].row.lender_wallet)}</span>
               )
            }
            amount={usdcBase(vault.waitingTotal)}
            detail="Borrowers paid the lending wallet. Until it reaches the vault, BitRepo sees them unpaid and interest keeps running."
            key="vault"
            title={`Pay the vault for ${vault.waiting.length} repaid loan${vault.waiting.length === 1 ? '' : 's'}`}
            tone="warn"
         />
      );
   }
   if (toRecord.length) {
      doNow.push(
         <DoNowRow
            action={
               <button className={secondaryButton} onClick={() => setTab('advance')} type="button">
                  Record
               </button>
            }
            amount={usd(toRecordTotal)}
            detail="Borrowers paid BitRepo directly. Write them to the ledger so the send-back figure is right."
            key="record"
            title={`${toRecord.length} repayment${toRecord.length === 1 ? '' : 's'} to BitRepo not recorded`}
            tone="warn"
         />
      );
   } else if (due.total > 0) {
      doNow.push(
         <DoNowRow
            action={
               <button className={secondaryButton} onClick={() => setTab('advance')} type="button">
                  Review
               </button>
            }
            amount={usd(due.total)}
            detail={`Principal ${usd(due.principalDue)} + interest ${usd(due.interestDue)}, from the original advance.`}
            key="send"
            title="Send back to BitRepo"
            tone="warn"
         />
      );
   }
   if (summary.overdue) {
      doNow.push(
         <DoNowRow
            action={
               <button className={secondaryButton} onClick={() => openLoans('Late')} type="button">
                  See loans
               </button>
            }
            key="late"
            detail="Every credit line loan past its due date, also the ones marked “not counted” on Collect."
            title={`${summary.overdue} loan${summary.overdue === 1 ? '' : 's'} overdue`}
            tone="bad"
         />
      );
   }
   if (reportPeriod && reportDays != null && reportDays >= 0 && reportDays <= 7) {
      doNow.push(
         <DoNowRow
            action={
               <button className={secondaryButton} onClick={() => setTab('report')} type="button">
                  Open report
               </button>
            }
            detail={`Covers ${reportPeriod.start} → ${reportPeriod.end}`}
            key="report"
            title={`Lender report due ${reportDays === 0 ? 'today' : `in ${reportDays} day${reportDays === 1 ? '' : 's'}`} (${reportPeriod.due})`}
            tone="info"
         />
      );
   }

   const vaultOut = Number(vault.out) / 1e6;
   const vaultAvailable = vault.available == null ? null : Number(vault.available) / 1e6;
   const filteredLoans = loans.filter((l) => loanFilter === 'all' || l.status === loanFilter);

   return (
      <div className="space-y-6">
         {/* Header: whose money, the rate, where to look on BitRepo, which wallet is connected. */}
         <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-[#a89bb8]">
               {data.facilities.length > 1 ? (
                  <select
                     className="rounded-lg bg-[#12052a] px-3 py-1.5 text-white"
                     onChange={(e) => onFacility(e.target.value)}
                     value={facility.id}
                  >
                     {data.facilities.map((f) => (
                        <option key={f.id} value={f.id}>
                           {f.name}
                        </option>
                     ))}
                  </select>
               ) : (
                  <span className="font-bold text-white">{facility.name}</span>
               )}
               <span>· {facility.lender_name}</span>
               <Pill tone="info">{pct(facility.annual_rate)} / yr</Pill>
            </div>
            <div className="flex items-center gap-3 text-sm">
               <a className="text-[#b99cff] underline" href={BITREPO_VAULT_URL} rel="noreferrer" target="_blank">
                  Open vault on BitRepo ↗
               </a>
               {vault.address ? (
                  <Pill tone="good">Wallet {short(vault.address)}</Pill>
               ) : (
                  <button
                     className="rounded-full border border-[#2a1453] px-3 py-1 text-xs font-bold text-[#b99cff]"
                     onClick={() => vault.connect?.()}
                     type="button"
                  >
                     Connect wallet
                  </button>
               )}
            </div>
         </div>

         {error ? <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p> : null}

         <Panel aside={doNow.length ? <Pill tone="warn">{doNow.length}</Pill> : null} title="Do now">
            {doNow.length ? (
               <ul>{doNow}</ul>
            ) : (
               <p className="text-sm font-bold text-emerald-300">All square. Nothing to pay, send or record.</p>
            )}
         </Panel>

         <CreditLineChart facilityId={facility.id} />

         <div className="grid gap-4 lg:grid-cols-2">
            <Panel aside={<span className="text-xs text-[#a89bb8]">live on Base</span>} title="BitRepo vault">
               <div className="grid grid-cols-2 gap-4">
                  <Stat big label="Lent out" sub={`${vault.rows.length} vault loans in total`} value={vault.loaded ? usd(vaultOut) : '…'} />
                  <Stat big label="Available to draw" tone="good" value={vaultAvailable == null ? '…' : usd(vaultAvailable)} />
                  <Stat
                     label="Repaid, not passed on"
                     tone={vault.waitingTotal > 0n ? 'warn' : 'good'}
                     value={vault.loaded ? usdcBase(vault.waitingTotal) : '…'}
                  />
                  <Stat
                     label="Late in the vault"
                     tone={vault.lateCount ? 'bad' : 'good'}
                     value={vault.loaded ? String(vault.lateCount) : '…'}
                  />
               </div>
               {vault.loaded && vaultAvailable != null ? (
                  <div className="mt-5">
                     <SplitBar
                        parts={[
                           { label: 'Lent out', value: vaultOut, className: 'bg-[#8336f0]' },
                           { label: 'Available', value: vaultAvailable, className: 'bg-emerald-500' }
                        ]}
                     />
                  </div>
               ) : null}
            </Panel>

            <Panel
               aside={<span className="text-xs text-[#a89bb8]">{usd(summary.advanced)} advance, older loans</span>}
               title="Original advance"
            >
               <div className="grid grid-cols-2 gap-4">
                  <Stat
                     big
                     label="Left to send back"
                     sub={due.total > 0 ? `${usd(due.principalDue)} principal + ${usd(due.interestDue)} interest` : 'nothing due now'}
                     tone={due.total > 0 ? 'warn' : 'good'}
                     value={usd(due.total)}
                  />
                  <Stat big label="Already sent back" value={usd(due.principalReturned + due.interestPaid)} />
                  <Stat
                     label="Still with borrowers"
                     sub={`${due.openLoans} open loan${due.openLoans === 1 ? '' : 's'}, they repay BitRepo directly`}
                     value={usd(due.stillOut)}
                  />
                  <Stat
                     label="Repaid, not recorded"
                     tone={toRecord.length ? 'warn' : 'good'}
                     sub={toRecord.length ? `${toRecord.length} repayment${toRecord.length === 1 ? '' : 's'}` : undefined}
                     value={usd(toRecordTotal)}
                  />
               </div>
               <div className="mt-5">
                  <SplitBar
                     parts={[
                        { label: 'Returned', value: due.principalReturned, className: 'bg-emerald-500' },
                        { label: 'With borrowers', value: due.stillOut, className: 'bg-[#8336f0]' },
                        { label: 'To send', value: due.principalDue, className: 'bg-amber-500' }
                     ]}
                  />
               </div>
            </Panel>
         </div>

         <div>
            <Tabs
               active={tab}
               onChange={setTab}
               tabs={[
                  { id: 'vault', label: 'Vault loans', count: vault.rows.length, alert: vault.waiting.length > 0 },
                  { id: 'advance', label: 'Send back to BitRepo', count: toRecord.length || undefined, alert: toRecord.length > 0 },
                  { id: 'report', label: 'Lender report', count: loans.length },
                  { id: 'ledger', label: 'Ledger', count: data.ledger.length },
                  { id: 'reserve', label: 'Fee reserve' }
               ]}
            />
            <div className="pt-5">
               {tab === 'vault' ? <VaultLoansCard today={today} vault={vault} /> : null}

               {tab === 'advance' ? <BitrepoReturnCard facility={facility} ledger={data.ledger} loans={loans} onChanged={reload} /> : null}

               {tab === 'report' ? (
                  <ReportTab
                     asOf={asOf}
                     busy={busy}
                     currentPeriod={currentPeriod}
                     data={data}
                     exceptions={exceptions}
                     filteredLoans={filteredLoans}
                     loanFilter={loanFilter}
                     loans={loans}
                     pastMonthsInterest={pastMonthsInterest}
                     periods={periods}
                     run={run}
                     setAsOf={setAsOf}
                     setLoanFilter={setLoanFilter}
                     summary={summary}
                     today={today}
                  />
               ) : null}

               {tab === 'ledger' ? <LedgerTab busy={busy} data={data} run={run} setError={setError} /> : null}

               {/* Fee discount reserve (spec 6k): approve, status, waiting top-ups. */}
               {tab === 'reserve' ? <FeeDiscountReserveSection /> : null}
            </div>
         </div>
      </div>
   );
}

// ── Lender report: the figures, what's outside the agreement, every loan ──

function ReportTab({
   data,
   loans,
   filteredLoans,
   summary,
   exceptions,
   periods,
   currentPeriod,
   asOf,
   setAsOf,
   today,
   loanFilter,
   setLoanFilter,
   pastMonthsInterest,
   busy,
   run
}: {
   data: CreditLineData;
   loans: FacilityLoan[];
   filteredLoans: FacilityLoan[];
   summary: ReturnType<typeof facilitySummary>;
   exceptions: ReturnType<typeof facilityExceptions>;
   periods: Array<{ start: string; end: string; due: string }>;
   currentPeriod: { start: string; end: string; due: string } | undefined;
   asOf: string;
   setAsOf: (d: string) => void;
   today: string;
   loanFilter: LoanFilter;
   setLoanFilter: (f: LoanFilter) => void;
   pastMonthsInterest: number;
   busy: boolean;
   run: (fn: () => Promise<void>) => Promise<void>;
}) {
   const facility = data.facility!;
   const [showAllExceptions, setShowAllExceptions] = useState(false);
   const [addLoanId, setAddLoanId] = useState('');
   const fileBase = facility.name.replace(/\s+/g, '_');

   const exportLoans = () => download(`${fileBase}_loans_${asOf}.csv`, lenderLoanRows(loans, asOf));
   const exportLedger = () =>
      download(`${fileBase}_ledger_${asOf}.csv`, [
         ['Date/time (Manila)', 'Kind', 'Description', 'From', 'To', 'Amount (USDC)', 'Tx hash'],
         ...data.ledger.map((r) => [manilaDate(r.occurred_at), r.kind, r.description, r.from_label, r.to_label, r.amount_usd, r.tx_hash]),
         ...loans.flatMap((l) => [
            ...l.disbursementTxs
               .filter((tx) => (l.hash ?? []).includes(tx))
               .map((tx) => [
                  l.fundedDate,
                  'disbursement',
                  `${l.tracking_id} (${l.privateId})`,
                  'Lending wallet',
                  l.privateId,
                  -Number(l.loan_amount),
                  tx
               ]),
            ...l.repaymentTxs
               .filter((tx) => (l.hash ?? []).includes(tx))
               .map((tx) => [
                  l.repaidDate ?? '',
                  'repayment',
                  `${l.tracking_id} (${l.privateId})`,
                  l.privateId,
                  'Lending wallet',
                  Number(l.total_repayment_amount),
                  tx
               ])
         ])
      ]);
   const exportSummary = () =>
      download(`${fileBase}_summary_${asOf}.csv`, [
         ['Facility', facility.name],
         ['Lender', facility.lender_name],
         ['Reporting period', currentPeriod ? `${currentPeriod.start} to ${currentPeriod.end}` : ''],
         ['As of', asOf],
         ['Interest rate (simple, actual/365, on deployed principal)', pct(facility.annual_rate)],
         ['Advance received', summary.advanced],
         ['Total disbursed', summary.disbursed],
         ['Principal repaid by borrowers', summary.principalRepaid],
         ['Deployed principal (lent out)', summary.deployed],
         ['Unallocated funds', summary.unallocated],
         ['Principal owed to lender', summary.principalOwed],
         ...summary.interest.map((m) => [`Interest accrued ${m.month}`, m.interest.toFixed(4)]),
         ['Interest paid', summary.interestPaid],
         ['Interest owed', summary.interestOwed.toFixed(4)],
         ['Open loans', summary.openLoans],
         ['Overdue loans', summary.overdue],
         [],
         ['Exceptions'],
         ...exceptions.map((e) => [e.privateId ?? '', e.message])
      ]);

   const shownExceptions = showAllExceptions ? exceptions : exceptions.slice(0, 4);
   const count = (s: LoanFilter) => (s === 'all' ? loans.length : loans.filter((l) => l.status === s).length);

   return (
      <div className="space-y-5">
         <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-xs font-bold uppercase tracking-wide text-[#a89bb8]">
               Report period
               <select
                  className="mt-1 rounded-lg bg-[#12052a] px-3 py-2 text-sm font-normal normal-case tracking-normal text-white"
                  onChange={(e) => {
                     const p = periods[Number(e.target.value)];
                     setAsOf(p.end < today ? p.end : today);
                  }}
                  value={currentPeriod ? periods.indexOf(currentPeriod) : 0}
               >
                  {periods.map((p, i) => (
                     <option key={p.start} value={i}>
                        {p.start} → {p.end} (due {p.due})
                     </option>
                  ))}
               </select>
            </label>
            <label className="flex flex-col text-xs font-bold uppercase tracking-wide text-[#a89bb8]">
               Data as of
               <input
                  className="mt-1 rounded-lg bg-[#12052a] px-3 py-2 text-sm font-normal text-white"
                  onChange={(e) => setAsOf(e.target.value)}
                  type="date"
                  value={asOf}
               />
            </label>
            <div className="ml-auto flex flex-wrap gap-2">
               <button className={primaryButton} onClick={exportLoans} type="button">
                  Loans CSV (for lender)
               </button>
               <button className={secondaryButton} onClick={exportLedger} type="button">
                  Ledger CSV
               </button>
               <button className={secondaryButton} onClick={exportSummary} type="button">
                  Summary CSV
               </button>
            </div>
         </div>

         <Panel title="Report figures">
            <p className="-mt-2 mb-4 text-xs text-[#a89bb8]">
               As the lender&apos;s report counts them: every facility loan, vault and advance together, against the{' '}
               {usd(facility.commitment_usd, 0)} line.
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
               <Stat label="Advance received" value={usd(summary.advanced)} />
               <Stat label="Lent out now" sub={`${summary.openLoans} open loans`} value={usd(summary.deployed)} />
               <Stat label="Disbursed in total" sub={`${loans.length} loans`} value={usd(summary.disbursed)} />
               <Stat
                  label="Repaid by borrowers"
                  sub={`+ ${usd(summary.interestCollected)} interest we keep`}
                  value={usd(summary.principalRepaid)}
               />
               <Stat
                  label="Interest accrued"
                  sub={summary.interest.map((m) => `${m.month.slice(5)}: ${usd(m.interest)}`).join(' · ') || 'none yet'}
                  tone={pastMonthsInterest > 0.005 ? 'warn' : 'neutral'}
                  value={usd(summary.interestOwed)}
               />
               <Stat label="Overdue loans" tone={summary.overdue ? 'bad' : 'good'} value={String(summary.overdue)} />
               <Stat
                  label="Next report due"
                  sub={currentPeriod ? `Covers ${currentPeriod.start} → ${currentPeriod.end}` : ''}
                  value={currentPeriod?.due ?? '—'}
               />
               <Stat label="Exceptions" tone={exceptions.length ? 'warn' : 'good'} value={String(exceptions.length)} />
            </div>
         </Panel>

         <Panel
            aside={
               exceptions.length > 4 ? (
                  <button
                     className="text-xs font-bold text-[#b99cff] underline"
                     onClick={() => setShowAllExceptions((v) => !v)}
                     type="button"
                  >
                     {showAllExceptions ? 'Show fewer' : `Show all ${exceptions.length}`}
                  </button>
               ) : null
            }
            title="Outside the agreement"
         >
            {exceptions.length ? (
               <ul className="space-y-1.5 text-sm">
                  {shownExceptions.map((e) => (
                     <li className="flex gap-2 text-[#f2c4c4]" key={`${e.kind}:${e.loanId ?? e.privateId ?? 'all'}:${e.message}`}>
                        {e.privateId ? <span className="w-12 shrink-0 font-bold text-white">{e.privateId}</span> : null}
                        <span>{e.message}</span>
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="text-sm text-emerald-300">Nothing outside the agreement.</p>
            )}
         </Panel>

         <Panel
            aside={
               <Chips
                  active={loanFilter}
                  onChange={setLoanFilter}
                  options={[
                     { id: 'all', label: 'All', count: count('all') },
                     { id: 'Current', label: 'Open', count: count('Current') },
                     { id: 'Late', label: 'Late', count: count('Late') },
                     { id: 'Closed', label: 'Closed', count: count('Closed') }
                  ]}
               />
            }
            title={`Loans (${loans.length})`}
         >
            <LoansTable busy={busy} data={data} loans={filteredLoans} run={run} />
            {data.candidates.length ? (
               <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#2a1453] pt-4">
                  <select
                     className="rounded-lg bg-[#12052a] px-3 py-2 text-sm text-white"
                     onChange={(e) => setAddLoanId(e.target.value)}
                     value={addLoanId}
                  >
                     <option value="">Add a loan funded since {facility.start_date}…</option>
                     {data.candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                           {manilaDate(c.funded_at)} · {usd(c.loan_amount, 0)} · {c.username ?? '?'}{' '}
                           {c.funding_method === 'credit_line' ? '(credit line)' : ''}
                        </option>
                     ))}
                  </select>
                  <button
                     className={primaryButton}
                     disabled={!addLoanId || busy}
                     onClick={() =>
                        run(async () => {
                           await addFacilityLoan(facility.id, addLoanId, null);
                           setAddLoanId('');
                        })
                     }
                     type="button"
                  >
                     Add to {facility.name}
                  </button>
               </div>
            ) : null}
         </Panel>
      </div>
   );
}

const STATUS_PILL: Record<string, Tone> = { Current: 'info', Late: 'bad', Closed: 'good', Restructured: 'warn' };

function LoansTable({
   data,
   loans,
   busy,
   run
}: {
   data: CreditLineData;
   loans: FacilityLoan[];
   busy: boolean;
   run: (fn: () => Promise<void>) => Promise<void>;
}) {
   const facility = data.facility!;
   const [open, setOpen] = useState<string | null>(null);
   const [drafts, setDrafts] = useState<Record<string, string>>({});
   if (!loans.length) return <p className="py-6 text-center text-sm text-[#a89bb8]">Nothing here.</p>;
   return (
      <div className="overflow-x-auto">
         <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-[#a89bb8]">
               <tr>
                  <th className="py-2 pr-3 font-bold">ID</th>
                  <th className="py-2 pr-3 font-bold">Borrower</th>
                  <th className="py-2 pr-3 font-bold">Funded</th>
                  <th className="py-2 pr-3 text-right font-bold">Lent → repay</th>
                  <th className="py-2 pr-3 font-bold">Due</th>
                  <th className="py-2 pr-3 font-bold">Status</th>
                  <th className="py-2 pr-3 font-bold">Checks</th>
                  <th className="py-2" />
               </tr>
            </thead>
            <tbody>
               {loans.map((l) => {
                  const isOpen = open === l.id;
                  const draft = drafts[l.id] ?? l.rationale ?? '';
                  const hist = data.history.get(l.id);
                  const status = l.restructured && l.status !== 'Closed' ? 'Restructured' : l.status;
                  const checks = [
                     l.borrower.kyc_passed ? 'KYC' : null,
                     l.borrower.liveness ? 'Live' : null,
                     l.borrower.facebook_verified ? 'FB' : null,
                     l.borrower.video_call_attended ? 'Call' : null
                  ].filter(Boolean);
                  return (
                     <Fragment key={l.id}>
                        <tr
                           className={`cursor-pointer border-t border-[#2a1453] hover:bg-[#241044] ${isOpen ? 'bg-[#241044]' : ''}`}
                           onClick={() => setOpen(isOpen ? null : l.id)}
                        >
                           <td className="py-2.5 pr-3 font-bold text-white">{l.privateId}</td>
                           <td className="max-w-[180px] truncate py-2.5 pr-3 text-white" title={l.borrower.username ?? ''}>
                              {l.borrower.facebook_name || l.borrower.username}
                           </td>
                           <td className="py-2.5 pr-3 text-[#a89bb8]">{l.fundedDate}</td>
                           <td className="py-2.5 pr-3 text-right tabular-nums text-white">
                              {usd(Number(l.loan_amount))} → {usd(Number(l.total_repayment_amount))}
                           </td>
                           <td className="py-2.5 pr-3 text-[#a89bb8]">
                              {l.dueDate ?? '—'}
                              {l.daysPastDue ? <span className="ml-1 text-red-300">+{l.daysPastDue}d</span> : null}
                           </td>
                           <td className="py-2.5 pr-3">
                              <Pill tone={STATUS_PILL[status] ?? 'neutral'}>{status}</Pill>
                           </td>
                           <td className={`py-2.5 pr-3 text-xs ${l.borrower.kyc_passed ? 'text-[#a89bb8]' : 'text-red-300'}`}>
                              {l.borrower.kyc_passed ? checks.join(' · ') : 'No KYC'}
                           </td>
                           <td className="py-2.5 text-right text-[#a89bb8]">{isOpen ? '▴' : '▾'}</td>
                        </tr>
                        {isOpen ? (
                           <tr className="bg-[#12052a]">
                              <td className="p-4" colSpan={8}>
                                 <div className="grid gap-5 md:grid-cols-[220px_1fr]">
                                    <dl className="space-y-2 text-xs">
                                       <div>
                                          <dt className="text-[#a89bb8]">Tracking ID</dt>
                                          <dd className="font-mono text-white">{l.tracking_id}</dd>
                                       </div>
                                       <div>
                                          <dt className="text-[#a89bb8]">Account</dt>
                                          <dd className="text-white">{l.borrower.username}</dd>
                                       </div>
                                       <div>
                                          <dt className="text-[#a89bb8]">Term · cost</dt>
                                          <dd className="text-white">
                                             {l.termDays} days · {pct(l.impliedCost)}
                                          </dd>
                                       </div>
                                       <div>
                                          <dt className="text-[#a89bb8]">KYC document</dt>
                                          <dd className="text-white">
                                             {l.borrower.kyc_passed ? (l.borrower.kyc_document ?? '(no doc on file)') : 'none'}
                                          </dd>
                                       </div>
                                       <div>
                                          <dt className="text-[#a89bb8]">Disbursed</dt>
                                          <dd>
                                             <TxLinks txs={l.disbursementTxs} />
                                          </dd>
                                       </div>
                                       <div>
                                          <dt className="text-[#a89bb8]">Repaid</dt>
                                          <dd>
                                             {l.status === 'Closed' ? (
                                                <TxLinks txs={l.repaymentTxs} />
                                             ) : (
                                                <span className="text-[#7a6b8f]">—</span>
                                             )}
                                          </dd>
                                       </div>
                                       {l.outstanding ? (
                                          <div>
                                             <dt className="text-[#a89bb8]">Still open</dt>
                                             <dd className="text-white">{usd(l.outstanding)}</dd>
                                          </div>
                                       ) : null}
                                    </dl>
                                    <div>
                                       <p className="text-xs font-bold uppercase tracking-wide text-[#a89bb8]">
                                          Why approved (sent to the lender)
                                       </p>
                                       <textarea
                                          className="mt-1 min-h-28 w-full rounded-lg border border-[#2a1453] bg-[#1a0838] p-3 text-sm text-white"
                                          onChange={(e) => setDrafts((d) => ({ ...d, [l.id]: e.target.value }))}
                                          value={draft}
                                       />
                                       <div className="mt-2 flex flex-wrap gap-2">
                                          <button
                                             className="rounded-full bg-[#8336f0] px-3 py-1 text-xs font-black text-white disabled:opacity-40"
                                             disabled={busy || draft === (l.rationale ?? '')}
                                             onClick={() => run(() => setFacilityLoanRationale(facility.id, l.id, draft))}
                                             type="button"
                                          >
                                             Save
                                          </button>
                                          <button
                                             className="rounded-full border border-[#8336f0] px-3 py-1 text-xs text-white"
                                             onClick={() =>
                                                setDrafts((d) => ({
                                                   ...d,
                                                   [l.id]: draftRationale(
                                                      l,
                                                      hist?.prior ?? 0,
                                                      hist?.repaid ?? 0,
                                                      hist?.late ?? 0,
                                                      hist?.creditLimit ?? null
                                                   )
                                                }))
                                             }
                                             type="button"
                                          >
                                             Draft from data
                                          </button>
                                          <button
                                             className="ml-auto rounded-full border border-red-400 px-3 py-1 text-xs text-red-300"
                                             disabled={busy}
                                             onClick={() => {
                                                if (
                                                   window.confirm(
                                                      `Remove ${l.tracking_id} from ${facility.name}? The loan itself is not changed.`
                                                   )
                                                )
                                                   void run(() => removeFacilityLoan(facility.id, l.id));
                                             }}
                                             type="button"
                                          >
                                             Remove from facility
                                          </button>
                                       </div>
                                    </div>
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
   );
}

// ── Fund-flow ledger ──

function LedgerTab({
   data,
   busy,
   run,
   setError
}: {
   data: CreditLineData;
   busy: boolean;
   run: (fn: () => Promise<void>) => Promise<void>;
   setError: (e: string | null) => void;
}) {
   const facility = data.facility!;
   const [adding, setAdding] = useState(false);
   const [entry, setEntry] = useState({
      occurred_at: '',
      kind: 'draw' as LedgerKind,
      description: '',
      from_label: '',
      to_label: '',
      amount_usd: '',
      tx_hash: ''
   });
   const rows = [...data.ledger].reverse();
   return (
      <Panel
         aside={
            <button className={adding ? secondaryButton : primaryButton} onClick={() => setAdding((v) => !v)} type="button">
               {adding ? 'Cancel' : '+ Add entry'}
            </button>
         }
         title="Fund-flow ledger"
      >
         <p className="-mt-2 mb-4 text-xs text-[#a89bb8]">
            The advance, transfers, draws, interest paid and principal returned, newest first. Loan disbursements and repayments come from
            the loans themselves.
         </p>
         {adding ? (
            <form
               className="mb-5 grid grid-cols-2 gap-2 rounded-xl border border-[#2a1453] bg-[#12052a] p-3 lg:grid-cols-7"
               onSubmit={(e) => {
                  e.preventDefault();
                  const amount = Number(entry.amount_usd);
                  if (!entry.occurred_at || !entry.description.trim() || !Number.isFinite(amount)) {
                     setError('Enter a date, a description and an amount.');
                     return;
                  }
                  void run(async () => {
                     await addLedgerEntry({
                        facility_id: facility.id,
                        occurred_at: new Date(`${entry.occurred_at}:00+08:00`).toISOString(),
                        kind: entry.kind,
                        description: entry.description.trim(),
                        from_label: entry.from_label.trim() || null,
                        to_label: entry.to_label.trim() || null,
                        amount_usd: amount,
                        tx_hash: entry.tx_hash.trim() || null,
                        loan_id: null
                     });
                     setEntry({
                        occurred_at: '',
                        kind: 'draw',
                        description: '',
                        from_label: '',
                        to_label: '',
                        amount_usd: '',
                        tx_hash: ''
                     });
                     setAdding(false);
                  });
               }}
            >
               <input
                  className="rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                  onChange={(e) => setEntry({ ...entry, occurred_at: e.target.value })}
                  type="datetime-local"
                  value={entry.occurred_at}
               />
               <select
                  className="rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                  onChange={(e) => setEntry({ ...entry, kind: e.target.value as LedgerKind })}
                  value={entry.kind}
               >
                  {LEDGER_KINDS.map((k) => (
                     <option key={k} value={k}>
                        {k.replace('_', ' ')}
                     </option>
                  ))}
               </select>
               <input
                  className="rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                  onChange={(e) => setEntry({ ...entry, description: e.target.value })}
                  placeholder="Interest paid for October"
                  value={entry.description}
               />
               <input
                  className="rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                  onChange={(e) => setEntry({ ...entry, from_label: e.target.value })}
                  placeholder="From"
                  value={entry.from_label}
               />
               <input
                  className="rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                  onChange={(e) => setEntry({ ...entry, to_label: e.target.value })}
                  placeholder="To"
                  value={entry.to_label}
               />
               <input
                  className="rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                  onChange={(e) => setEntry({ ...entry, amount_usd: e.target.value })}
                  placeholder="Amount (− = out)"
                  value={entry.amount_usd}
               />
               <div className="flex gap-2">
                  <input
                     className="min-w-0 flex-1 rounded-lg bg-[#1a0838] px-2 py-2 text-sm"
                     onChange={(e) => setEntry({ ...entry, tx_hash: e.target.value })}
                     placeholder="0x tx hash"
                     value={entry.tx_hash}
                  />
                  <button
                     className="rounded-full bg-[#8336f0] px-3 text-sm font-black text-white disabled:opacity-40"
                     disabled={busy}
                     type="submit"
                  >
                     Add
                  </button>
               </div>
            </form>
         ) : null}
         <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
               <thead className="text-xs uppercase tracking-wide text-[#a89bb8]">
                  <tr>
                     <th className="py-2 pr-3 font-bold">When (Manila)</th>
                     <th className="py-2 pr-3 font-bold">Kind</th>
                     <th className="py-2 pr-3 font-bold">Description</th>
                     <th className="py-2 pr-3 font-bold">From → to</th>
                     <th className="py-2 pr-3 text-right font-bold">USDC</th>
                     <th className="py-2 pr-3 font-bold">Tx</th>
                     <th className="py-2" />
                  </tr>
               </thead>
               <tbody>
                  {rows.map((r) => (
                     <tr className="border-t border-[#2a1453]" key={r.id}>
                        <td className="py-2.5 pr-3 text-[#a89bb8]">
                           {new Date(r.occurred_at).toLocaleString('en-PH', {
                              timeZone: 'Asia/Manila',
                              dateStyle: 'medium',
                              timeStyle: 'short'
                           })}
                        </td>
                        <td className="py-2.5 pr-3">
                           <Pill tone="neutral">{r.kind.replace('_', ' ')}</Pill>
                        </td>
                        <td className="py-2.5 pr-3 text-white">{r.description}</td>
                        <td className="py-2.5 pr-3 text-xs text-[#a89bb8]">
                           {r.from_label} → {r.to_label}
                        </td>
                        <td
                           className={`py-2.5 pr-3 text-right font-bold tabular-nums ${r.amount_usd < 0 ? 'text-red-300' : 'text-emerald-300'}`}
                        >
                           {r.amount_usd.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3">{r.tx_hash ? <TxLinks txs={[r.tx_hash]} /> : '—'}</td>
                        <td className="py-2.5 text-right">
                           <button
                              className="text-xs text-red-300 underline"
                              onClick={() => {
                                 if (window.confirm('Delete this ledger entry?')) void run(() => deleteLedgerEntry(r.id));
                              }}
                              type="button"
                           >
                              delete
                           </button>
                        </td>
                     </tr>
                  ))}
               </tbody>
            </table>
         </div>
      </Panel>
   );
}

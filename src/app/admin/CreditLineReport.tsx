'use client';

import { useState } from 'react';

import { ChevronDown, Download } from 'lucide-react';

import { addFacilityLoan, type CreditLineData, removeFacilityLoan, setFacilityLoanRationale } from '@/app/admin/adminFinance';
import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { tileTone, TxList } from '@/app/admin/creditLineLook';
import {
   draftRationale,
   type facilityExceptions,
   type FacilityLoan,
   type facilitySummary,
   lenderLoanRows,
   manilaDate,
   toCsv
} from '@/app/admin/creditLineModel';
import { pct, usd } from '@/app/admin/creditLineUi';
import { dayWords, MoneyNote } from '@/app/admin/moneyLook';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// Money → Credit line → "Lender report": the figures as the lender's report counts them, what is outside the
// agreement, and every loan with its transfers and the reason it was approved. Exports use private borrower IDs only.

export type LoanFilter = 'all' | 'Current' | 'Late' | 'Closed';

function download(name: string, rows: unknown[][]) {
   const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
   const url = URL.createObjectURL(blob);
   const a = document.createElement('a');
   a.href = url;
   a.download = name;
   a.click();
   URL.revokeObjectURL(url);
}

export default function CreditLineReport({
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
   const day = (value: string) => dayWords(value, today);
   const filters: Array<{ id: LoanFilter; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'Current', label: 'Open' },
      { id: 'Late', label: 'Late' },
      { id: 'Closed', label: 'Closed' }
   ];

   return (
      <>
         <div className="money-form">
            <label className="money-field">
               Report period
               <select
                  className="bento-field"
                  onChange={(e) => {
                     const p = periods[Number(e.target.value)];
                     setAsOf(p.end < today ? p.end : today);
                  }}
                  value={currentPeriod ? periods.indexOf(currentPeriod) : 0}
               >
                  {periods.map((p, i) => (
                     <option key={p.start} value={i}>
                        {day(p.start)} to {day(p.end)}, due {day(p.due)}
                     </option>
                  ))}
               </select>
            </label>
            <label className="money-field">
               Data as of
               <input className="bento-field" onChange={(e) => setAsOf(e.target.value)} type="date" value={asOf} />
            </label>
         </div>
         <div className="money-acts">
            <button className="bento-btn" data-kind="ink" onClick={exportLoans} type="button">
               <Download aria-hidden className="size-[18px]" strokeWidth={2.4} />
               Loans CSV (for lender)
            </button>
            <button className="bento-btn" onClick={exportLedger} type="button">
               Ledger CSV
            </button>
            <button className="bento-btn" onClick={exportSummary} type="button">
               Summary CSV
            </button>
         </div>

         <section>
            <h3 className="money-box-title">Report figures</h3>
            <p className="money-dim mb-2">
               As the lender&apos;s report counts them: every facility loan, vault and advance together, against the{' '}
               {usd(facility.commitment_usd, 0)} line.
            </p>
            <StatGrid className="money-tiles-4">
               <Stat label="Advance received">{usd(summary.advanced)}</Stat>
               <Stat label="Lent out now" note={`${summary.openLoans} open loans`}>
                  {usd(summary.deployed)}
               </Stat>
               <Stat label="Disbursed in total" note={`${loans.length} loans`}>
                  {usd(summary.disbursed)}
               </Stat>
               <Stat label="Repaid by borrowers" note={`+ ${usd(summary.interestCollected)} interest we keep`}>
                  {usd(summary.principalRepaid)}
               </Stat>
               <Stat
                  label="Interest accrued"
                  note={summary.interest.map((m) => `${m.month.slice(5)}: ${usd(m.interest)}`).join(' · ') || 'none yet'}
                  tone={tileTone(pastMonthsInterest > 0.005 ? 'warn' : 'neutral')}
               >
                  {usd(summary.interestOwed)}
               </Stat>
               <Stat label="Overdue loans" tone={tileTone(summary.overdue ? 'bad' : 'good')}>
                  {String(summary.overdue)}
               </Stat>
               <Stat
                  label="Next report due"
                  note={currentPeriod ? `Covers ${day(currentPeriod.start)} to ${day(currentPeriod.end)}` : ''}
                  words
               >
                  {currentPeriod ? day(currentPeriod.due) : 'Not set'}
               </Stat>
               <Stat label="Exceptions" tone={tileTone(exceptions.length ? 'warn' : 'good')}>
                  {String(exceptions.length)}
               </Stat>
            </StatGrid>
         </section>

         <section data-testid="credit-exceptions">
            <div className="money-box-title">
               <h3>Outside the agreement</h3>
               {exceptions.length > 4 ? (
                  <button className="bento-link" onClick={() => setShowAllExceptions((v) => !v)} type="button">
                     {showAllExceptions ? 'Show fewer' : `Show all ${exceptions.length}`}
                  </button>
               ) : null}
            </div>
            {exceptions.length ? (
               <MoneyNote tone="warn">
                  <ul className="money-list">
                     {shownExceptions.map((e) => (
                        <li key={`${e.kind}:${e.loanId ?? e.privateId ?? 'all'}:${e.message}`}>
                           {e.privateId ? <b>{e.privateId}</b> : null}
                           <span>{e.message}</span>
                        </li>
                     ))}
                  </ul>
               </MoneyNote>
            ) : (
               <MoneyNote tone="good">Nothing outside the agreement.</MoneyNote>
            )}
         </section>

         <section>
            <div className="money-box-title">
               <h3>Loans ({loans.length})</h3>
            </div>
            <div aria-label="Which loans" className="money-inner-chips" role="group">
               {filters.map((f) => (
                  <button
                     aria-pressed={loanFilter === f.id}
                     className="bento-chip"
                     key={f.id}
                     onClick={() => setLoanFilter(f.id)}
                     type="button"
                  >
                     {f.label} <b>{count(f.id)}</b>
                  </button>
               ))}
            </div>
            <div className="mt-3">
               <FacilityLoanRows busy={busy} data={data} loans={filteredLoans} run={run} today={today} />
            </div>
            {data.candidates.length ? (
               <div className="money-form mt-4">
                  <label className="money-field">
                     Add a loan
                     <select className="bento-field" onChange={(e) => setAddLoanId(e.target.value)} value={addLoanId}>
                        <option value="">Add a loan funded since {day(facility.start_date)}…</option>
                        {data.candidates.map((c) => (
                           <option key={c.id} value={c.id}>
                              {day(manilaDate(c.funded_at))} · {usd(c.loan_amount, 0)} · {c.username ?? '?'}{' '}
                              {c.funding_method === 'credit_line' ? '(credit line)' : ''}
                           </option>
                        ))}
                     </select>
                  </label>
                  <button
                     className="bento-btn"
                     data-kind="ink"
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
         </section>
      </>
   );
}

const STATE: Record<string, { tone: BentoTone; label: string }> = {
   Current: { tone: 'plain', label: 'Open' },
   Late: { tone: 'bad', label: 'Late' },
   Closed: { tone: 'good', label: 'Closed' },
   Restructured: { tone: 'warn', label: 'Restructured' }
};

function FacilityLoanRows({
   data,
   loans,
   busy,
   run,
   today
}: {
   data: CreditLineData;
   loans: FacilityLoan[];
   busy: boolean;
   run: (fn: () => Promise<void>) => Promise<void>;
   today: string;
}) {
   const facility = data.facility!;
   const [open, setOpen] = useState<string | null>(null);
   const [drafts, setDrafts] = useState<Record<string, string>>({});
   if (!loans.length) return <p className="money-dim py-4 text-center">Nothing here.</p>;
   return (
      <ul className="money-rows">
         {loans.map((l) => {
            const isOpen = open === l.id;
            const draft = drafts[l.id] ?? l.rationale ?? '';
            const hist = data.history.get(l.id);
            const status = l.restructured && l.status !== 'Closed' ? 'Restructured' : l.status;
            const state = STATE[status] ?? { tone: 'plain' as const, label: status };
            const checks = [
               l.borrower.kyc_passed ? 'KYC' : null,
               l.borrower.liveness ? 'Live' : null,
               l.borrower.facebook_verified ? 'FB' : null,
               l.borrower.video_call_attended ? 'Call' : null
            ].filter(Boolean);
            const name = l.borrower.facebook_name || l.borrower.username || 'No name';
            return (
               <li
                  className="money-row"
                  data-facility-loan={l.privateId}
                  data-open={isOpen ? '' : undefined}
                  data-tone={status === 'Late' ? 'late' : undefined}
                  data-wide=""
                  key={l.id}
               >
                  <div className="money-row-who">
                     <h3>{name}</h3>
                     {l.borrower.username && l.borrower.username !== name ? <p>@{l.borrower.username}</p> : null}
                     <p className="money-tags">
                        <span className="money-tag" title="The borrower’s private ID in the lender’s report">
                           {l.privateId}
                        </span>
                        {l.borrower.kyc_passed ? (
                           <span className="money-tag" data-tone="good">
                              {checks.join(' · ')}
                           </span>
                        ) : (
                           <span className="money-tag" data-tone="bad">
                              No KYC
                           </span>
                        )}
                     </p>
                  </div>
                  <div className="money-row-amount">
                     <span className="money-num">{usd(Number(l.loan_amount))}</span>
                     <small>to repay {usd(Number(l.total_repayment_amount))}</small>
                  </div>
                  <div className="money-row-rest">
                     <div className="money-cell">
                        <small>Funded</small>
                        <b>{day2(l.fundedDate, today)}</b>
                     </div>
                     <div className="money-cell" data-tone={l.daysPastDue ? 'bad' : undefined}>
                        <small>Due</small>
                        <b>{l.dueDate ? day2(l.dueDate, today) : 'No date'}</b>
                        {l.daysPastDue ? (
                           <b className="block">
                              {l.daysPastDue} day{l.daysPastDue === 1 ? '' : 's'} late
                           </b>
                        ) : null}
                     </div>
                     <div className="money-cell">
                        <BentoState tone={state.tone}>{state.label}</BentoState>
                     </div>
                     <div className="money-row-acts">
                        <button
                           aria-expanded={isOpen}
                           aria-label={isOpen ? `Show less of ${l.privateId}` : `Show more of ${l.privateId}`}
                           className="bento-btn"
                           onClick={() => setOpen(isOpen ? null : l.id)}
                           type="button"
                        >
                           More
                           <ChevronDown aria-hidden className={`size-[18px] ${isOpen ? 'rotate-180' : ''}`} strokeWidth={2.6} />
                        </button>
                     </div>
                  </div>
                  {isOpen ? (
                     <div className="money-row-panel">
                        <dl className="money-facts">
                           <div>
                              <dt>Loan code</dt>
                              <dd className="money-mono">{l.tracking_id}</dd>
                           </div>
                           <div>
                              <dt>Account</dt>
                              <dd>{l.borrower.username}</dd>
                           </div>
                           <div>
                              <dt>Term and cost</dt>
                              <dd>
                                 {l.termDays} days · {pct(l.impliedCost)}
                              </dd>
                           </div>
                           <div>
                              <dt>KYC document</dt>
                              <dd>{l.borrower.kyc_passed ? (l.borrower.kyc_document ?? '(no doc on file)') : 'none'}</dd>
                           </div>
                           <div>
                              <dt>Disbursed</dt>
                              <dd>
                                 <TxList txs={l.disbursementTxs} />
                              </dd>
                           </div>
                           <div>
                              <dt>Repaid</dt>
                              <dd>
                                 {l.status === 'Closed' ? <TxList txs={l.repaymentTxs} /> : <span className="money-dim">Not yet</span>}
                              </dd>
                           </div>
                           {l.outstanding ? (
                              <div>
                                 <dt>Still open</dt>
                                 <dd>{usd(l.outstanding)}</dd>
                              </div>
                           ) : null}
                        </dl>
                        <label className="money-field mt-4">
                           Why approved (sent to the lender)
                           <textarea
                              className="bento-field"
                              onChange={(e) => setDrafts((d) => ({ ...d, [l.id]: e.target.value }))}
                              value={draft}
                           />
                        </label>
                        <div className="money-acts mt-3">
                           <button
                              className="bento-btn"
                              data-kind="ink"
                              disabled={busy || draft === (l.rationale ?? '')}
                              onClick={() => run(() => setFacilityLoanRationale(facility.id, l.id, draft))}
                              type="button"
                           >
                              Save
                           </button>
                           <button
                              className="bento-btn"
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
                              className="bento-btn"
                              data-end=""
                              data-kind="bad"
                              disabled={busy}
                              onClick={() => {
                                 if (window.confirm(`Remove ${l.tracking_id} from ${facility.name}? The loan itself is not changed.`))
                                    void run(() => removeFacilityLoan(facility.id, l.id));
                              }}
                              type="button"
                           >
                              Remove from facility
                           </button>
                        </div>
                     </div>
                  ) : null}
               </li>
            );
         })}
      </ul>
   );
}

const day2 = (value: string, today: string) => dayWords(value, today) || value;

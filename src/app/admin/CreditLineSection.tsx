'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import { ExternalLink, Wallet } from 'lucide-react';

import { type CreditLineData, loadCreditLine } from '@/app/admin/adminFinance';
import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold, BentoPageHead } from '@/app/admin/bento/BentoPage';
import BitrepoReturnCard from '@/app/admin/BitrepoReturnCard';
import { CreditLineChart } from '@/app/admin/charts/lazyCharts';
import CreditLineLedger from '@/app/admin/CreditLineLedger';
import { DoBox, PartsBar, tileTone } from '@/app/admin/creditLineLook';
import {
   buildFacilityLoans,
   daysBetween,
   directReturnsToRecord,
   facilityExceptions,
   facilityReturnDue,
   facilitySummary,
   manilaDate,
   reportingPeriods
} from '@/app/admin/creditLineModel';
import CreditLineReport, { type LoanFilter } from '@/app/admin/CreditLineReport';
import { pct, usd, usdcBase } from '@/app/admin/creditLineUi';
import FeeDiscountReserveSection from '@/app/admin/FeeDiscountReserveSection';
import { dayWords, MoneyNote, MoneyPart, MoneyWait, shortWallet } from '@/app/admin/moneyLook';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { useVaultLoans, type VaultLoansState } from '@/app/admin/useVaultLoans';
import VaultLoansCard from '@/app/admin/VaultLoansCard';
import { BITREPO_RETURN_ADDRESS } from '@/lib/web3/bitrepoReturn';
import { BITREPO_VAULT_URL } from '@/lib/web3/bitrepoVault';

// Money → Credit line. First what to do now, one box and one button each. Then the two money pots as small boxes
// (the BitRepo vault, and the original advance being paid back). The rest is shut until tapped, one part at a time:
// the chart, the vault loans, the advance send-back, the lender's monthly report, the fund-flow ledger, the fee
// discount reserve. The report and the ledger are CreditLineReport.tsx and CreditLineLedger.tsx.

type TabId = 'vault' | 'advance' | 'report' | 'ledger' | 'reserve';

export default function CreditLineSection() {
   const [data, setData] = useState<CreditLineData | null>(null);
   const [facilityId, setFacilityId] = useState<string | undefined>();
   const [error, setError] = useState<string | null>(null);
   const [loading, setLoading] = useState(false);
   const vault = useVaultLoans();

   const load = useCallback(async () => {
      setError(null);
      setLoading(true);
      try {
         setData(await loadCreditLine(facilityId));
      } catch (err) {
         setError((err as { message?: string })?.message ?? 'Could not load the credit line.');
      } finally {
         setLoading(false);
      }
   }, [facilityId]);

   useEffect(() => {
      void load();
   }, [load]);

   // Live: new facility loans and repayments show up without a refresh.
   useAdminLiveReload(['loans'], load);

   return (
      <section className="bento money" data-testid="credit-line">
         <BentoPageHead
            help="What to pay now, the BitRepo vault, the original advance being paid back, and the lender's monthly report."
            loading={loading}
            onRefresh={() => void load()}
            tab="credit-line"
            title="Credit line"
         />
         {error && !data ? (
            <MoneyNote tone="bad">{error}</MoneyNote>
         ) : !data ? (
            <MoneyWait>Loading the credit line</MoneyWait>
         ) : !data.facility ? (
            <p className="bento-tray money-none">No credit facility set up yet.</p>
         ) : (
            <CreditLineDashboard data={data} onFacility={setFacilityId} reload={load} vault={vault} />
         )}
      </section>
   );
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
   // The part that is open; all are shut until one is tapped or a "Do now" button opens it.
   const [tab, setTab] = useState<TabId | null>(null);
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

   /** Opens a part and brings it into view. */
   const openPart = (part: TabId) => {
      setTab(part);
      requestAnimationFrame(() => document.getElementById(`money-part-${part}`)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }));
   };
   const openLoans = (filter: LoanFilter) => {
      setLoanFilter(filter);
      openPart('report');
   };

   // ── What to do now ──
   const reportDays = reportPeriod ? daysBetween(today, reportPeriod.due) : null;
   const doNow: ReactNode[] = [];
   if (vault.waiting.length) {
      doNow.push(
         <DoBox
            action={
               vault.payable.length ? (
                  <button
                     className="bento-btn"
                     data-kind="go"
                     disabled={vault.payingId !== null}
                     onClick={() => void vault.payAll()}
                     type="button"
                  >
                     {vault.payingId === 'all' ? 'Paying…' : 'Pay all'}
                  </button>
               ) : !vault.address ? (
                  <button className="bento-btn" data-kind="ink" onClick={() => vault.connect?.()} type="button">
                     Connect wallet
                  </button>
               ) : (
                  <span>Connect the lending wallet {shortWallet(vault.waiting[0].row.lender_wallet)}</span>
               )
            }
            amount={usdcBase(vault.waitingTotal)}
            detail="Borrowers paid the lending wallet. Until it reaches the vault, BitRepo sees them unpaid and interest keeps running."
            key="vault"
            name="vault"
            title={`Pay the vault for ${vault.waiting.length} repaid loan${vault.waiting.length === 1 ? '' : 's'}`}
            tone="warn"
         />
      );
   }
   if (toRecord.length) {
      doNow.push(
         <DoBox
            action={
               <button className="bento-btn" onClick={() => openPart('advance')} type="button">
                  Record
               </button>
            }
            amount={usd(toRecordTotal)}
            detail="Borrowers paid BitRepo directly. Write them to the ledger so the send-back figure is right."
            key="record"
            name="record"
            title={`${toRecord.length} repayment${toRecord.length === 1 ? '' : 's'} to BitRepo not recorded`}
            tone="warn"
         />
      );
   } else if (due.total > 0) {
      doNow.push(
         <DoBox
            action={
               <button className="bento-btn" onClick={() => openPart('advance')} type="button">
                  Review
               </button>
            }
            amount={usd(due.total)}
            detail={`Principal ${usd(due.principalDue)} + interest ${usd(due.interestDue)}, from the original advance.`}
            key="send"
            name="send"
            title="Send back to BitRepo"
            tone="warn"
         />
      );
   }
   if (summary.overdue) {
      doNow.push(
         <DoBox
            action={
               <button className="bento-btn" onClick={() => openLoans('Late')} type="button">
                  See loans
               </button>
            }
            detail="Every credit line loan past its due date, also the ones marked “not counted” on Collect."
            key="late"
            name="late"
            title={`${summary.overdue} loan${summary.overdue === 1 ? '' : 's'} overdue`}
            tone="bad"
         />
      );
   }
   if (reportPeriod && reportDays != null && reportDays >= 0 && reportDays <= 7) {
      doNow.push(
         <DoBox
            action={
               <button className="bento-btn" onClick={() => openPart('report')} type="button">
                  Open report
               </button>
            }
            detail={`Covers ${dayWords(reportPeriod.start, today)} to ${dayWords(reportPeriod.end, today)}`}
            key="report"
            name="report"
            title={`Lender report due ${reportDays === 0 ? 'today' : `in ${reportDays} day${reportDays === 1 ? '' : 's'}`} (${dayWords(reportPeriod.due, today)})`}
            tone="info"
         />
      );
   }

   const vaultOut = Number(vault.out) / 1e6;
   const vaultAvailable = vault.available == null ? null : Number(vault.available) / 1e6;
   const filteredLoans = loans.filter((l) => loanFilter === 'all' || l.status === loanFilter);
   // Whose loan a vault row is, from the loans this page has already read.
   const names = useMemo(
      () =>
         Object.fromEntries(
            data.loans.map((l) => [l.id, l.borrower.facebook_name || l.borrower.display_name || l.borrower.username || ''])
         ),
      [data.loans]
   );
   const toggle = (part: TabId) => setTab((was) => (was === part ? null : part));

   return (
      <div className="money">
         {/* Whose money, the rate, where to look on BitRepo, which wallet is connected. */}
         <div className="money-line">
            {data.facilities.length > 1 ? (
               <label className="money-pick">
                  <span className="sr-only">Credit line</span>
                  <select onChange={(e) => onFacility(e.target.value)} value={facility.id}>
                     {data.facilities.map((f) => (
                        <option key={f.id} value={f.id}>
                           {f.name}
                        </option>
                     ))}
                  </select>
               </label>
            ) : (
               <b>{facility.name}</b>
            )}
            <span className="money-dim">{facility.lender_name}</span>
            <span className="money-tag">{pct(facility.annual_rate)} a year</span>
            <a className="bento-link" href={BITREPO_VAULT_URL} rel="noreferrer" target="_blank">
               Open vault on BitRepo
               <ExternalLink aria-hidden className="size-[16px]" strokeWidth={2.4} />
            </a>
            {vault.address ? (
               <span className="money-wallet" data-end="">
                  <BentoIcon inline name="wallet" size={28} />
                  <span className="money-mono">{shortWallet(vault.address)}</span>
               </span>
            ) : (
               <button className="bento-btn" data-end="" onClick={() => vault.connect?.()} type="button">
                  <Wallet aria-hidden className="size-[18px]" strokeWidth={2.4} />
                  Connect wallet
               </button>
            )}
         </div>

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}

         <section className="money-section" data-testid="do-now">
            <header>
               <h2>
                  Do now
                  {doNow.length ? (
                     <span className="money-count" data-tone="warn">
                        {doNow.length}
                     </span>
                  ) : null}
               </h2>
            </header>
            {doNow.length ? (
               <ul className="money-do">{doNow}</ul>
            ) : (
               <p className="bento-tray money-none">
                  <BentoIcon name="tick" size={44} />
                  All square. Nothing to pay, send or record.
               </p>
            )}
         </section>

         <div className="bento-tray">
            <div className="money-pots">
               <section data-pot="vault">
                  <h3 className="ev-title">
                     BitRepo vault <small>live on Base</small>
                  </h3>
                  <StatGrid>
                     <Stat big label="Lent out" note={`${vault.rows.length} vault loans in total`} tone="nori">
                        {vault.loaded ? usd(vaultOut) : '…'}
                     </Stat>
                     <Stat big label="Available to draw">
                        {vaultAvailable == null ? '…' : usd(vaultAvailable)}
                     </Stat>
                     <Stat label="Repaid, not passed on" tone={tileTone(vault.waitingTotal > 0n ? 'warn' : 'good')}>
                        {vault.loaded ? usdcBase(vault.waitingTotal) : '…'}
                     </Stat>
                     <Stat label="Late in the vault" tone={tileTone(vault.lateCount ? 'bad' : 'good')}>
                        {vault.loaded ? String(vault.lateCount) : '…'}
                     </Stat>
                  </StatGrid>
                  {vault.loaded && vaultAvailable != null ? (
                     <PartsBar
                        parts={[
                           { label: 'Lent out', value: vaultOut, fill: 'money-fill-out' },
                           { label: 'Available', value: vaultAvailable, fill: 'money-fill-free' }
                        ]}
                     />
                  ) : null}
               </section>

               <section data-pot="advance">
                  <h3 className="ev-title">
                     Original advance <small>{usd(summary.advanced)} advance, older loans</small>
                  </h3>
                  <StatGrid>
                     <Stat
                        big
                        label="Left to send back"
                        note={due.total > 0 ? `${usd(due.principalDue)} principal + ${usd(due.interestDue)} interest` : 'nothing due now'}
                        tone={tileTone(due.total > 0 ? 'warn' : 'good')}
                     >
                        {usd(due.total)}
                     </Stat>
                     <Stat big label="Already sent back">
                        {usd(due.principalReturned + due.interestPaid)}
                     </Stat>
                     <Stat
                        label="Still with borrowers"
                        note={`${due.openLoans} open loan${due.openLoans === 1 ? '' : 's'}, they repay BitRepo directly`}
                     >
                        {usd(due.stillOut)}
                     </Stat>
                     <Stat
                        label="Repaid, not recorded"
                        note={toRecord.length ? `${toRecord.length} repayment${toRecord.length === 1 ? '' : 's'}` : undefined}
                        tone={tileTone(toRecord.length ? 'warn' : 'good')}
                     >
                        {usd(toRecordTotal)}
                     </Stat>
                  </StatGrid>
                  <PartsBar
                     parts={[
                        { label: 'Returned', value: due.principalReturned, fill: 'money-fill-free' },
                        { label: 'With borrowers', value: due.stillOut, fill: 'money-fill-out' },
                        { label: 'To send', value: due.principalDue, fill: 'money-fill-send' }
                     ]}
                  />
               </section>
            </div>
         </div>

         <div className="money-parts">
            <BentoFold art="bars" hint="Week by week" title="Lent from the credit line">
               <CreditLineChart facilityId={facility.id} />
            </BentoFold>

            <MoneyPart
               alert={vault.waiting.length > 0}
               art="vault"
               count={vault.rows.length}
               hint={
                  vault.waiting.length ? <BentoState tone="warn">{vault.waiting.length} to pay</BentoState> : 'Every loan from the vault'
               }
               id="vault"
               onToggle={() => toggle('vault')}
               open={tab === 'vault'}
               title="Vault loans"
            >
               <VaultLoansCard names={names} today={today} vault={vault} />
            </MoneyPart>

            <MoneyPart
               alert={toRecord.length > 0}
               art="coin-back"
               count={toRecord.length || undefined}
               hint="The older loans, from the advance"
               id="advance"
               onToggle={() => toggle('advance')}
               open={tab === 'advance'}
               title="Send back to BitRepo"
            >
               <BitrepoReturnCard facility={facility} ledger={data.ledger} loans={loans} onChanged={reload} />
            </MoneyPart>

            <MoneyPart
               art="papers"
               count={loans.length}
               hint="Figures, exceptions, every loan"
               id="report"
               onToggle={() => toggle('report')}
               open={tab === 'report'}
               title="Lender report"
            >
               <CreditLineReport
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
            </MoneyPart>

            <MoneyPart
               art="ledger"
               count={data.ledger.length}
               hint="The advance, draws and returns"
               id="ledger"
               onToggle={() => toggle('ledger')}
               open={tab === 'ledger'}
               title="Ledger"
            >
               <CreditLineLedger busy={busy} data={data} run={run} setError={setError} />
            </MoneyPart>

            {/* Fee discount reserve (spec 6k): approve, status, waiting top-ups. */}
            <MoneyPart
               art="piggy"
               hint="$1 off for early payers"
               id="reserve"
               onToggle={() => toggle('reserve')}
               open={tab === 'reserve'}
               title="Fee reserve"
            >
               <FeeDiscountReserveSection />
            </MoneyPart>
         </div>
      </div>
   );
}

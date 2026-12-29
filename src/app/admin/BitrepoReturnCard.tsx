'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { useAccount } from 'wagmi';

import { addLedgerEntry } from '@/app/admin/adminFinance';
import { BentoState } from '@/app/admin/bento/Bento';
import {
   type CreditFacility,
   directReturnsToRecord,
   type FacilityLedgerRow,
   type FacilityLoan,
   facilityReturnDue,
   splitReturn
} from '@/app/admin/creditLineModel';
import { LoanCode, MoneyNote } from '@/app/admin/moneyLook';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';
import { txExplorerUrl } from '@/lib/txExplorer';
import { BITREPO_RETURN_ADDRESS, type BitrepoTransfer, listTransfersToBitrepo, sendUsdcToBitrepo } from '@/lib/web3/bitrepoReturn';

// Admin → Finance → Credit line: money from the BitRepo advance (the older loans, lent from our lending
// wallet) goes back to BitRepo's wallet as those loans are repaid. Shows what is due now, sends it in one
// transfer from the lending wallet, and writes it to the ledger. Transfers already sent by hand are found
// on Base and can be recorded with one click. Vault loans are not part of this: they have "Pay vault".

const usd = (n: number) => `$${n.toFixed(2)}`;
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
const TO_LABEL = `BitRepo ${short(BITREPO_RETURN_ADDRESS)}`;

interface Props {
   facility: CreditFacility;
   loans: FacilityLoan[];
   ledger: FacilityLedgerRow[];
   onChanged: () => Promise<void>;
}

export default function BitrepoReturnCard({ facility, loans, ledger, onChanged }: Props) {
   const { address } = useAccount();
   const { openConnectModal } = useConnectModal();
   const [onchain, setOnchain] = useState<BitrepoTransfer[]>([]);
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const [sentTx, setSentTx] = useState<string | null>(null);

   const lendingWallet = facility.lending_wallet;
   const due = useMemo(() => facilityReturnDue(facility, loans, ledger), [facility, loans, ledger]);

   const findTransfers = useCallback(async () => {
      if (!lendingWallet) return;
      try {
         setOnchain(await listTransfersToBitrepo(lendingWallet));
      } catch {
         setError('Couldn’t check Base for transfers already sent. Try again in a moment.');
      }
   }, [lendingWallet]);

   useEffect(() => {
      void findTransfers();
   }, [findTransfers]);

   const recorded = useMemo(() => new Set(ledger.map((row) => row.tx_hash?.toLowerCase()).filter(Boolean)), [ledger]);
   // Two kinds waiting to be written to the ledger, oldest first: transfers sent from the lending wallet,
   // and repayments borrowers paid straight to BitRepo (their loans point at BitRepo's address).
   const unrecorded = useMemo(
      () =>
         [
            ...onchain
               .filter((t) => !recorded.has(t.hash.toLowerCase()))
               .map((t) => ({
                  key: t.hash,
                  label: 'Sent from the lending wallet',
                  code: null as string | null,
                  amount: t.amount,
                  at: t.at,
                  tx: t.hash as string | null,
                  loanId: null as string | null
               })),
            ...directReturnsToRecord(loans, ledger, BITREPO_RETURN_ADDRESS).map((r) => ({
               key: r.loanId,
               label: 'Repaid straight to BitRepo',
               code: r.trackingId as string | null,
               amount: r.amount,
               at: r.at,
               tx: r.tx,
               loanId: r.loanId as string | null
            }))
         ].sort((a, b) => a.at.localeCompare(b.at)),
      [onchain, recorded, loans, ledger]
   );

   // One transfer → an interest row (first, up to what is due) and a principal row, both with its tx.
   const record = async (tx: string | null, amount: number, at: string, loanId: string | null = null) => {
      const { interest, principal } = splitReturn(amount, due.interestDue);
      const base = {
         facility_id: facility.id,
         occurred_at: at,
         to_label: TO_LABEL,
         from_label: loanId ? 'Borrower (paid BitRepo directly)' : 'Lending wallet',
         tx_hash: tx,
         loan_id: loanId
      };
      if (interest > 0)
         await addLedgerEntry({ ...base, kind: 'interest_payment', description: 'Interest paid to BitRepo', amount_usd: -interest });
      if (principal > 0)
         await addLedgerEntry({ ...base, kind: 'principal_return', description: 'Principal returned to BitRepo', amount_usd: -principal });
      await onChanged();
   };

   const run = async (fn: () => Promise<void>, fallback: string) => {
      setBusy(true);
      setError(null);
      try {
         await fn();
      } catch (err) {
         setError((err as { shortMessage?: string; message?: string })?.shortMessage || (err as Error)?.message || fallback);
      } finally {
         setBusy(false);
      }
   };

   const send = () =>
      run(async () => {
         const amount = due.total;
         if (!window.confirm(`Send ${usd(amount)} USDC to BitRepo?\n\n${BITREPO_RETURN_ADDRESS}`)) return;
         const tx = await sendUsdcToBitrepo(BigInt(Math.round(amount * 100)) * 10_000n);
         setSentTx(tx);
         // If saving fails here, the transfer still shows below as "sent, not recorded yet".
         await record(tx, amount, new Date().toISOString());
         await findTransfers();
      }, 'The transfer didn’t go through. Nothing was sent.');

   const wrongWallet = Boolean(address && lendingWallet && address.toLowerCase() !== lendingWallet.toLowerCase());

   return (
      <>
         <p className="money-dim max-w-[68ch]">
            Older loans lent from the advance (not the vault). Their borrowers now repay BitRepo directly. Record each repayment here, and
            send the rest yourself.
         </p>

         <div className="money-top">
            <div className="bento-box money-hero" data-tone={due.total > 0 ? 'butter' : 'white'}>
               <p className="money-hero-label">To send now</p>
               <span className="money-num">{usd(due.total)}</span>
            </div>
            <div className="bento-box money-pay" data-tone="white">
               {due.total <= 0 ? (
                  <BentoState tone="good">Nothing to send</BentoState>
               ) : unrecorded.length ? (
                  <BentoState tone="warn">Record the transfers below first</BentoState>
               ) : !address ? (
                  <button className="bento-btn" data-kind="ink" onClick={() => openConnectModal?.()} type="button">
                     Connect wallet
                  </button>
               ) : wrongWallet ? (
                  <BentoState tone="warn">Use the lending wallet {short(lendingWallet)}</BentoState>
               ) : (
                  <button className="bento-btn" data-kind="go" disabled={busy} onClick={() => void send()} type="button">
                     {busy ? 'Sending…' : `Send ${usd(due.total)} to BitRepo`}
                  </button>
               )}
               <p className="money-dim">
                  It goes to BitRepo’s wallet{' '}
                  <a
                     className="money-mono underline underline-offset-2"
                     href={`https://basescan.org/address/${BITREPO_RETURN_ADDRESS}`}
                     rel="noreferrer"
                     target="_blank"
                  >
                     {BITREPO_RETURN_ADDRESS}
                  </a>
               </p>
            </div>
         </div>

         <StatGrid className="money-tiles-4">
            <Stat label="Principal">{usd(due.principalDue)}</Stat>
            <Stat label={`Interest (${(facility.annual_rate * 100).toFixed(0)}% a year)`}>{usd(due.interestDue)}</Stat>
            <Stat label="Already sent">{usd(due.principalReturned + due.interestPaid)}</Stat>
            <Stat label="Still out with borrowers" note={`${due.openLoans} ${due.openLoans === 1 ? 'loan' : 'loans'}`}>
               {usd(due.stillOut)}
            </Stat>
         </StatGrid>

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         {sentTx ? (
            <MoneyNote tone="good">
               Sent.{' '}
               <a className="bento-link" href={txExplorerUrl(sentTx)} rel="noreferrer" target="_blank">
                  See the transfer
               </a>
            </MoneyNote>
         ) : null}

         {unrecorded.length ? (
            <section data-testid="bitrepo-unrecorded">
               <div className="money-box-title">
                  <h3>Paid to BitRepo, not recorded yet</h3>
               </div>
               <ul className="money-rows">
                  {unrecorded.map((t, i) => (
                     <li className="money-row" data-tone={i === 0 ? 'ask' : 'quiet'} data-wide="" key={t.key}>
                        <div className="money-row-who">
                           <h3>{t.label}</h3>
                           <p>
                              {new Date(t.at).toLocaleString('en-GB', {
                                 timeZone: 'Asia/Bangkok',
                                 dateStyle: 'medium',
                                 timeStyle: 'short'
                              })}{' '}
                              Bangkok
                           </p>
                           {t.tx ? (
                              <p>
                                 <a
                                    className="money-mono underline underline-offset-2"
                                    href={txExplorerUrl(t.tx)}
                                    rel="noreferrer"
                                    target="_blank"
                                 >
                                    {short(t.tx)}
                                 </a>
                              </p>
                           ) : null}
                           {t.code ? <LoanCode code={t.code} /> : null}
                        </div>
                        <div className="money-row-amount">
                           <span className="money-num">{usd(t.amount)}</span>
                        </div>
                        {/* Oldest first, so each one is split against what was due before the next. */}
                        {i === 0 ? (
                           <div className="money-row-rest">
                              <div className="money-row-acts">
                                 <button
                                    className="bento-btn"
                                    data-kind="ink"
                                    disabled={busy}
                                    onClick={() => void run(() => record(t.tx, t.amount, t.at, t.loanId), 'Could not save it. Try again.')}
                                    type="button"
                                 >
                                    Record
                                 </button>
                              </div>
                           </div>
                        ) : null}
                     </li>
                  ))}
               </ul>
               {unrecorded.length > 1 ? <p className="money-dim mt-2">Record them one by one, the oldest first.</p> : null}
            </section>
         ) : null}
      </>
   );
}

'use client';

import { useState } from 'react';

import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { shortId, usdcBase } from '@/app/admin/creditLineUi';
import { LoanCode, MoneyNote, whenWords } from '@/app/admin/moneyLook';
import { toPayFor, type VaultLoansState, type VaultRowState, vaultRowState } from '@/app/admin/useVaultLoans';
import { txExplorerUrl } from '@/lib/txExplorer';

// Money → Credit line → "Vault loans": every loan drawn from the BitRepo vault, filtered to what
// needs doing first. The reads and the Pay vault / Pay all actions live in useVaultLoans.

type Filter = 'pay' | 'late' | 'open' | 'paid' | 'all';
const STATE: Record<VaultRowState, { tone: BentoTone; label: string }> = {
   pay: { tone: 'warn', label: 'Pay the vault' },
   late: { tone: 'bad', label: 'Late' },
   open: { tone: 'plain', label: 'Open' },
   paid: { tone: 'good', label: 'Paid off' },
   loading: { tone: 'plain', label: 'Reading' }
};
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');

const NO_NAMES: Record<string, string> = {};

export default function VaultLoansCard({
   vault,
   today,
   names = NO_NAMES
}: {
   vault: VaultLoansState;
   today: string;
   /** The borrower's name by loan id, where the page already has it. */
   names?: Record<string, string>;
}) {
   const { rows, onchain, paidTx, payingId, address, error } = vault;
   const states = rows.map((row) => ({ row, state: vaultRowState(row, onchain[row.id], Boolean(paidTx[row.id])) }));
   const count = (s: VaultRowState) => states.filter((x) => x.state === s).length;
   const [filter, setFilter] = useState<Filter | null>(null);
   // Start on what needs doing: unpaid vault money, then late loans, then everything still open.
   const active: Filter = filter ?? (count('pay') ? 'pay' : count('late') ? 'late' : 'open');
   const shown = states
      .filter((x) => active === 'all' || x.state === active)
      .sort((a, b) => (a.row.due_date ?? '').localeCompare(b.row.due_date ?? ''));

   if (!rows.length) return <p className="money-dim">No loans drawn from the vault yet. Fund a request with “Vault Lend”.</p>;

   const chips: Array<{ id: Filter; label: string; count: number }> = [
      { id: 'pay', label: 'Repaid, pay the vault', count: count('pay') },
      { id: 'late', label: 'Late', count: count('late') },
      { id: 'open', label: 'Open', count: count('open') },
      { id: 'paid', label: 'Paid off', count: count('paid') },
      { id: 'all', label: 'All', count: rows.length }
   ];

   return (
      <>
         <div aria-label="Which vault loans" className="money-inner-chips" role="group">
            {chips.map((chip) => (
               <button
                  aria-pressed={active === chip.id}
                  className="bento-chip"
                  key={chip.id}
                  onClick={() => setFilter(chip.id)}
                  type="button"
               >
                  {chip.label} <b>{chip.count}</b>
               </button>
            ))}
         </div>
         {vault.payable.length ? (
            <div className="money-acts">
               <button className="bento-btn" data-kind="ink" disabled={payingId !== null} onClick={() => void vault.payAll()} type="button">
                  {payingId === 'all' ? 'Paying…' : `Pay all ${usdcBase(vault.payableTotal)}`}
               </button>
            </div>
         ) : null}

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}

         {shown.length ? (
            <ul className="money-rows">
               {shown.map(({ row, state }) => {
                  const v = onchain[row.id];
                  const paidUs = Number(row.repaid_amount ?? 0);
                  const total = Number(row.total_repayment_amount);
                  const toPay = toPayFor(row, v);
                  const wrongWallet = Boolean(address && row.lender_wallet && address.toLowerCase() !== row.lender_wallet.toLowerCase());
                  const name = names[row.id];
                  return (
                     <li
                        className="money-row"
                        data-tone={state === 'late' ? 'late' : undefined}
                        data-vault-loan={row.id}
                        data-wide=""
                        key={row.id}
                     >
                        <div className="money-row-who">
                           <h3>{name || `Loan ${shortId(row.tracking_id, row.id)}`}</h3>
                           <p>
                              <BentoState tone={STATE[state].tone}>{STATE[state].label}</BentoState>
                           </p>
                           <LoanCode code={row.tracking_id ?? row.id} />
                        </div>
                        <div className="money-row-amount">
                           <span className="money-num">{v ? (state === 'paid' ? 'Nothing' : usdcBase(v.payoff)) : '…'}</span>
                           <small>the vault is owed</small>
                        </div>
                        <div className="money-row-rest">
                           <div className="money-cell" data-tone={state === 'late' ? 'bad' : undefined}>
                              <small>Due</small>
                              <b>{row.due_date ? whenWords(row.due_date, today) : 'No date'}</b>
                           </div>
                           <div className="money-cell">
                              <small>Borrower paid us</small>
                              <span aria-hidden className="money-meter">
                                 <i style={{ width: `${total > 0 ? Math.min(100, (paidUs / total) * 100) : 0}%` }} />
                              </span>
                              <b>
                                 ${paidUs.toFixed(2)} of ${total.toFixed(2)}
                              </b>
                           </div>
                           <div className="money-row-acts">
                              {paidTx[row.id] ? (
                                 <a className="bento-link" href={txExplorerUrl(paidTx[row.id])} rel="noreferrer" target="_blank">
                                    <BentoState tone="good">Paid</BentoState>
                                 </a>
                              ) : state !== 'pay' || toPay <= 0n ? null : !address ? (
                                 <button className="bento-btn" onClick={() => vault.connect?.()} type="button">
                                    Connect wallet
                                 </button>
                              ) : wrongWallet ? (
                                 <BentoState tone="warn">Use {short(row.lender_wallet)}</BentoState>
                              ) : (
                                 <button
                                    className="bento-btn"
                                    data-kind="ink"
                                    disabled={payingId !== null}
                                    onClick={() => void vault.pay(row, toPay)}
                                    type="button"
                                 >
                                    {payingId === row.id ? 'Paying…' : `Pay ${usdcBase(toPay)}`}
                                 </button>
                              )}
                           </div>
                        </div>
                     </li>
                  );
               })}
            </ul>
         ) : (
            <p className="money-dim py-4 text-center">Nothing here.</p>
         )}
      </>
   );
}

'use client';

import { useState } from 'react';

import { Chips, Pill, primaryButton, shortId, type Tone, usdcBase } from '@/app/admin/creditLineUi';
import { toPayFor, type VaultLoansState, type VaultRowState, vaultRowState } from '@/app/admin/useVaultLoans';
import { txExplorerUrl } from '@/lib/txExplorer';

// Admin → Finance → Credit line → "Vault loans": every loan drawn from the BitRepo vault, filtered to what
// needs doing first. The reads and the Pay vault / Pay all actions live in useVaultLoans.

type Filter = 'pay' | 'late' | 'open' | 'paid' | 'all';
const STATE_PILL: Record<VaultRowState, { tone: Tone; label: string }> = {
   pay: { tone: 'warn', label: 'Pay the vault' },
   late: { tone: 'bad', label: 'Late' },
   open: { tone: 'info', label: 'Open' },
   paid: { tone: 'good', label: 'Paid off' },
   loading: { tone: 'neutral', label: '…' }
};
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
const DAY_MS = 86_400_000;

function dueText(due: string | null, today: string) {
   if (!due) return '—';
   const days = Math.round((Date.parse(due.slice(0, 10)) - Date.parse(today)) / DAY_MS);
   const when = new Date(`${due.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
   return `${when} · ${days === 0 ? 'today' : days > 0 ? `in ${days}d` : `${-days}d ago`}`;
}

export default function VaultLoansCard({ vault, today }: { vault: VaultLoansState; today: string }) {
   const { rows, onchain, paidTx, payingId, address, error } = vault;
   const states = rows.map((row) => ({ row, state: vaultRowState(row, onchain[row.id], Boolean(paidTx[row.id])) }));
   const count = (s: VaultRowState) => states.filter((x) => x.state === s).length;
   const [filter, setFilter] = useState<Filter | null>(null);
   // Start on what needs doing: unpaid vault money, then late loans, then everything still open.
   const active: Filter = filter ?? (count('pay') ? 'pay' : count('late') ? 'late' : 'open');
   const shown = states
      .filter((x) => active === 'all' || x.state === active)
      .sort((a, b) => (a.row.due_date ?? '').localeCompare(b.row.due_date ?? ''));

   if (!rows.length) return <p className="text-sm text-[#a89bb8]">No loans drawn from the vault yet. Fund a request with “Vault Lend”.</p>;

   return (
      <div className="space-y-4">
         <div className="flex flex-wrap items-center justify-between gap-3">
            <Chips
               active={active}
               onChange={setFilter}
               options={[
                  { id: 'pay', label: 'Repaid, pay the vault', count: count('pay') },
                  { id: 'late', label: 'Late', count: count('late') },
                  { id: 'open', label: 'Open', count: count('open') },
                  { id: 'paid', label: 'Paid off', count: count('paid') },
                  { id: 'all', label: 'All', count: rows.length }
               ]}
            />
            {vault.payable.length ? (
               <button className={primaryButton} disabled={payingId !== null} onClick={() => void vault.payAll()} type="button">
                  {payingId === 'all' ? 'Paying…' : `Pay all ${usdcBase(vault.payableTotal)}`}
               </button>
            ) : null}
         </div>

         {error ? <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p> : null}

         {shown.length ? (
            <div className="overflow-x-auto">
               <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-[#a89bb8]">
                     <tr>
                        <th className="py-2 pr-3 font-bold">Loan</th>
                        <th className="py-2 pr-3 font-bold">Due</th>
                        <th className="py-2 pr-3 font-bold">Borrower paid</th>
                        <th className="py-2 pr-3 text-right font-bold">Vault is owed</th>
                        <th className="py-2 pr-3 font-bold">Status</th>
                        <th className="py-2" />
                     </tr>
                  </thead>
                  <tbody className="text-white">
                     {shown.map(({ row, state }) => {
                        const v = onchain[row.id];
                        const paidUs = Number(row.repaid_amount ?? 0);
                        const total = Number(row.total_repayment_amount);
                        const toPay = toPayFor(row, v);
                        const wrongWallet = Boolean(address && row.lender_wallet && address.toLowerCase() !== row.lender_wallet.toLowerCase());
                        return (
                           <tr className="border-t border-[#2a1453]" key={row.id}>
                              <td className="py-2.5 pr-3 font-mono text-xs" title={row.tracking_id ?? row.id}>
                                 {shortId(row.tracking_id, row.id)}
                              </td>
                              <td className={`py-2.5 pr-3 ${state === 'late' ? 'text-red-300' : ''}`}>{dueText(row.due_date, today)}</td>
                              <td className="py-2.5 pr-3">
                                 <div className="flex items-center gap-2">
                                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#241044]">
                                       <div
                                          className="h-full bg-emerald-500"
                                          style={{ width: `${total > 0 ? Math.min(100, (paidUs / total) * 100) : 0}%` }}
                                       />
                                    </div>
                                    <span className="tabular-nums text-[#a89bb8]">
                                       ${paidUs.toFixed(2)} / ${total.toFixed(2)}
                                    </span>
                                 </div>
                              </td>
                              <td className="py-2.5 pr-3 text-right font-bold tabular-nums">
                                 {v ? (state === 'paid' ? '—' : usdcBase(v.payoff)) : '…'}
                              </td>
                              <td className="py-2.5 pr-3">
                                 <Pill tone={STATE_PILL[state].tone}>{STATE_PILL[state].label}</Pill>
                              </td>
                              <td className="py-2.5 text-right">
                                 {paidTx[row.id] ? (
                                    <a className="text-xs text-emerald-300 underline" href={txExplorerUrl(paidTx[row.id])} rel="noreferrer" target="_blank">
                                       Paid ✓
                                    </a>
                                 ) : state !== 'pay' || toPay <= 0n ? null : !address ? (
                                    <button className="text-xs text-[#b99cff] underline" onClick={() => vault.connect?.()} type="button">
                                       connect wallet
                                    </button>
                                 ) : wrongWallet ? (
                                    <span className="text-xs text-amber-300">use {short(row.lender_wallet)}</span>
                                 ) : (
                                    <button
                                       className="rounded-full bg-[#8336f0] px-3 py-1 text-xs font-black text-white disabled:opacity-40"
                                       disabled={payingId !== null}
                                       onClick={() => void vault.pay(row, toPay)}
                                       type="button"
                                    >
                                       {payingId === row.id ? 'Paying…' : `Pay ${usdcBase(toPay)}`}
                                    </button>
                                 )}
                              </td>
                           </tr>
                        );
                     })}
                  </tbody>
               </table>
            </div>
         ) : (
            <p className="py-6 text-center text-sm text-[#a89bb8]">Nothing here.</p>
         )}
      </div>
   );
}

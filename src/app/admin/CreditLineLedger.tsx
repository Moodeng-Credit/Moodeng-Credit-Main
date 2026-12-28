'use client';

import { useState } from 'react';

import { Plus } from 'lucide-react';

import { addLedgerEntry, type CreditLineData, deleteLedgerEntry } from '@/app/admin/adminFinance';
import { TxList } from '@/app/admin/creditLineLook';
import type { LedgerKind } from '@/app/admin/creditLineModel';

// Money → Credit line → "Ledger": the advance, transfers, draws, interest paid and principal returned, newest first.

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

export default function CreditLineLedger({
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
      <>
         <div className="money-box-title">
            <p className="money-dim max-w-[60ch]">
               The advance, transfers, draws, interest paid and principal returned, newest first. Loan disbursements and repayments come
               from the loans themselves.
            </p>
            <button className="bento-btn" data-kind={adding ? undefined : 'ink'} onClick={() => setAdding((v) => !v)} type="button">
               {adding ? null : <Plus aria-hidden className="size-[18px]" strokeWidth={2.6} />}
               {adding ? 'Cancel' : 'Add entry'}
            </button>
         </div>
         {adding ? (
            <form
               className="bento-box money-form"
               data-tone="white"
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
               <label className="money-field">
                  When (Manila)
                  <input
                     className="bento-field"
                     onChange={(e) => setEntry({ ...entry, occurred_at: e.target.value })}
                     type="datetime-local"
                     value={entry.occurred_at}
                  />
               </label>
               <label className="money-field">
                  Kind
                  <select
                     className="bento-field"
                     onChange={(e) => setEntry({ ...entry, kind: e.target.value as LedgerKind })}
                     value={entry.kind}
                  >
                     {LEDGER_KINDS.map((k) => (
                        <option key={k} value={k}>
                           {k.replace('_', ' ')}
                        </option>
                     ))}
                  </select>
               </label>
               <label className="money-field">
                  What it was
                  <input
                     className="bento-field"
                     onChange={(e) => setEntry({ ...entry, description: e.target.value })}
                     placeholder="Interest paid for October"
                     value={entry.description}
                  />
               </label>
               <label className="money-field">
                  From
                  <input
                     className="bento-field"
                     onChange={(e) => setEntry({ ...entry, from_label: e.target.value })}
                     value={entry.from_label}
                  />
               </label>
               <label className="money-field">
                  To
                  <input
                     className="bento-field"
                     onChange={(e) => setEntry({ ...entry, to_label: e.target.value })}
                     value={entry.to_label}
                  />
               </label>
               <label className="money-field">
                  Amount (a minus sign = money out)
                  <input
                     className="bento-field"
                     inputMode="decimal"
                     onChange={(e) => setEntry({ ...entry, amount_usd: e.target.value })}
                     value={entry.amount_usd}
                  />
               </label>
               <label className="money-field">
                  Transfer hash
                  <input
                     className="bento-field"
                     onChange={(e) => setEntry({ ...entry, tx_hash: e.target.value })}
                     placeholder="0x…"
                     value={entry.tx_hash}
                  />
               </label>
               <button className="bento-btn" data-kind="ink" disabled={busy} type="submit">
                  Add
               </button>
            </form>
         ) : null}
         <ul className="money-rows">
            {rows.map((r) => (
               <li className="money-row" data-ledger={r.id} data-tone="quiet" data-wide="" key={r.id}>
                  <div className="money-row-who">
                     <h3>{r.description}</h3>
                     <p>
                        {new Date(r.occurred_at).toLocaleString('en-PH', {
                           timeZone: 'Asia/Manila',
                           dateStyle: 'medium',
                           timeStyle: 'short'
                        })}{' '}
                        Manila
                     </p>
                     <p>
                        From {r.from_label ?? 'not said'} to {r.to_label ?? 'not said'}
                     </p>
                     <p className="money-tags">
                        <span className="money-tag">{r.kind.replace('_', ' ')}</span>
                     </p>
                  </div>
                  <div className="money-row-amount">
                     <span className="money-num">{r.amount_usd.toFixed(2)}</span>
                     <small>{r.amount_usd < 0 ? 'USDC out' : 'USDC in'}</small>
                  </div>
                  <div className="money-row-rest">
                     <div className="money-cell">
                        {r.tx_hash ? <TxList txs={[r.tx_hash]} /> : <span className="money-dim">No transfer saved</span>}
                     </div>
                     <div className="money-row-acts">
                        <button
                           className="bento-link"
                           data-tone="bad"
                           onClick={() => {
                              if (window.confirm('Delete this ledger entry?')) void run(() => deleteLedgerEntry(r.id));
                           }}
                           type="button"
                        >
                           Delete
                        </button>
                     </div>
                  </div>
               </li>
            ))}
         </ul>
      </>
   );
}

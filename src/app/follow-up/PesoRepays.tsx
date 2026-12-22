import { useState } from 'react';

import clsx from 'clsx';
import { Copy, Wallet } from 'lucide-react';

import { copyText } from '@/lib/copyText';
import {
   fetchRepayTarget,
   formatPesos,
   hoursSince,
   isTxHash,
   markPesoRepay,
   PESO_SAMPLE_TARGET,
   type PesoRepayRow,
   type RepayTarget
} from '@/lib/pesoRepay';

/*
 * /follow-up, switch peso_repay (migration 20261222020000_peso_repay.sql):
 *   PesosIn      borrowers who said they sent pesos to her GCash / bank: Got it / Not there, then the USDC.
 *   RepayForThem on a card: their loan wallet and what to send, every view logged on the server.
 * Nothing here marks a loan paid: it is paid when the USDC is paid into the loan (auto-pay, or their Repay tap).
 */

const PURPLE_GRADIENT = 'linear-gradient(77deg, #9584ff, #6b55f7)';
const MUTED = 'text-[#7b6b8c] dark:text-[#a99cba]';
const WARN = 'text-[#c2410c] dark:text-[#fb923c]';
const SOFT_PANEL = 'rounded-[14px] bg-[#f6f3ff] p-3 dark:bg-[#241e33]';
const SMALL_BUTTON =
   'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-extrabold active:scale-[0.98] disabled:opacity-60';
const QUIET = 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]';
const PILL = 'inline-block rounded-full px-3 py-1 text-[13px] font-semibold leading-4';

const STATUS_PILL: Record<PesoRepayRow['status'], { text: string; tone: string }> = {
   sent: { text: 'Check your GCash', tone: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' },
   received: { text: 'Send the USDC', tone: 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]' },
   not_received: { text: 'Not there', tone: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]' },
   usdc_sent: { text: 'USDC sent', tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' }
};

function CopyLine({ label, value, show }: { label: string; value: string; show?: string }) {
   const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
   return (
      <div className="min-w-0">
         <p className={clsx('text-[13px] font-semibold', MUTED)}>{label}</p>
         <div className="mt-1 flex items-center gap-2">
            <p className="min-w-0 flex-1 select-text break-all font-mono text-[14px] leading-5 text-[#2f2540] dark:text-[#e6def2]">
               {show ?? value}
            </p>
            <button
               type="button"
               onClick={() => void copyText(value).then((ok) => setState(ok ? 'copied' : 'failed'))}
               className={clsx(SMALL_BUTTON, 'shrink-0 bg-white text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]')}
            >
               <Copy className="h-4 w-4" aria-hidden />
               {state === 'copied' ? 'Copied' : 'Copy'}
            </button>
         </div>
         {state === 'failed' ? <p className={clsx('mt-1 text-[13px]', WARN)}>Could not copy. Press and hold the text.</p> : null}
      </div>
   );
}

/** Their loan wallet and what to send. Loaded on tap (each load is logged), so the list never carries addresses. */
export function RepayForThem({
   rowKey,
   sample,
   startOpen = false,
   amountUsd
}: {
   rowKey: string;
   sample?: boolean;
   startOpen?: boolean;
   /** From "Pesos in": what their pesos buy. Otherwise what they owe now. */
   amountUsd?: number;
}) {
   const [target, setTarget] = useState<RepayTarget | null>(sample && startOpen ? PESO_SAMPLE_TARGET : null);
   const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');

   const open = async () => {
      if (sample) {
         setTarget(PESO_SAMPLE_TARGET);
         return;
      }
      setState('loading');
      try {
         setTarget(await fetchRepayTarget(rowKey));
         setState('idle');
      } catch {
         setState('failed');
      }
   };

   if (!target) {
      return (
         <div className="basis-full">
            <button
               type="button"
               onClick={() => void open()}
               disabled={state === 'loading'}
               className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 disabled:opacity-60 dark:text-[#b3a6ff]"
            >
               <Wallet className="h-4 w-4" aria-hidden />
               {state === 'loading' ? 'Loading…' : 'Repay for them'}
            </button>
            {state === 'failed' ? <p className={clsx('mt-1 text-[13px]', WARN)}>Could not load their wallet. Try again.</p> : null}
         </div>
      );
   }
   const send = amountUsd ?? target.owed;
   return (
      <div className={clsx('basis-full', SOFT_PANEL, 'flex flex-col gap-3')} aria-label="Repay for them">
         <p className="text-[15px] font-bold leading-5 text-[#2f2540] dark:text-white">
            Send ${send.toFixed(2)} USDC on Base to their loan wallet
         </p>
         <CopyLine label="Their wallet (Base)" value={target.wallet} />
         <CopyLine label="Amount (USDC)" value={send.toFixed(2)} />
         {target.total_left > send + 0.005 ? (
            <p className={clsx('text-[13px]', MUTED)}>All they owe: ${target.total_left.toFixed(2)}.</p>
         ) : null}
         <p className={clsx('text-[14px] font-semibold leading-5', target.auto_pay ? 'text-emerald-700 dark:text-emerald-300' : WARN)}>
            {target.auto_pay
               ? 'Auto-pay is on: the USDC should pay their loan by itself. Check it shows paid.'
               : 'Auto-pay is off: after it lands, they must open Moodeng and tap Repay. Tell them, and check it.'}
         </p>
         <p className={clsx('text-[13px] leading-[18px]', MUTED)}>
            Only the Base network. Check the first and last 4 letters before you send.
         </p>
      </div>
   );
}

function PesoRow({ row, sample, onChanged }: { row: PesoRepayRow; sample?: boolean; onChanged: (row: PesoRepayRow) => void }) {
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [tx, setTx] = useState('');
   const pill = STATUS_PILL[row.status];
   const hours = hoursSince(row.sent_at);

   const move = async (next: 'received' | 'not_received' | 'usdc_sent') => {
      if (next === 'usdc_sent' && !isTxHash(tx)) {
         setError('Paste the transfer hash: 0x and 64 letters or numbers.');
         return;
      }
      setBusy(true);
      setError(null);
      try {
         if (!sample) await markPesoRepay(row.id, next, next === 'usdc_sent' ? tx : undefined);
         onChanged({ ...row, status: next, usdc_tx: next === 'usdc_sent' ? tx.trim().toLowerCase() : row.usdc_tx });
      } catch {
         setError('Not saved. Check your internet and try again.');
      } finally {
         setBusy(false);
      }
   };

   return (
      <li className="border-t border-[#ece9f1] px-4 py-3 first:border-t-0 dark:border-[#2c2439]">
         <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
               <p className="break-words text-[17px] font-medium leading-5 text-[#2f2540] dark:text-[#e6def2]">{row.name}</p>
               <p className={clsx('text-[13px] leading-[18px]', MUTED)}>
                  <span className="font-bold text-[#2f2540] dark:text-white">{formatPesos(row.amount_php)}</span> for ${row.usd.toFixed(2)}{' '}
                  · {hours < 1 ? 'just now' : `${hours} h ago`}
               </p>
               {row.reference ? <p className={clsx('text-[13px] leading-[18px]', MUTED)}>Ref: {row.reference}</p> : null}
            </div>
            <span className={clsx('shrink-0', PILL, pill.tone)}>{pill.text}</span>
         </div>
         {row.status === 'sent' && hours >= 24 ? (
            <p className={clsx('mt-1 text-[13px] font-semibold', WARN)}>Over 24 hours. Check it now.</p>
         ) : null}
         {row.status === 'sent' || row.status === 'not_received' ? (
            <div className="mt-2 flex flex-wrap gap-2">
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => void move('received')}
                  className={clsx(SMALL_BUTTON, 'text-white')}
                  style={{ backgroundImage: PURPLE_GRADIENT }}
               >
                  Got it
               </button>
               {row.status === 'sent' ? (
                  <button type="button" disabled={busy} onClick={() => void move('not_received')} className={clsx(SMALL_BUTTON, QUIET)}>
                     Not there
                  </button>
               ) : null}
            </div>
         ) : null}
         {row.status === 'received' ? (
            <div className="mt-2 flex flex-col gap-2">
               <RepayForThem rowKey={row.key} sample={sample} startOpen={sample} amountUsd={row.usd} />
               <label className="block text-[14px] text-[#45556c] dark:text-[#b9adc9]">
                  After you send, paste the transfer hash
                  <input
                     type="text"
                     value={tx}
                     onChange={(e) => setTx(e.target.value)}
                     placeholder="0x…"
                     spellCheck={false}
                     autoCapitalize="off"
                     className="mt-1 block min-h-[44px] w-full rounded-[12px] border border-[#d9d0ff] bg-white px-3 font-mono text-[14px] text-[#2f2540] dark:border-[#4a3f5a] dark:bg-[#1c1727] dark:text-[#e6def2]"
                  />
               </label>
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => void move('usdc_sent')}
                  className={clsx(SMALL_BUTTON, 'text-white')}
                  style={{ backgroundImage: PURPLE_GRADIENT }}
               >
                  I sent the USDC
               </button>
            </div>
         ) : null}
         {error ? <p className={clsx('mt-1 text-[13px] font-semibold', WARN)}>{error}</p> : null}
      </li>
   );
}

/** "Pesos in": nothing when there is nothing to show. */
export function PesosIn({ rows, sample, onChanged }: { rows: PesoRepayRow[]; sample?: boolean; onChanged: () => void }) {
   const [local, setLocal] = useState<Record<number, PesoRepayRow>>({});
   if (!rows.length) return null;
   const shown = rows.map((r) => local[r.id] ?? r);
   const waiting = shown.filter((r) => r.status === 'sent' || r.status === 'received').length;
   return (
      <section className="mt-5" aria-label="Pesos in">
         <h2 className="text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">Pesos in</h2>
         <p className={clsx('mt-1 text-[14px] leading-[18px]', MUTED)}>
            {waiting ? `${waiting} waiting for you. They were told: up to 24 hours.` : 'Nothing waiting.'}
         </p>
         <ul className="mt-3 overflow-hidden rounded-[14px] bg-dv2-card">
            {shown.map((r) => (
               <PesoRow
                  key={r.id}
                  row={r}
                  sample={sample}
                  onChanged={(next) => {
                     setLocal((m) => ({ ...m, [next.id]: next }));
                     if (!sample) onChanged();
                  }}
               />
            ))}
         </ul>
      </section>
   );
}

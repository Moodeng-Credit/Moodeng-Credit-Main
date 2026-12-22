import { useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, ChevronDown, Copy } from 'lucide-react';

import { copyText } from '@/lib/copyText';
import {
   borrowerStatusLine,
   fetchPesoRepayOptions,
   formatPesos,
   openFor,
   type PesoRepayOptions,
   pesosFor,
   sendPesoRepay
} from '@/lib/pesoRepay';
import { DoneRow, GoldButton, WaitRow } from '@/views/indonesia/ui';

/*
 * "Pay with GCash or bank" on the Repay screen (switch peso_repay, off): they send pesos to our helper's approved
 * GCash / bank, tap "I've sent it", and we confirm within 24 hours. Their loan is paid when the USDC reaches it, so
 * the loan still shows unpaid until then. Off, loading or any error = nothing shown.
 */

const LINE = 'text-[14px] font-semibold leading-[19px] text-[#6f5f40] dark:text-[#bfb29a]';

function CopyRow({ label, value, big }: { label: string; value: string; big?: boolean }) {
   const [copied, setCopied] = useState(false);
   return (
      <div className="flex items-center gap-3 border-t border-[#f1e8d6] py-3 first:border-t-0 dark:border-[#2e2638]">
         <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold text-[#9a8a6a]">{label}</p>
            <p className={`select-text break-words font-extrabold ${big ? 'text-[26px] leading-8' : 'text-[17px] leading-6'}`}>{value}</p>
         </div>
         <button
            type="button"
            onClick={() => void copyText(value.replace(/[₱,\s]/g, '')).then(setCopied)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#fff3d6] px-4 text-[14px] font-extrabold text-[#6b4a00] active:scale-[0.98] dark:bg-[#2a220f] dark:text-[#ffd36b]"
         >
            <Copy className="size-4" aria-hidden="true" />
            {copied ? 'Copied' : 'Copy'}
         </button>
      </div>
   );
}

export default function PesoRepayCard({ loanId, owedUsd, preview }: { loanId: string; owedUsd: number; preview?: PesoRepayOptions }) {
   const queryClient = useQueryClient();
   const query = useQuery({ queryKey: ['peso-repay-options'], queryFn: fetchPesoRepayOptions, staleTime: 60_000, enabled: !preview });
   const options = preview ?? query.data;
   const [open, setOpen] = useState(false);
   const [ref, setRef] = useState('');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [sentHere, setSentHere] = useState<number | null>(null);

   if (!options || owedUsd <= 0) return null;
   const waiting = openFor(options, loanId);
   if (!options.enabled) {
      // Paused: no new payments, but what they already sent stays on the screen.
      if (!waiting) return null;
      const line = `${formatPesos(waiting.amount_php)} · ${borrowerStatusLine(waiting.status)}`;
      return waiting.status === 'received' || waiting.status === 'usdc_sent' ? <DoneRow>{line}</DoneRow> : <WaitRow>{line}</WaitRow>;
   }
   const pesos = pesosFor(owedUsd, options.rate);
   const payee = options.payee;

   const send = async () => {
      setBusy(true);
      setError(null);
      try {
         if (!preview) await sendPesoRepay(loanId, pesos, ref);
         setSentHere(pesos);
         void queryClient.invalidateQueries({ queryKey: ['peso-repay-options'] });
      } catch (e) {
         const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : null;
         setError(code === '23505' ? 'You already sent one. We are checking it.' : 'Not saved. Check your internet and try again.');
      } finally {
         setBusy(false);
      }
   };

   if (sentHere !== null || (waiting && waiting.status !== 'not_received')) {
      const status = sentHere !== null ? 'sent' : waiting!.status;
      const line = `${formatPesos(sentHere ?? waiting!.amount_php)} · ${borrowerStatusLine(status)}`;
      return status === 'sent' ? <WaitRow>{line}</WaitRow> : <DoneRow>{line}</DoneRow>;
   }

   return (
      <section
         className="overflow-hidden rounded-[22px] border border-[#ece0c4] bg-white shadow-[0_1px_2px_rgba(60,40,10,0.06)] dark:border-[#2e2638] dark:bg-[#1a1524]"
         aria-label="Pay with GCash or bank"
      >
         <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left active:bg-[#fbf6ec] dark:active:bg-[#231c2e]"
         >
            <span className="grid size-12 shrink-0 place-items-center rounded-[12px] bg-[#e8f4ff] text-[#0050a0] dark:bg-[#12243a] dark:text-[#8cc4ff]">
               <Banknote className="size-7" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
               <span className="block text-[17px] font-extrabold text-[#2a1d0e] dark:text-[#f5efe3]">Pay with GCash or bank</span>
               <span className="mt-0.5 block text-[14px] leading-[18px] text-[#6f5f40] dark:text-[#bfb29a]">
                  Send pesos to our team. No USDC needed.
               </span>
            </span>
            <ChevronDown className={`size-5 shrink-0 text-[#9a8a6a] transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
         </button>
         {open ? (
            <div className="flex flex-col gap-3 border-t border-[#f1e8d6] px-4 pb-4 pt-1 dark:border-[#2e2638]">
               {waiting?.status === 'not_received' ? (
                  <p className="pt-2 text-[14px] font-bold text-[#b45309] dark:text-[#fbbf24]">{borrowerStatusLine('not_received')}</p>
               ) : null}
               <div>
                  <CopyRow label="Send exactly" value={formatPesos(pesos)} big />
                  <p className="-mt-1 pb-2 text-[13px] font-semibold text-[#9a8a6a]">
                     ${owedUsd.toFixed(2)} at ₱{options.rate.toFixed(2)} per $1
                  </p>
                  <CopyRow
                     label={payee.method === 'bank' ? `${payee.provider} account number` : `${payee.provider} number`}
                     value={payee.account_number}
                  />
                  <CopyRow label="Account name" value={payee.account_name} />
               </div>
               <p className={LINE}>Send it from your own {payee.method === 'bank' ? 'bank' : 'GCash'}. We confirm within 24 hours.</p>
               <p className={LINE}>Your loan shows paid after we confirm. Send at least 1 day before your due day.</p>
               <label className="block text-[14px] font-bold text-[#6f5f40] dark:text-[#bfb29a]">
                  Reference number (optional)
                  <input
                     type="text"
                     inputMode="numeric"
                     value={ref}
                     maxLength={80}
                     onChange={(e) => setRef(e.target.value)}
                     className="mt-1 block min-h-[48px] w-full rounded-[14px] border border-[#ece0c4] bg-white px-3 text-[17px] font-semibold text-[#2a1d0e] dark:border-[#2e2638] dark:bg-[#100d17] dark:text-[#f5efe3]"
                  />
               </label>
               {error ? <p className="text-[14px] font-bold text-[#b45309] dark:text-[#fbbf24]">{error}</p> : null}
               <GoldButton busy={busy} onClick={() => void send()}>
                  I&apos;ve sent {formatPesos(pesos)}
               </GoldButton>
            </div>
         ) : null}
      </section>
   );
}

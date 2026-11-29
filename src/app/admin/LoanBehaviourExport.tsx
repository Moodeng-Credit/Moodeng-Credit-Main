import { useState } from 'react';

import { behaviourCsv, fetchBehaviourExport } from '@/app/admin/loanBehaviourCsv';

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

// "Export CSV" of the per-loan behaviour dataset for a date range (request date, Manila). Admins only
// (the RPC checks). See loanBehaviourCsv.ts.
export default function LoanBehaviourExport() {
   const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 90 * 86_400_000)));
   const [to, setTo] = useState(() => isoDay(new Date()));
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<string | null>(null);

   const run = async () => {
      setBusy(true);
      setNote(null);
      try {
         const result = await fetchBehaviourExport(from, to);
         if (!result.rows.length) {
            setNote('No loans in that range.');
            return;
         }
         const blob = new Blob([behaviourCsv(result.rows)], { type: 'text/csv;charset=utf-8' });
         const url = URL.createObjectURL(blob);
         const a = document.createElement('a');
         a.href = url;
         a.download = `moodeng-loan-behaviour-${from}-to-${to}.csv`;
         a.click();
         URL.revokeObjectURL(url);
         setNote(result.truncated ? `First ${result.rows.length} of ${result.count} rows (pick a shorter range).` : `${result.rows.length} loans.`);
      } catch (err) {
         setNote(`Export failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      } finally {
         setBusy(false);
      }
   };

   return (
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="loan-behaviour-export">
         <span className="font-black text-[#a89bb8]">Behaviour data</span>
         <input
            aria-label="From"
            className="rounded-full bg-[#241044] px-3 py-1 font-bold text-white"
            onChange={(e) => setFrom(e.target.value)}
            type="date"
            value={from}
         />
         <span className="text-[#a89bb8]">to</span>
         <input aria-label="To" className="rounded-full bg-[#241044] px-3 py-1 font-bold text-white" onChange={(e) => setTo(e.target.value)} type="date" value={to} />
         <button
            className="rounded-full bg-[#1c053d] px-4 py-1.5 font-black text-white disabled:opacity-50"
            disabled={busy || !from || !to}
            onClick={() => void run()}
            type="button"
         >
            {busy ? 'Exporting…' : 'Export CSV'}
         </button>
         {note ? <span className="text-[#d9c9f5]">{note}</span> : null}
      </div>
   );
}

import { useState } from 'react';

import { Download } from 'lucide-react';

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
         setNote(
            result.truncated
               ? `First ${result.rows.length} of ${result.count} rows (pick a shorter range).`
               : `${result.rows.length} loans.`
         );
      } catch (err) {
         setNote(`Export failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      } finally {
         setBusy(false);
      }
   };

   return (
      <div className="money-form" data-testid="loan-behaviour-export">
         <p className="money-dim col-span-full">How each loan went, by the day it was asked for (Manila). For a spreadsheet.</p>
         <label className="money-field">
            From
            <input className="bento-field" onChange={(e) => setFrom(e.target.value)} type="date" value={from} />
         </label>
         <label className="money-field">
            To
            <input className="bento-field" onChange={(e) => setTo(e.target.value)} type="date" value={to} />
         </label>
         <button className="bento-btn" data-kind="ink" disabled={busy || !from || !to} onClick={() => void run()} type="button">
            <Download aria-hidden className="size-[18px]" strokeWidth={2.4} />
            {busy ? 'Exporting…' : 'Export CSV'}
         </button>
         {note ? (
            <p className="col-span-full font-semibold" role="status">
               {note}
            </p>
         ) : null}
      </div>
   );
}

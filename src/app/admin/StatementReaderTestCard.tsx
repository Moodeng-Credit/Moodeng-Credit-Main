'use client';

import { useState } from 'react';

import {
   CUT_ON_CHOICES,
   type CutOn,
   READER_FILE_TYPES,
   readerFilesProblem,
   STATEMENT_READERS,
   type StatementReaderId,
   type StatementReaderResult,
   STRIP_READERS,
   summaryLines,
   summaryText,
   whatItRead
} from '@/app/admin/statementReaderSummary';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → More → Test lab: run made-up statement photos through one candidate reader (the live DeepSeek reader or a
// Gemini variant) and see what it read. The photos go straight to admin-messenger in the request; nothing is saved.

const cardClass = 'space-y-3 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4 sm:p-5';
const smallButton = 'rounded-lg border border-[#2a1453] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60';

export default function StatementReaderTestCard() {
   const [files, setFiles] = useState<File[]>([]);
   const [arm, setArm] = useState<StatementReaderId>('current');
   const [cutOn, setCutOn] = useState<CutOn>('vercel');
   const cuts = STRIP_READERS.includes(arm);
   const [busy, setBusy] = useState(false);
   const [result, setResult] = useState<StatementReaderResult | null>(null);
   const [copied, setCopied] = useState(false);
   const problem = readerFilesProblem(files);

   const run = async () => {
      if (problem) return;
      setBusy(true);
      setResult(null);
      setCopied(false);
      const form = new FormData();
      form.set('action', 'statement_reader_test');
      form.set('arm', arm);
      if (cuts) form.set('cut_on', cutOn);
      for (const file of files) form.append('files', file);
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-messenger', { body: form });
      let next = data as StatementReaderResult | null;
      if (error) {
         const context = (error as { context?: { json?: () => Promise<StatementReaderResult> } }).context;
         next = (await context?.json?.().catch(() => null)) ?? { error: error.message };
      }
      setResult(next ?? { error: 'No response' });
      setBusy(false);
   };

   const download = () => {
      if (!result) return;
      const blob = new Blob([JSON.stringify(result, null, 1)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `statement-reader-${result.arm ?? arm}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
      link.click();
      URL.revokeObjectURL(url);
   };

   const copy = async () => {
      if (!result) return;
      await navigator.clipboard.writeText(summaryText(result)).catch(() => undefined);
      setCopied(true);
   };

   const failed = Boolean(result && (result.error || result.stats?.error));

   return (
      <div className={cardClass}>
         <p className="text-base font-bold text-white">Statement photo reader</p>
         <p className="text-sm text-[#a89bb8]">Test only. Use made-up papers. Nothing is saved.</p>
         <div className="flex flex-wrap items-center gap-2">
            <input
               type="file"
               multiple
               accept={READER_FILE_TYPES.join(',')}
               onChange={(event) => {
                  setFiles(Array.from(event.target.files ?? []));
                  setResult(null);
               }}
               className="max-w-[260px] text-xs text-[#a89bb8]"
            />
            <select
               value={arm}
               onChange={(event) => setArm(event.target.value as StatementReaderId)}
               className="rounded-lg border border-[#2a1453] bg-[#1c0a3a] px-2 py-1.5 text-xs text-white"
            >
               {STATEMENT_READERS.map((reader) => (
                  <option key={reader.id} value={reader.id}>
                     {reader.label}
                  </option>
               ))}
            </select>
            {cuts ? (
               <label className="flex items-center gap-1.5 text-xs text-[#a89bb8]">
                  Cut the picture on:
                  <select
                     value={cutOn}
                     onChange={(event) => setCutOn(event.target.value as CutOn)}
                     className="rounded-lg border border-[#2a1453] bg-[#1c0a3a] px-2 py-1.5 text-xs text-white"
                  >
                     {CUT_ON_CHOICES.map((choice) => (
                        <option key={choice.id} value={choice.id}>
                           {choice.label}
                        </option>
                     ))}
                  </select>
               </label>
            ) : null}
            <button type="button" onClick={() => void run()} disabled={busy || Boolean(problem)} className={smallButton}>
               {busy ? 'Reading…' : 'Run'}
            </button>
         </div>
         {files.length ? (
            <p className="text-xs text-[#a89bb8]">
               {files.length} photo{files.length === 1 ? '' : 's'}:{' '}
               {files.map((file) => `${file.name} (${Math.round(file.size / 1024)} KB)`).join(', ')}
            </p>
         ) : null}
         {problem && files.length ? <p className="text-xs text-amber-300">{problem}</p> : null}
         {busy ? <p className="text-xs text-[#a89bb8]">This can take a minute.</p> : null}
         {result ? (
            <>
               <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl border border-[#2a1453] p-3 text-sm">
                  {summaryLines(result).map(([label, value]) => (
                     <div key={label} className="contents">
                        <dt className="text-[#a89bb8]">{label}</dt>
                        <dd
                           className={
                              label === 'Error' || label === 'Cut off' ? 'break-words font-semibold text-red-300' : 'break-words text-white'
                           }
                        >
                           {value}
                        </dd>
                     </div>
                  ))}
               </dl>
               {whatItRead(result) ? (
                  <details className="rounded-xl border border-[#2a1453] p-3 text-xs text-[#a89bb8]">
                     <summary className="cursor-pointer font-semibold text-white">What it read</summary>
                     <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words">{whatItRead(result)}</pre>
                  </details>
               ) : null}
               <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={download} disabled={!result.rows} className={smallButton}>
                     Download rows (JSON)
                  </button>
                  <button type="button" onClick={() => void copy()} className={smallButton}>
                     {copied ? 'Copied' : 'Copy summary'}
                  </button>
               </div>
               {failed ? null : <p className="text-xs text-emerald-300">Done. Score it with fixtures/statement-photo/score.ts.</p>}
            </>
         ) : null}
      </div>
   );
}

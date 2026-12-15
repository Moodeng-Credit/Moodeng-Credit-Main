import { useState } from 'react';

import { Check, CircleHelp, Copy, Minus, TriangleAlert } from 'lucide-react';

import type { AnswerMark } from '@/app/admin/scorecard/answerChecks';
import { type EmmaChecklist as Checklist, type ChecklistItem, missingText } from '@/app/admin/scorecard/emmaChecklist';

// Emma's list at the top of the scorecard (call sheet and user page): the 13 answers and the papers, each ✓ with the
// answer in plain words, or "Missing" in amber; "Copy missing questions" puts the missing ones on the clipboard as
// plain text to paste in chat. Drawn from emmaChecklist.ts; display only.

/** Green: a paper or the history says it. Amber: a month of history on file and it is not there. Grey: only their word. */
const MARK_TONE: Record<AnswerMark, string> = {
   proven: 'text-emerald-500',
   seen: 'text-emerald-500',
   not_seen: 'font-bold text-amber-500',
   said: 'text-[#8c7fa3]'
};

function Item({ item }: { item: ChecklistItem }) {
   const Icon = item.status === 'ok' ? Check : item.status === 'missing' ? TriangleAlert : item.status === 'unknown' ? CircleHelp : Minus;
   const tone = item.status === 'ok' ? 'text-emerald-500' : item.status === 'missing' ? 'text-amber-500' : 'text-[#8c7fa3]';
   return (
      <li className="flex items-start gap-1.5 text-xs" data-item={item.key} data-status={item.status}>
         <Icon aria-hidden="true" className={`mt-px size-3.5 shrink-0 ${tone}`} />
         <span className="min-w-0 break-words">
            <span className="font-black">{item.label}</span>{' '}
            <span
               className={
                  item.status === 'missing' ? 'font-bold text-amber-500' : item.status === 'ok' ? 'text-[#cfc6dd]' : 'text-[#8c7fa3]'
               }
            >
               {item.text}
            </span>
            {item.source ? <span className="text-[#8c7fa3]"> · {item.source}</span> : null}
            {item.note ? (
               <span className={`block ${item.note.warn ? 'font-bold text-amber-500' : 'text-[#8c7fa3]'}`} data-testid="emma-landing">
                  {item.note.text}
               </span>
            ) : null}
            {item.check ? (
               <span className={`block ${MARK_TONE[item.check.mark]}`} data-mark={item.check.mark} data-testid="emma-check">
                  {item.check.text}
               </span>
            ) : null}
         </span>
      </li>
   );
}

export function EmmaChecklistBlock({ checklist: c, narrow = false }: { checklist: Checklist; narrow?: boolean }) {
   const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
   const text = missingText(c);
   const copy = async () => {
      if (!text) return;
      try {
         await navigator.clipboard.writeText(text);
         setCopied('yes');
      } catch {
         setCopied('failed');
      }
      setTimeout(() => setCopied(null), 2000);
   };
   return (
      <div className="mb-3 border-b border-[#2a1453] pb-3" data-testid="emma-checklist">
         <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-black" data-testid="emma-header">
               {c.header}
            </p>
            {text ? (
               <button
                  className="inline-flex items-center gap-1 rounded-lg border border-[#4a3a66] px-2 py-1 text-[11px] font-black text-[#cfc6dd] hover:border-[#8c7fa3]"
                  data-testid="emma-copy"
                  onClick={() => void copy()}
                  title={text}
                  type="button"
               >
                  <Copy aria-hidden="true" className="size-3" />
                  {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy missing questions'}
               </button>
            ) : null}
         </div>
         <div className={`mt-2 grid gap-x-5 gap-y-3 ${narrow ? '' : 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'}`}>
            <div>
               <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Answers</p>
               <ol className="mt-1.5 space-y-1">
                  {c.answers.map((a) => (
                     <Item item={a} key={a.key} />
                  ))}
               </ol>
            </div>
            <div>
               <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Papers</p>
               <ul className="mt-1.5 space-y-1">
                  {c.papers.map((p) => (
                     <Item item={p} key={p.key} />
                  ))}
               </ul>
            </div>
         </div>
      </div>
   );
}

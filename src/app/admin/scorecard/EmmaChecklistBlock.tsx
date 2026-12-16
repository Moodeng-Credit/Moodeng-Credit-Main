import { useState } from 'react';

import { Check, Circle, CircleHelp, Copy, Minus } from 'lucide-react';

import type { AnswerMark } from '@/app/admin/scorecard/answerChecks';
import { type EmmaChecklist as Checklist, type ChecklistItem, missingText } from '@/app/admin/scorecard/emmaChecklist';

// Emma's list under the evidence card (call sheet and user page): the 13 answers, each with the answer in plain words or
// "Missing"; "Copy missing questions" puts the missing ones, papers included, on the clipboard as plain text to paste in
// chat. The papers have their own rows on the evidence card above; only the GScore screenshot is listed here, next to the
// answer it backs. Drawn from emmaChecklist.ts; display only.

/** Green: a paper or the history says it. Amber: a month of history on file and it is not there. Grey: only their word. */
const MARK_TONE: Record<AnswerMark, string> = {
   proven: 'text-emerald-300',
   seen: 'text-emerald-300',
   not_seen: 'text-amber-300',
   said: 'text-[#a89bb8]'
};

function Item({ item }: { item: ChecklistItem }) {
   const Icon = item.status === 'ok' ? Check : item.status === 'missing' ? Circle : item.status === 'unknown' ? CircleHelp : Minus;
   const tone = item.status === 'ok' ? 'text-emerald-300' : item.status === 'missing' ? 'text-white' : 'text-[#a89bb8]';
   return (
      <li className="flex items-start gap-2 text-[13px] leading-snug" data-item={item.key} data-status={item.status}>
         <Icon aria-hidden="true" className={`mt-0.5 size-3.5 shrink-0 ${tone}`} />
         <span className="min-w-0 break-words">
            <span className="text-[#a89bb8]">{item.label}</span>{' '}
            <span
               className={
                  item.status === 'missing' ? 'font-bold text-white' : item.status === 'ok' ? 'font-semibold text-white' : 'text-[#a89bb8]'
               }
            >
               {item.text}
            </span>
            {item.source ? <span className="text-[#a89bb8]"> ({item.source})</span> : null}
            {item.note ? (
               <span className={`block ${item.note.warn ? 'text-amber-300' : 'text-[#a89bb8]'}`} data-testid="emma-landing">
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
   // Right after the answer it backs.
   const shot = c.papers.filter((p) => p.key === 'gscore_shot' && p.status !== 'not_needed');
   const items = c.answers.flatMap((a) => (a.key === 'gscore' ? [a, ...shot] : [a]));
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
      <div className="mt-4 border-t border-[#2a1453] pt-4" data-testid="emma-checklist">
         <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white" data-testid="emma-header">
               What they told us: {c.answered} of {c.answers.length} answered
            </h3>
            {text ? (
               <button
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#4a3a66] px-2.5 py-1.5 text-[13px] font-semibold text-white hover:border-[#8c7fa3]"
                  data-testid="emma-copy"
                  onClick={() => void copy()}
                  title={text}
                  type="button"
               >
                  <Copy aria-hidden="true" className="size-3.5" />
                  {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy missing questions'}
               </button>
            ) : null}
         </div>
         <ol className={`mt-2 ${narrow ? 'space-y-1.5' : 'columns-2 gap-x-6 [&>li]:mb-1.5 [&>li]:break-inside-avoid'}`}>
            {items.map((a) => (
               <Item item={a} key={a.key} />
            ))}
         </ol>
      </div>
   );
}

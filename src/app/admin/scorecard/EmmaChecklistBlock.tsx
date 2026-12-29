import { useId, useState } from 'react';

import { Check, Circle, CircleHelp, Copy, Minus, TriangleAlert } from 'lucide-react';

import type { AnswerMark } from '@/app/admin/scorecard/answerChecks';
import { type EmmaChecklist as Checklist, type ChecklistItem, missingText } from '@/app/admin/scorecard/emmaChecklist';
import { FoldBox, FoldLink } from '@/app/admin/scorecard/FoldBox';

// Emma's list under the evidence card (call sheet and user page): the 13 answers, each with the answer in plain words or
// "Missing". On screen at once only what needs a look; the answers that are fine are one tap further. "Copy missing
// questions" puts the missing ones, papers included, on the clipboard as plain text to paste in chat. The papers have their
// own rows on the evidence card above; only the GScore screenshot is listed here, next to the answer it backs. Drawn from
// emmaChecklist.ts; display only.

/** Green: a paper or the history says it. Amber: a month of history on file and it is not there. Grey: only their word. */
const MARK_TONE: Record<AnswerMark, string> = {
   proven: 'text-emerald-300',
   seen: 'text-emerald-300',
   not_seen: 'text-amber-300',
   said: 'text-[#a89bb8]'
};

/** Something we hold speaks against this answer. */
const warns = (i: ChecklistItem) => i.note?.warn === true || i.check?.mark === 'not_seen';
/** Fine as it is, so it can wait behind "Show the answered". */
const isFine = (i: ChecklistItem) => (i.status === 'ok' || i.status === 'not_needed') && !warns(i);

/** Has more to say than its name and "Missing", so it takes a line of its own. */
const long = (i: ChecklistItem) => !!(i.note || i.check || i.source) || i.text.length > 24;

/** Small tags next to each other: what is missing is a word or two each. */
function Items({ items, id }: { items: ChecklistItem[]; id?: string }) {
   return (
      <ol className="ev-tags mt-1.5" id={id}>
         {items.map((a) => (
            <Item item={a} key={a.key} />
         ))}
      </ol>
   );
}

function Item({ item }: { item: ChecklistItem }) {
   const Icon = warns(item)
      ? TriangleAlert
      : item.status === 'ok'
        ? Check
        : item.status === 'missing'
          ? Circle
          : item.status === 'unknown'
            ? CircleHelp
            : Minus;
   const tone = warns(item)
      ? 'text-amber-300'
      : item.status === 'ok'
        ? 'text-emerald-300'
        : item.status === 'missing'
          ? 'text-white'
          : 'text-[#a89bb8]';
   return (
      <li
         className="ev-tag"
         data-full={long(item) ? '' : undefined}
         data-item={item.key}
         data-status={item.status}
         data-tone={warns(item) ? 'butter' : undefined}
      >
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

export function EmmaChecklistBlock({ checklist: c }: { checklist: Checklist }) {
   const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
   const [open, setOpen] = useState(false);
   const id = useId();
   const text = missingText(c);
   // Right after the answer it backs.
   const shot = c.papers.filter((p) => p.key === 'gscore_shot' && p.status !== 'not_needed');
   const items = c.answers.flatMap((a) => (a.key === 'gscore' ? [a, ...shot] : [a]));
   // Counted in answers, like the title: the GScore screenshot is a paper, it only comes along with its answer.
   const count = c.answers.filter(isFine).length;
   const fine = count ? items.filter(isFine) : [];
   const look = items.filter((i) => !fine.includes(i));
   // An answer with a warning is on screen already, so the rest are "the other".
   const others = c.answers.some((i) => i.status === 'ok' && warns(i)) ? 'other ' : '';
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
      <div className="mt-3" data-testid="emma-checklist">
         <FoldBox
            art="ask"
            name="told"
            title={`What they told us: ${c.answered} of ${c.answers.length} answered`}
            titleTestId="emma-header"
         >
            {look.length ? <Items items={look} /> : null}
            {fine.length || text ? (
               <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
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
                  {fine.length ? (
                     <span className="-ml-1">
                        <FoldLink
                           aria-controls={open ? id : undefined}
                           data-testid="emma-more"
                           onClick={() => setOpen((v) => !v)}
                           open={open}
                        >
                           {open ? 'Hide the answered' : `Show the ${others}${count} answered`}
                        </FoldLink>
                     </span>
                  ) : null}
               </div>
            ) : null}
            {open && fine.length ? <Items id={id} items={fine} /> : null}
         </FoldBox>
      </div>
   );
}

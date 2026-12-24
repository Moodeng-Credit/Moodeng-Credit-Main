import { useEffect, useRef, useState } from 'react';

import { type Paper, PAPER_WHY_MAX, type PaperId, paperOffersNone, PAPERS_COPY, type PapersLanguage, paperText } from '@/lib/papersStep';

/**
 * "I can't get this" under the papers step (2026-12-25): which paper, and why, in their words. It used to open Messenger
 * and save nothing, so the team never knew. It is a note for the team: the paper stays asked, and can still be sent.
 * Every paper is named, also when there is only one: with two or more nothing is picked for them, so a reason never lands on
 * the wrong paper. The electric bill asks its own question ("how do you pay for electricity"). After one is saved they can
 * report the next. Facebook stays one tap away inside the box. What they type is never in a recording.
 */
export default function CantGetPaper({
   papers,
   language,
   href,
   onOpen,
   onFacebook,
   onSend
}: {
   /** The papers still asked for. */
   papers: Paper[];
   language: PapersLanguage;
   /** Our Facebook chat. */
   href: string;
   onOpen: () => void;
   onFacebook: () => void;
   onSend: (paper: Paper, why: string) => Promise<boolean>;
}) {
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   const [open, setOpen] = useState(false);
   const [picked, setPicked] = useState<PaperId | null>(null);
   const [why, setWhy] = useState('');
   const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'saved'>('idle');
   const [said, setSaid] = useState<PaperId[]>([]);
   const box = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (open) box.current?.scrollIntoView?.({ block: 'nearest' });
   }, [open, state]);

   const paper = papers.find((p) => p.id === picked) ?? (papers.length === 1 ? papers[0] : null);
   const electric = paper !== null && paperOffersNone(paper);
   const facebook = (
      <a
         className="flex min-h-[44px] items-center justify-center text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]"
         href={href}
         onClick={onFacebook}
         rel="noopener noreferrer"
         target="_blank"
      >
         {copy.cantGetFacebook}
      </a>
   );
   const start = (
      <button
         className="min-h-[44px] self-center text-[14px] font-semibold text-[#7b6b8c] underline-offset-2 hover:underline dark:text-[#b9abcc]"
         data-testid="papers-cant-get"
         onClick={() => {
            setPicked(null);
            setState('idle');
            setOpen(true);
            onOpen();
         }}
         type="button"
      >
         {copy.cantGet}
      </button>
   );
   if (!open) return start;
   if (state === 'saved')
      return (
         <div
            className="flex flex-col gap-1 rounded-[16px] border-2 border-[#e5ddf0] px-4 py-3 dark:border-[#3a2d4f]"
            data-testid="papers-cant-get-saved"
            ref={box}
            role="status"
         >
            <p className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.cantGetSaved}</p>
            <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.cantGetStill}</p>
            {/* Another one they can't get: the same button again. */}
            {papers.some((p) => !said.includes(p.id)) ? start : null}
            {facebook}
         </div>
      );
   const send = async () => {
      if (!paper) return;
      setState('busy');
      const ok = await onSend(paper, why.trim()).catch(() => false);
      if (ok) {
         setWhy('');
         setSaid((had) => [...had, paper.id]);
      }
      setState(ok ? 'saved' : 'failed');
   };
   return (
      <div
         className="ph-no-capture flex flex-col gap-2 rounded-[16px] border-2 border-[#e5ddf0] px-4 py-3 dark:border-[#3a2d4f]"
         data-clarity-mask="true"
         data-testid="papers-cant-get-box"
         ref={box}
      >
         <fieldset className="flex flex-col">
            <legend className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.cantGetWhich}</legend>
            {papers.map((p) => (
               <label className="flex min-h-[44px] items-center gap-3 text-[15px] text-[#3b2f4a] dark:text-[#f5f0ff]" key={p.id}>
                  <input
                     checked={p.id === paper?.id}
                     className="size-5 shrink-0 accent-[#6b55f7]"
                     name="cant-get-paper"
                     onChange={() => setPicked(p.id)}
                     type="radio"
                     value={p.id}
                  />
                  <span>{paperText(p.label, language)}</span>
               </label>
            ))}
         </fieldset>
         {electric ? <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.lastBillAsk}</p> : null}
         <label className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor="cant-get-why">
            {electric ? copy.noBillAsk : copy.cantGetWhy}
         </label>
         <textarea
            className="min-h-[64px] w-full resize-none rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 py-2 text-[16px] leading-[21px] text-[#3b2f4a] placeholder:text-[#8a7c9c] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#a99cbb]"
            data-ph-mask="true"
            id="cant-get-why"
            maxLength={PAPER_WHY_MAX}
            onChange={(e) => setWhy(e.target.value)}
            placeholder={electric ? copy.noBillExample : copy.cantGetExample}
            rows={2}
            value={why}
         />
         {state === 'failed' ? (
            <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
               {copy.sendFailed}
            </p>
         ) : null}
         <button
            className="min-h-[44px] rounded-[12px] border-2 border-[#6b55f7] px-5 text-[15px] font-bold text-[#6b55f7] disabled:opacity-40 dark:text-[#b4a6ff]"
            disabled={state === 'busy' || !paper || why.trim().length < 3}
            onClick={() => void send()}
            type="button"
         >
            {copy.cantGetSend}
         </button>
         {facebook}
      </div>
   );
}

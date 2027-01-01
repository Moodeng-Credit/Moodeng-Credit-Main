import { type ChangeEvent, useEffect, useRef, useState } from 'react';

import { Check, Upload } from 'lucide-react';

import { ACCEPT, MAX_BYTES } from '@/app/documents/incomeDocUpload';
import { usePickerWatch } from '@/app/screen/PickerHelp';
import { cantEnd } from '@/lib/cantGet';
import { OTHER_WHAT_MAX, OTHER_WHAT_MIN, takesOtherProof } from '@/lib/limitChoice';
import { type Paper, PAPER_WHY_MAX, type PaperId, paperOffersNone, PAPERS_COPY, type PapersLanguage, paperText } from '@/lib/papersStep';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';

/**
 * "I can't get this" under the papers step (2026-12-25): which paper, and why, in their words. It used to open Messenger
 * and save nothing, so the team never knew. It is a note for the team: the paper stays asked, and can still be sent. After it they read what
 * is true now (src/lib/cantGet.ts): the request can go without it, or the paper is still needed and here is the guide to it.
 * Every paper is named, also when there is only one: with two or more nothing is picked for them, so a reason never lands on
 * the wrong paper. The electric bill asks its own question ("how do you pay for electricity"). After one is saved they can
 * report the next. Facebook stays one tap away inside the box. What they type is never in a recording.
 * Good repeat borrowers (src/lib/limitChoice.ts, George 2026-12-29) get two ways on here: send something else for that
 * paper (a person decides), or keep the limit they have, with no papers.
 */
export default function CantGetPaper({
   papers,
   language,
   href,
   onOpen,
   onFacebook,
   onSend,
   onOther,
   keepUsd = null,
   onKeep,
   rows = papers,
   park = true,
   onEnded,
   onGuide
}: {
   /** The papers still asked for. */
   papers: Paper[];
   language: PapersLanguage;
   /** Our Facebook chat. */
   href: string;
   onOpen: () => void;
   onFacebook: () => void;
   onSend: (paper: Paper, why: string) => Promise<boolean>;
   /** "Send something else" for a paper; missing = not offered. */
   onOther?: (paper: Paper, files: File[], what: string) => Promise<boolean>;
   /** What they may keep borrowing without papers; null = not offered. */
   keepUsd?: number | null;
   onKeep?: () => Promise<boolean>;
   /** Every paper of the list as it is now: where the one they told us about stands. */
   rows?: Paper[];
   park?: boolean;
   /** An answer is on its way or in: keep this here, also when nothing is asked any more. False = they start again. */
   onEnded?: (there: boolean) => void;
   /** Open the guide to a paper that is still needed; missing = no guide in their language. */
   onGuide?: (paper: PaperId) => void;
}) {
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   const [open, setOpen] = useState(false);
   const [picked, setPicked] = useState<PaperId | null>(null);
   const [why, setWhy] = useState('');
   const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'saved'>('idle');
   const [said, setSaid] = useState<PaperId[]>([]);
   /** They went to our chat: the box says that this alone changes nothing here. */
   const [chat, setChat] = useState(false);
   const [what, setWhat] = useState('');
   const [files, setFiles] = useState<File[]>([]);
   /** They have nothing else either: the plain "why" for the team. */
   const [sentOther, setSentOther] = useState(false);
   const [nothing, setNothing] = useState(false);
   const [keeping, setKeeping] = useState<'idle' | 'busy' | 'failed'>('idle');
   const input = useRef<HTMLInputElement>(null);
   const camera = useRef<HTMLInputElement>(null);
   const picker = usePickerWatch();
   const addFiles = (e: ChangeEvent<HTMLInputElement>) => {
      const chosen = [...(e.target.files ?? [])];
      e.target.value = '';
      if (!chosen.length) return;
      picker.setBlocked(false);
      // Ten a send, and none too big (the same limits as every paper).
      const fits = chosen.length <= 10 && chosen.every((f) => f.size <= MAX_BYTES);
      setState(fits ? 'idle' : 'failed');
      if (fits) setFiles(chosen);
   };
   const box = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (open) box.current?.scrollIntoView?.({ block: 'nearest' });
   }, [open, state]);

   const paper = papers.find((p) => p.id === picked) ?? (papers.length === 1 ? papers[0] : null);
   const electric = paper !== null && paperOffersNone(paper);
   const other = Boolean(onOther) && !nothing && paper !== null && takesOtherProof(paper);
   const facebook = (
      <>
         <a
            className="flex min-h-[44px] items-center justify-center text-center text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]"
            href={href}
            onClick={() => {
               setChat(true);
               onFacebook();
            }}
            rel="noopener noreferrer"
            target="_blank"
         >
            {copy.cantGetFacebook}
         </a>
         {chat ? (
            <p className="text-center text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]" data-end="chat" role="status">
               {copy.cantGetChat}
            </p>
         ) : null}
      </>
   );
   const start = (
      <button
         className="min-h-[44px] self-center text-[14px] font-semibold text-[#7b6b8c] underline-offset-2 hover:underline dark:text-[#b9abcc]"
         data-testid="papers-cant-get"
         onClick={() => {
            setPicked(null);
            setState('idle');
            setNothing(false);
            setChat(false);
            setOpen(true);
            onEnded?.(false);
            onOpen();
         }}
         type="button"
      >
         {copy.cantGet}
      </button>
   );
   if (!open) return papers.length ? start : null;
   if (state === 'saved') {
      const last = rows.find((p) => p.id === said[said.length - 1]);
      const goes = !last || cantEnd(last, park) === 'goes_out';
      const guide = !goes && last && last.code !== 'garbled_print' ? onGuide : undefined;
      return (
         <div
            className="flex flex-col gap-1 rounded-[16px] border-2 border-[#e5ddf0] px-4 py-3 dark:border-[#3a2d4f]"
            data-end={goes ? 'goes_out' : 'still_needed'}
            data-testid="papers-cant-get-saved"
            ref={box}
            role="status"
         >
            {last ? (
               <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{paperText(last.label, language)}</p>
            ) : null}
            <p className="text-[16px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {goes ? copy.cantGetGoes : sentOther ? copy.otherSaved : copy.cantGetStill}
            </p>
            <p className="text-[14px] leading-[19px] text-[#594d65] dark:text-[#d9cfe8]">
               {goes ? (
                  <>
                     {last?.state !== 'waiting_team' ? null : sentOther ? (
                        <span>{copy.otherSaved}</span>
                     ) : park ? (
                        <span>{copy.cantGetLook}</span>
                     ) : null}{' '}
                     {papers.length ? <span>{copy.cantGetOthers}</span> : null}
                  </>
               ) : sentOther ? null : (
                  <>
                     <span>{copy.cantGetRead}</span> {guide ? <span>{copy.cantGetGuide}</span> : null}
                  </>
               )}
            </p>
            {guide && last ? (
               <button
                  className="mt-2 min-h-[48px] rounded-[12px] border-2 border-[#6b55f7] px-4 text-[16px] font-bold text-[#6b55f7] dark:text-[#b4a6ff]"
                  data-testid="papers-cant-get-guide"
                  onClick={() => guide(last.id)}
                  type="button"
               >
                  {(TWO_MONTHS_COPY[language] ?? TWO_MONTHS_COPY.en).how}
               </button>
            ) : null}
            {/* Another one they can't get: the same button again. */}
            {papers.some((p) => !said.includes(p.id)) ? start : null}
            {goes ? null : facebook}
         </div>
      );
   }
   const send = async () => {
      if (!paper) return;
      setState('busy');
      // Before the answer: it can take this paper off the list, and the box must still be there to say so.
      onEnded?.(true);
      const ok = await (other && onOther ? onOther(paper, files, what.trim()) : onSend(paper, why.trim())).catch(() => false);
      if (ok) {
         setSentOther(other);
         setWhy('');
         setWhat('');
         setFiles([]);
         setSaid((had) => [...had, paper.id]);
         setChat(false);
      }
      setState(ok ? 'saved' : 'failed');
   };
   const keep = async () => {
      if (!onKeep || keeping === 'busy') return;
      setKeeping('busy');
      setKeeping((await onKeep().catch(() => false)) ? 'idle' : 'failed');
   };
   const limit = keepUsd === null ? '' : `$${keepUsd}`;
   const field =
      'w-full rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 py-2 text-[16px] leading-[21px] text-[#3b2f4a] placeholder:text-[#8a7c9c] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#a99cbb]';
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
         {other && paper ? (
            <div className="flex flex-col gap-2" data-testid="papers-other">
               <p className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.otherTitle}</p>
               <p className="-mt-1.5 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                  {copy.otherHint[paper.id as keyof typeof copy.otherHint]}
               </p>
               <button
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#b9aef9] px-3 text-[15px] font-bold text-[#6b55f7] dark:border-[#4a3d80] dark:text-[#b4a6ff]"
                  onClick={() => picker.open(input.current)}
                  type="button"
               >
                  {files.length ? (
                     <Check aria-hidden="true" className="shrink-0" size={16} />
                  ) : (
                     <Upload aria-hidden="true" className="shrink-0" size={16} />
                  )}
                  <span className="min-w-0 truncate">{files.length ? files.map((f) => f.name).join(', ') : copy.otherAdd}</span>
               </button>
               <input accept={ACCEPT} data-testid="papers-other-input" hidden multiple onChange={addFiles} ref={input} type="file" />
               {/* Facebook's own browser opens no photos: the camera still works there. */}
               {picker.blocked ? (
                  <button
                     className="min-h-[44px] rounded-[12px] border-2 border-[#e5ddf0] px-3 text-[14px] font-bold text-[#6b55f7] dark:border-[#3a2d4f] dark:text-[#b4a6ff]"
                     onClick={() => camera.current?.click()}
                     type="button"
                  >
                     {copy.otherCamera}
                  </button>
               ) : null}
               <input accept="image/*" capture="environment" hidden onChange={addFiles} ref={camera} type="file" />
               <label className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor="other-what">
                  {copy.otherWhat}
               </label>
               <input
                  className={`min-h-[44px] ${field}`}
                  data-ph-mask="true"
                  id="other-what"
                  maxLength={OTHER_WHAT_MAX}
                  onChange={(e) => setWhat(e.target.value)}
                  placeholder={paper.id === 'papers_payslips' ? copy.otherExample : undefined}
                  type="text"
                  value={what}
               />
            </div>
         ) : null}
         {!other && electric ? <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.lastBillAsk}</p> : null}
         {other ? null : (
            <label className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor="cant-get-why">
               {electric ? copy.noBillAsk : copy.cantGetWhy}
            </label>
         )}
         {other ? null : (
            <textarea
               className={`min-h-[64px] resize-none ${field}`}
               data-ph-mask="true"
               id="cant-get-why"
               maxLength={PAPER_WHY_MAX}
               onChange={(e) => setWhy(e.target.value)}
               placeholder={electric ? copy.noBillExample : copy.cantGetExample}
               rows={2}
               value={why}
            />
         )}
         {state === 'failed' ? (
            <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
               {copy.sendFailed}
            </p>
         ) : null}
         <button
            className="min-h-[44px] rounded-[12px] border-2 border-[#6b55f7] px-5 text-[15px] font-bold text-[#6b55f7] disabled:opacity-40 dark:text-[#b4a6ff]"
            disabled={state === 'busy' || !paper || (other ? !files.length || what.trim().length < OTHER_WHAT_MIN : why.trim().length < 3)}
            onClick={() => void send()}
            type="button"
         >
            {other ? copy.otherSend : copy.cantGetSend}
         </button>
         {other ? (
            <button
               className="min-h-[44px] text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
               data-testid="papers-other-nothing"
               onClick={() => {
                  setState('idle');
                  setNothing(true);
               }}
               type="button"
            >
               {copy.otherNothing}
            </button>
         ) : null}
         {onKeep && keepUsd !== null ? (
            <div
               className="mt-1 flex flex-col gap-2 rounded-[14px] bg-[#e2f6e6] px-3.5 py-3 dark:bg-[#123222]"
               data-testid="papers-keep-limit"
            >
               <p className="flex items-baseline justify-between gap-3 text-[15px] font-bold leading-[20px] text-[#1f4d28] dark:text-[#d6f7df]">
                  <span className="min-w-0">{copy.keepOr}</span>
                  <span className="shrink-0 text-[20px] font-extrabold">{limit}</span>
               </p>
               <p className="-mt-1.5 text-[14px] leading-[19px] text-[#256b30] dark:text-[#a5e8bb]">{copy.keepLine}</p>
               {keeping === 'failed' ? (
                  <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
                     {copy.sendFailed}
                  </p>
               ) : null}
               <button
                  className="min-h-[44px] rounded-[12px] bg-[#256b30] px-4 text-[15px] font-bold text-white disabled:opacity-40"
                  disabled={keeping === 'busy' || state === 'busy'}
                  onClick={() => void keep()}
                  type="button"
               >
                  {copy.keepButton}
               </button>
            </div>
         ) : null}
         {facebook}
      </div>
   );
}

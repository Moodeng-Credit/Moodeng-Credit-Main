import { useEffect, useRef, useState } from 'react';

import { Loader2, Plus } from 'lucide-react';

import { PHOTO_ACCEPT } from '@/app/documents/incomeDocUpload';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import type { PaperAsk } from '@/lib/papersStep';

// One of our AI's questions about a paper they sent, right where they sent it, one at a time (George, 2026-12-17: the
// questions only showed on /documents, so people who used another form never saw them). A screenshot question takes a
// photo or "I don't have this"; a "can you add more?" question can always be answered in words, so nobody is stuck.
// Amounts and names can be in the question and the answer: never in a recording.

export type PaperQuestionCopy = {
   questionOf: (n: number, total: number) => string;
   answerLabel: string;
   answerHint: string;
   answerHintFile: string;
   answerSend: string;
   addScreenshot: string;
   noScreenshot: string;
   sendFailed: string;
};

const addClass =
   'flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#b9a9f5] px-4 text-[15px] font-bold text-[#6b55f7] dark:border-[#5a4a8a] dark:text-[#b4a6ff]';

export function PaperQuestionBox({
   ask,
   copy,
   place,
   addFiles,
   onAnswer
}: {
   ask: PaperAsk;
   copy: PaperQuestionCopy;
   /** For the photo picker's own tracking: which form this is. */
   place: string;
   /** Where to add more files for a "can you add more?" question, when the form around it has no button for that. */
   addFiles?: { onClick: () => void; label: string };
   /** Saves one answer (words, or a screenshot). False = it did not save, so they can try again. */
   onAnswer: (questionId: string, answer: string | File) => Promise<boolean>;
}) {
   const question = ask.open[0];
   const key = `${ask.doc}:${question?.id}`;
   const [text, setText] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const input = useRef<HTMLInputElement>(null);
   const camera = useRef<HTMLInputElement>(null);
   const picker = usePickerWatch();
   const alive = useRef(true);
   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
      };
   }, []);
   // The next question starts empty.
   useEffect(() => {
      setText('');
      setFailed(false);
   }, [key]);
   if (!question) return null;

   const send = async (answer: string | File) => {
      if (busy || (typeof answer === 'string' && !answer.trim())) return;
      setBusy(true);
      setFailed(false);
      const ok = await onAnswer(question.id, typeof answer === 'string' ? answer.trim() : answer).catch(() => false);
      if (!alive.current) return;
      setBusy(false);
      setFailed(!ok);
   };
   const onFile = (list: FileList | null) => {
      const file = list?.[0];
      picker.setBlocked(false);
      if (file) void send(file);
   };

   return (
      <div
         className="ph-no-capture flex flex-col gap-2 rounded-[14px] bg-[#f3ecff] px-3 py-3 dark:bg-[#221a31]"
         data-clarity-mask="true"
         data-testid="paper-question"
      >
         <p className="text-[13px] font-bold text-[#6b55f7] dark:text-[#b4a6ff]">
            {copy.questionOf(Math.max(1, ask.total - ask.open.length + 1), ask.total)}
         </p>
         {/* Our AI wrote it for this person: never half-translated in place ("send the payslip para sa first half…"). */}
         <p className="break-words text-[16px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]" data-i18n-skip>
            {question.q}
         </p>
         {question.kind === 'photo' ? (
            <>
               <button
                  className="flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#6b55f7] px-4 text-[15px] font-bold text-white disabled:opacity-50"
                  disabled={busy}
                  onClick={() => picker.open(input.current)}
                  type="button"
               >
                  {busy || picker.checking ? (
                     <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={16} />
                  ) : (
                     <Plus aria-hidden="true" size={16} />
                  )}
                  {copy.addScreenshot}
               </button>
               <input
                  accept={PHOTO_ACCEPT}
                  data-testid="paper-question-photo"
                  hidden
                  onChange={(e) => {
                     onFile(e.target.files);
                     e.target.value = '';
                  }}
                  ref={input}
                  type="file"
               />
               <input
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                     onFile(e.target.files);
                     e.target.value = '';
                  }}
                  ref={camera}
                  type="file"
               />
               {picker.blocked ? <PickerHelp onCamera={() => camera.current?.click()} place={place} /> : null}
               <button
                  className="min-h-[40px] self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 disabled:opacity-50 dark:text-[#b9abcc]"
                  disabled={busy}
                  onClick={() => void send(copy.noScreenshot)}
                  type="button"
               >
                  {copy.noScreenshot}
               </button>
            </>
         ) : (
            <>
               {question.kind === 'file' && addFiles ? (
                  <button className={addClass} disabled={busy} onClick={addFiles.onClick} type="button">
                     <Plus aria-hidden="true" size={16} /> {addFiles.label}
                  </button>
               ) : null}
               <textarea
                  aria-label={copy.answerLabel}
                  className="min-h-[64px] w-full resize-none rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 py-2 text-[16px] leading-[21px] text-[#3b2f4a] placeholder:text-[#8a7c9c] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#a99cbb]"
                  data-ph-mask="true"
                  disabled={busy}
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={question.kind === 'file' ? copy.answerHintFile : copy.answerHint}
                  rows={2}
                  value={text}
               />
               <button
                  className="flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#6b55f7] px-4 text-[15px] font-bold text-white disabled:opacity-40 aria-busy:!opacity-100"
                  aria-busy={busy || undefined}
                  disabled={busy || !text.trim()}
                  onClick={() => void send(text)}
                  type="button"
               >
                  {busy ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={16} /> : null}
                  {copy.answerSend}
               </button>
            </>
         )}
         {failed ? (
            <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
               {copy.sendFailed}
            </p>
         ) : null}
      </div>
   );
}

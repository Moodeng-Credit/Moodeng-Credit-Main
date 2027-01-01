import { useRef, useState } from 'react';

import { Check, Plus } from 'lucide-react';

import { dropKept, useKept, useLostFile } from '@/lib/keptField';
import { MAX_BYTES, PHOTO_ACCEPT } from '@/app/documents/incomeDocUpload';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import { type QuickQuestion } from '@/lib/quickQuestions';
import {
   QUICK_TITLE,
   quickOptions,
   WHY_NOW_MORE_LABEL,
   WHY_NOW_NEXT,
   WHY_NOW_NOTE_LABEL,
   WHY_NOW_NOTE_MAX,
   WHY_NOW_OPTIONS,
   WHY_NOW_PHOTO_LABEL,
   WHY_NOW_PHOTO_TOO_BIG,
   WHY_NOW_SUBTITLE,
   WHY_NOW_TITLE,
   type WhyNowAnswer,
   type WhyNowCategory
} from '@/lib/whyNowCopy';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// "Why now?" — one card before the loan terms, for a re-request the server asks about (see
// whyNowCopy.ts). One choice, an optional line and an optional photo (same picker as proof of income),
// one purple Next. The answer is saved with the request once it's created (RequestBoard).
//
// Data first (2026-11-30): when the server names a quick question, the card is two short panels so each
// fits one 320×568 screen: (1) the reason, with the note and photo folded behind one link, then Next;
// (2) the question, where one tap on an answer (or "I'd rather not say") finishes the card. Without a
// question the card is exactly as before.
export default function WhyNowStep({ onNext: sendOn, question = null }: { onNext: (answer: WhyNowAnswer) => void; question?: QuickQuestion | null }) {
   const compact = question !== null;
   const onNext = (answer: WhyNowAnswer) => {
      dropKept('loan:why');
      sendOn(answer);
   };
   const [category, setCategory] = useKept<WhyNowCategory | null>('loan:why', null);
   const [onQuestion, setOnQuestion] = useKept('loan:why-question', false);
   const [showMore, setShowMore] = useKept('loan:why-more', false);
   const [note, setNote] = useKept('loan:why-note', '');
   const [photo, setPhoto] = useState<File | null>(null);
   const lostPhoto = useLostFile('loan:why-photo', photo !== null).lost;
   const photoRef = useRef<HTMLInputElement>(null);
   const cameraRef = useRef<HTMLInputElement>(null);
   const picker = usePickerWatch();
   const [tooBig, setTooBig] = useState(false);
   const pick = (file: File | null | undefined) => {
      const big = Boolean(file && file.size > MAX_BYTES);
      setTooBig(big);
      setPhoto(file && !big ? file : null);
   };
   const tooBigNote = lostPhoto && !photo ? (
      <p className="text-[14px] font-semibold text-[#8a5a00] dark:text-[#f5c542]" role="status">
         The page was loaded again. Pick your photo again.
      </p>
   ) : tooBig ? (
      <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#ff8a7a]" role="alert">
         {WHY_NOW_PHOTO_TOO_BIG}
      </p>
   ) : null;
   // The photo picker's two hidden inputs (gallery, camera): the same in both layouts.
   const fileInputs = (
      <>
         <input
            accept={PHOTO_ACCEPT}
            className="hidden"
            onChange={(e) => {
               pick(e.target.files?.[0]);
               e.target.value = '';
            }}
            ref={photoRef}
            type="file"
         />
         <input
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
               picker.setBlocked(false);
               pick(e.target.files?.[0]);
               e.target.value = '';
            }}
            ref={cameraRef}
            type="file"
         />
      </>
   );

   if (compact && onQuestion && category) {
      return (
         <div
            className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-4 text-md-b2 text-md-heading"
            data-step="why-now-quick"
         >
            <div>
               <h3 className="text-[20px] font-[590] leading-[24px] tracking-[-0.4px] text-md-heading">{QUICK_TITLE[question]}</h3>
               <p className="mt-1 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{WHY_NOW_SUBTITLE}</p>
            </div>
            <div className="flex flex-col gap-2" role="radiogroup" aria-label={QUICK_TITLE[question]}>
               {quickOptions(question).map((o) => (
                  <button
                     aria-checked={false}
                     className="flex min-h-[46px] items-center rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 text-left text-[16px] font-semibold text-[#3b2f4a] transition duration-100 active:border-[#6b55f7] active:bg-[#f3efff] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                     key={o.value}
                     onClick={() => onNext({ category, note, photo, quick: { question, answer: o.value } })}
                     role="radio"
                     type="button"
                  >
                     {o.label}
                  </button>
               ))}
            </div>
         </div>
      );
   }

   if (compact) {
      return (
         <div
            className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-3 text-md-b2 text-md-heading"
            data-step="why-now"
         >
            <div>
               <h3 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">{WHY_NOW_TITLE}</h3>
               <p className="mt-1 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{WHY_NOW_SUBTITLE}</p>
            </div>
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={WHY_NOW_TITLE}>
               {WHY_NOW_OPTIONS.map((o) => {
                  const on = category === o.value;
                  return (
                     <button
                        aria-checked={on}
                        className={`flex min-h-[44px] items-center justify-between rounded-[14px] border-2 px-4 text-left text-[16px] font-semibold transition duration-100 ${
                           on
                              ? 'border-[#6b55f7] bg-[#f3efff] text-[#3b2f4a] dark:bg-[#2a2142] dark:text-[#f5f0ff]'
                              : 'border-[#e2dcee] bg-white text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]'
                        }`}
                        key={o.value}
                        onClick={() => setCategory(o.value)}
                        role="radio"
                        type="button"
                     >
                        <span>{o.label}</span>
                        {on ? <Check aria-hidden="true" className="h-5 w-5 text-[#6b55f7]" /> : null}
                     </button>
                  );
               })}
            </div>
            {showMore ? (
               <>
                  <input
                     aria-label={WHY_NOW_NOTE_LABEL}
                     className="min-h-[44px] rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 text-[16px] font-normal text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                     maxLength={WHY_NOW_NOTE_MAX}
                     onChange={(e) => setNote(e.target.value)}
                     placeholder={WHY_NOW_NOTE_LABEL}
                     type="text"
                     value={note}
                  />
                  {fileInputs}
                  <button
                     className="flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#c9bce0] bg-white px-3 text-[15px] font-bold text-[#6b55f7] dark:border-[#4a3a63] dark:bg-[#1b1526] dark:text-[#b4a6ff]"
                     onClick={() => picker.open(photoRef.current)}
                     type="button"
                  >
                     {photo ? <Check aria-hidden="true" className="h-5 w-5" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
                     <span className="truncate">{photo ? photo.name : WHY_NOW_PHOTO_LABEL}</span>
                  </button>
                  {tooBigNote}
                  {picker.blocked && !photo ? <PickerHelp onCamera={() => cameraRef.current?.click()} /> : null}
               </>
            ) : (
               <button
                  className="w-fit text-[14px] font-semibold text-[#6b55f7] underline-offset-2 hover:underline dark:text-[#b4a6ff]"
                  onClick={() => setShowMore(true)}
                  type="button"
               >
                  + {WHY_NOW_MORE_LABEL}
               </button>
            )}
            <PrimaryButton disabled={!category} onClick={() => category && setOnQuestion(true)}>
               {WHY_NOW_NEXT}
            </PrimaryButton>
         </div>
      );
   }

   return (
      <div
         className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading"
         data-step="why-now"
      >
         <div>
            <h3 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">{WHY_NOW_TITLE}</h3>
            <p className="mt-1 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{WHY_NOW_SUBTITLE}</p>
         </div>
         <div className="flex flex-col gap-2" role="radiogroup" aria-label={WHY_NOW_TITLE}>
            {WHY_NOW_OPTIONS.map((o) => {
               const on = category === o.value;
               return (
                  <button
                     aria-checked={on}
                     className={`flex min-h-[52px] items-center justify-between rounded-[14px] border-2 px-4 text-left text-[16px] font-semibold transition duration-100 ${
                        on
                           ? 'border-[#6b55f7] bg-[#f3efff] text-[#3b2f4a] dark:bg-[#2a2142] dark:text-[#f5f0ff]'
                           : 'border-[#e2dcee] bg-white text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]'
                     }`}
                     key={o.value}
                     onClick={() => setCategory(o.value)}
                     role="radio"
                     type="button"
                  >
                     <span>{o.label}</span>
                     {on ? <Check aria-hidden="true" className="h-5 w-5 text-[#6b55f7]" /> : null}
                  </button>
               );
            })}
         </div>
         <label className="flex flex-col gap-1 text-[14px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">
            <span>{WHY_NOW_NOTE_LABEL}</span>
            <input
               className="min-h-[48px] rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 text-[16px] font-normal text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
               maxLength={WHY_NOW_NOTE_MAX}
               onChange={(e) => setNote(e.target.value)}
               type="text"
               value={note}
            />
         </label>
         {fileInputs}
         <button
            className="flex min-h-[52px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#c9bce0] bg-white px-3 text-[16px] font-bold text-[#6b55f7] dark:border-[#4a3a63] dark:bg-[#1b1526] dark:text-[#b4a6ff]"
            onClick={() => picker.open(photoRef.current)}
            type="button"
         >
            {photo ? <Check aria-hidden="true" className="h-5 w-5" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
            <span className="truncate">{photo ? photo.name : WHY_NOW_PHOTO_LABEL}</span>
         </button>
         {tooBigNote}
         {picker.blocked && !photo ? <PickerHelp onCamera={() => cameraRef.current?.click()} /> : null}
         <PrimaryButton disabled={!category} onClick={() => category && onNext({ category, note, photo })}>
            {WHY_NOW_NEXT}
         </PrimaryButton>
      </div>
   );
}

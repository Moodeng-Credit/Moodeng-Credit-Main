import { useRef, useState } from 'react';

import { Check, Plus } from 'lucide-react';

import { MAX_BYTES, PHOTO_ACCEPT } from '@/app/documents/incomeDocUpload';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import {
   WHY_NOW_NEXT,
   WHY_NOW_NOTE_LABEL,
   WHY_NOW_NOTE_MAX,
   WHY_NOW_OPTIONS,
   WHY_NOW_PHOTO_LABEL,
   WHY_NOW_SUBTITLE,
   WHY_NOW_TITLE,
   type WhyNowAnswer,
   type WhyNowCategory
} from '@/lib/whyNowCopy';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// "Why now?" — one card before the loan terms, only for a re-request within 48h of repaying (see
// whyNowCopy.ts). One choice, an optional line and an optional photo (same picker as proof of income),
// one purple Next. The answer is saved with the request once it's created (RequestBoard).
export default function WhyNowStep({ onNext }: { onNext: (answer: WhyNowAnswer) => void }) {
   const [category, setCategory] = useState<WhyNowCategory | null>(null);
   const [note, setNote] = useState('');
   const [photo, setPhoto] = useState<File | null>(null);
   const photoRef = useRef<HTMLInputElement>(null);
   const cameraRef = useRef<HTMLInputElement>(null);
   const picker = usePickerWatch();
   const pick = (file: File | null | undefined) => setPhoto(file && file.size <= MAX_BYTES ? file : null);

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
         <button
            className="flex min-h-[52px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#c9bce0] bg-white px-3 text-[16px] font-bold text-[#6b55f7] dark:border-[#4a3a63] dark:bg-[#1b1526] dark:text-[#b4a6ff]"
            onClick={() => picker.open(photoRef.current)}
            type="button"
         >
            {photo ? <Check aria-hidden="true" className="h-5 w-5" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
            <span className="truncate">{photo ? photo.name : WHY_NOW_PHOTO_LABEL}</span>
         </button>
         {picker.blocked && !photo ? <PickerHelp onCamera={() => cameraRef.current?.click()} /> : null}
         <PrimaryButton disabled={!category} onClick={() => category && onNext({ category, note, photo })}>
            {WHY_NOW_NEXT}
         </PrimaryButton>
      </div>
   );
}

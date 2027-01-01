// EVIDENCE business branch (switch evidence_business): the photo card and the question card, in the income questions'
// own styling. The words come from the one table (src/lib/intake/business.ts). Pure props: no Supabase, no switch
// reads, so they can be shown alone. The card's title (the table's words) is drawn by IntakeFlow as for every card.
import { type ComponentType, useRef, useState } from 'react';

import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait, { type WaitInfo } from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import BizExample from '@/app/screen/intake/BizExample';
import { BIZ, EVIDENCE, PARTS } from '@/app/screen/intake/copy';
import type { UploadState } from '@/app/screen/intake/IntakeCard';
import { NextButton, OptionList, PesoBox, ShortText } from '@/app/screen/intake/IntakeInputs';
import type { RecorderProps } from '@/app/screen/intake/InterviewFlow';
import type { LocaleCode } from '@/i18n';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { BIZ_OTHER, BIZ_TEXT_MAX, bizAnswerOk, type BizAsk, type BizPhoto } from '@/lib/intake/business';
import type { Lang } from '@/lib/intake/cards';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

/** The "Something else" video: 20 seconds, as the hint says. */
const BIZ_VIDEO_SECONDS = 20;
const linkClass = 'text-center text-[14px] font-semibold text-[#7661f9] underline';
const lineClass = 'rounded-[16px] bg-[#f4f1fb] px-4 py-3 text-[15px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]';

const ACCEPT: Record<BizPhoto['how'], string> = {
   photo: 'image/jpeg,image/png,image/webp',
   screenshot: 'image/jpeg,image/png,image/webp',
   video: 'video/mp4,video/webm,video/quicktime'
};

// "When is your next harvest or sale?" → "Later" = further away than next month. The page translation's "Later" is the
// button that means "not now", so the languages it words get their own here (Filipino has its own in the table).
const LATER_SALE: Partial<Record<LocaleCode, string>> = { id: 'Setelah itu', th: 'หลังจากนั้น', vi: 'Muộn hơn nữa' };

/**
 * One business photo: a drawn example of a good one with one tip (BizExample; the video: its hint line), one button
 * that repeats the action (Take photo / Send screenshot / Record), and one small link ("I don't keep one" from the
 * table, else "I can't"). Never stuck: the flow moves on by itself after 3 reads that fail (IntakeFlow), and the link
 * always moves on (a person asks in the call).
 */
export function BizPhotoCard({
   photo,
   lang,
   uploadState,
   uploadError,
   uploadWait,
   onFiles,
   onSkip,
   Recorder,
   number
}: {
   photo: BizPhoto;
   /** EVIDENCE variety: "Photo 2 of 4" (src/lib/intake/variety.ts photoNumberOf); none for a video, permit or notebook. */
   number?: { i: number; n: number } | null;
   lang: Lang;
   uploadState: UploadState;
   uploadError: string | null;
   uploadWait?: WaitInfo;
   onFiles: (files: File[]) => void;
   /** skip = the table's own link ("I don't keep one"); cant = "I can't". */
   onSkip: (why: 'skip' | 'cant') => void;
   /**
    * The page's own low-bitrate recorder (AnswerRecorder). For the video card it records in the page, so a 20-second
    * clip stays small; without it (the preview harness, tests) the camera file input is used.
    */
   Recorder?: ComponentType<RecorderProps>;
}) {
   const fileRef = useRef<HTMLInputElement>(null);
   const busy = uploadState === 'uploading' || uploadState === 'checking';
   usePreloadFilms(READING_FILMS, !busy);
   return (
      <div className="flex flex-col gap-4" data-testid={`business-photo-${photo.id}`}>
         <input
            accept={ACCEPT[photo.how]}
            // A photo or a video opens the camera; a screenshot opens the gallery.
            {...(photo.how === 'screenshot' ? {} : { capture: 'environment' as const })}
            className="hidden"
            onChange={(e) => {
               const files = e.target.files ? Array.from(e.target.files).slice(0, 1) : [];
               if (fileRef.current) fileRef.current.value = '';
               if (files.length) onFiles(files);
            }}
            ref={fileRef}
            type="file"
         />
         {number ? (
            <p
               className="-mb-2 text-[13px] font-bold uppercase tracking-[0.04em] text-[#7661f9] dark:text-[#b9a8ff]"
               data-testid="business-photo-number"
            >
               {PARTS.photoOf(number.i, number.n)[lang]}
            </p>
         ) : null}
         {/* What a good one looks like: a small drawn example (never a real photo) and one tip; the video keeps its line. */}
         {photo.how === 'video' ? <p className={lineClass}>{photo.hint[lang]}</p> : <BizExample lang={lang} photo={photo} />}
         {uploadError ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{uploadError}</p> : null}
         {busy ? (
            <ReadingWait
               lang={lang}
               since={uploadWait?.since}
               stage={uploadState === 'uploading' ? 'sending' : 'reading'}
               video={photo.how === 'video'}
            />
         ) : photo.how === 'video' && Recorder ? (
            <>
               <Recorder
                  busy={busy}
                  maxSeconds={BIZ_VIDEO_SECONDS}
                  onUse={(clip) => {
                     if (!clip.video) return;
                     // MediaRecorder types carry codecs ("video/webm;codecs=vp8,opus"): keep the plain type.
                     const type = clip.video.type.split(';')[0] || 'video/webm';
                     onFiles([new File([clip.video], type === 'video/mp4' ? 'clip.mp4' : 'clip.webm', { type })]);
                  }}
               />
               <button className={linkClass} onClick={() => onSkip(photo.skip ? 'skip' : 'cant')} type="button">
                  {(photo.skip ?? EVIDENCE.cant)[lang]}
               </button>
            </>
         ) : (
            <>
               <PrimaryButton onClick={() => fileRef.current?.click()}>
                  {photo.how === 'screenshot'
                     ? EVIDENCE.sendScreenshot[lang]
                     : photo.how === 'video'
                       ? BIZ.record[lang]
                       : BIZ.takePhoto[lang]}
               </PrimaryButton>
               <button className={linkClass} onClick={() => onSkip(photo.skip ? 'skip' : 'cant')} type="button">
                  {(photo.skip ?? EVIDENCE.cant)[lang]}
               </button>
            </>
         )}
      </div>
   );
}

export type BizAskValue = { v?: string; n?: number; text?: string };

/**
 * One of the table's questions after the photos: one tap (and a small "Something else" link where the table has one),
 * or one number / peso box and Next.
 */
export function BizAskCard({
   ask,
   lang,
   value,
   onAnswer,
   startOther = false
}: {
   ask: BizAsk;
   lang: Lang;
   value: BizAskValue | null | undefined;
   onAnswer: (v: BizAskValue, auto: boolean) => void;
   /** For the preview harness only. */
   startOther?: boolean;
}) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const laterSale = ask.id === 'harvest' ? LATER_SALE[locale] : undefined;
   const [picked, setPicked] = useState<string | null>(value?.v ?? null);
   const [other, setOther] = useState(startOther || value?.v === BIZ_OTHER.id);
   const [text, setText] = useState(value?.text ?? '');
   const [n, setN] = useState<number | null>(typeof value?.n === 'number' ? value.n : null);
   const sent = useRef(false);
   const send = (v: BizAskValue, auto: boolean) => {
      if (sent.current) return;
      sent.current = true;
      onAnswer(v, auto);
   };
   if (ask.kind !== 'tap') {
      const whole = n == null ? null : Math.round(n);
      return (
         <div className="flex flex-col gap-4" data-testid={`business-ask-${ask.id}`}>
            <PesoBox
               autoFocus
               id={`business-ask-${ask.id}`}
               label={ask.kind === 'peso' ? BIZ.inPesos : BIZ.howMany}
               lang={lang}
               onChange={setN}
               prefix={ask.kind === 'peso'}
               value={n}
            />
            <NextButton
               lang={lang}
               missing={ask.kind === 'peso' ? BIZ.inPesos : BIZ.howMany}
               ok={whole != null && bizAnswerOk(ask, { n: whole })}
               onClick={() => whole != null && send({ n: whole }, false)}
            />
         </div>
      );
   }
   if (other)
      return (
         <div className="flex flex-col gap-4" data-testid={`business-ask-${ask.id}-other`}>
            <ShortText
               id={`business-ask-${ask.id}-other`}
               label={BIZ.otherWhat}
               lang={lang}
               max={BIZ_TEXT_MAX}
               onChange={setText}
               value={text}
            />
            <NextButton
               lang={lang}
               missing={BIZ.otherWhat}
               ok={bizAnswerOk(ask, { v: BIZ_OTHER.id, text })}
               onClick={() => send({ v: BIZ_OTHER.id, text: text.trim() }, false)}
            />
         </div>
      );
   return (
      <div className="flex flex-col gap-4" data-testid={`business-ask-${ask.id}`}>
         <OptionList
            lang={lang}
            onPick={(id) => {
               if (sent.current) return;
               setPicked(id);
               // A one-tap answer: the flow keeps the highlight a moment, then goes on.
               send({ v: id }, true);
            }}
            options={(ask.options ?? []).map((o) => (laterSale && o.id === 'later' ? { ...o, label: { ...o.label, en: laterSale } } : o))}
            value={picked}
         />
         {ask.other ? (
            <button className={linkClass} onClick={() => setOther(true)} type="button">
               {BIZ_OTHER.label[lang]}
            </button>
         ) : null}
      </div>
   );
}

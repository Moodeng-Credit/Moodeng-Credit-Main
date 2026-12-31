import { FileText, ImagePlus, Loader2 } from 'lucide-react';

import { HistoryCalendar } from '@/components/papersGuide/HistoryCalendar';
import { daysInHand, stillMissing } from '@/lib/historyDays';
import type { PapersLanguage } from '@/lib/papersStep';
import { type DayRange, rangeWords } from '@/lib/twoMonths';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

type Words = {
   looking: (done: number, all: number) => string;
   lookingLine: string;
   missing: (days: number) => string;
   isIn: (n: number) => string;
   full: string;
   fullLine: string;
   add: (what: string) => string;
   more: string;
   send: (n: number) => string;
   sendNow: string;
   pdf: (app: string) => string;
   and: string;
};
export const HISTORY_TRAY_COPY: Record<PapersLanguage, Words> = {
   en: {
      looking: (done, all) => `Looking at ${done} of ${all}`,
      lookingLine: 'You can add more while we look.',
      missing: (days) => (days === 1 ? '1 day is missing' : `${days} days are missing`),
      isIn: (n) => `${n} pictures are in. Don’t add them again.`,
      full: 'Every day is here',
      fullLine: 'You don’t need more pictures.',
      add: (what) => `Add ${what}`,
      more: 'Add more pictures',
      send: (n) => `Send all ${n} pictures`,
      sendNow: 'Send what I have',
      pdf: (app) => `Easier: one PDF from ${app}`,
      and: ' and '
   },
   // FIL: native check (all of it)
   fil: {
      looking: (done, all) => `Tinitingnan: ${done} sa ${all}`,
      lookingLine: 'Pwede ka pang mag-add habang tinitingnan namin.',
      missing: (days) => `${days} araw pa ang kulang`,
      isIn: (n) => `${n} picture na ang nandito. Huwag nang i-add ulit.`,
      full: 'Kumpleto na ang mga araw',
      fullLine: 'Hindi na kailangan ng dagdag na picture.',
      add: (what) => `I-add ang ${what}`,
      more: 'Mag-add pa ng picture',
      send: (n) => `I-send lahat ng ${n} picture`,
      sendNow: 'I-send na ang meron ako',
      pdf: (app) => `Mas madali: isang PDF mula sa ${app}`,
      and: ' at '
   }
};

const SECOND = 'flex min-h-[44px] w-full items-center justify-center gap-2 text-[15px] font-bold text-[#5a45e0] dark:text-[#b4a6ff]';
const days = (r: DayRange) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;

/** A long history made of screenshots: the calendar fills as they come in, and the button asks for the open days. */
export function HistoryTray({
   window: w,
   seen,
   photos,
   total,
   language,
   pdfFrom,
   opening = false,
   onAdd,
   onSend,
   onPdf
}: {
   window: DayRange;
   /** Days the server has from sends before. */
   seen: DayRange[];
   /** The dates on the new pictures looked at so far. */
   photos: DayRange[];
   /** All pictures added, looked at or not. */
   total: number;
   language: PapersLanguage;
   /** Their app hands out one PDF for the whole time. */
   pdfFrom?: string | null;
   opening?: boolean;
   onAdd: () => void;
   onSend: () => void;
   onPdf?: () => void;
}) {
   const words = HISTORY_TRAY_COPY[language];
   const inHand = daysInHand(seen, photos);
   const missing = stillMissing(w, seen, photos);
   const looking = photos.length < total;
   const full = !looking && !missing.length;
   const what = missing.map((r) => rangeWords(r, w.to, language));
   const icon = opening ? (
      <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={18} />
   ) : (
      <ImagePlus aria-hidden="true" size={18} strokeWidth={2.5} />
   );
   return (
      <div className="flex flex-col gap-3" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="history-tray">
         <div className="flex items-center gap-3">
            <div aria-live="polite" className="min-w-0 flex-1">
               <p className="text-[20px] font-bold leading-[25px] tracking-[-0.02em] text-[#040033] dark:text-[#f5f0ff]">
                  {looking ? words.looking(photos.length, total) : full ? words.full : words.missing(missing.reduce((n, r) => n + days(r), 0))}
               </p>
               <p className="mt-0.5 text-[15px] leading-[20px] text-[#594d65] dark:text-[#cdbfe0]">
                  {looking ? words.lookingLine : full ? words.fullLine : words.isIn(total)}
               </p>
            </div>
            <img alt="" className="size-[84px] shrink-0 object-contain" src={`/papers-faults/${full ? 'payslips_before-have_one' : looking ? 'short_history-one_go' : 'short_history-gap'}.webp`} />
         </div>
         <HistoryCalendar inHand={inHand} language={language} missing={looking ? [] : missing} window={w} />
         {full ? (
            <PrimaryButton className="mb-1" onClick={onSend}>
               {words.send(total)}
            </PrimaryButton>
         ) : (
            <PrimaryButton className="mb-1 flex items-center justify-center gap-2" onClick={onAdd}>
               {icon}
               {looking || what.length > 2 ? words.more : words.add(what.join(words.and))}
            </PrimaryButton>
         )}
         {!full && !looking ? (
            <button className={SECOND} onClick={onSend} type="button">
               {words.sendNow}
            </button>
         ) : null}
         {looking && pdfFrom ? (
            <button className={SECOND} onClick={onPdf} type="button">
               <FileText aria-hidden="true" size={18} />
               {words.pdf(pdfFrom)}
            </button>
         ) : null}
      </div>
   );
}

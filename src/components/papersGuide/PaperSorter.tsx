import { type ChangeEvent, Fragment, type ReactNode, useEffect, useRef, useState } from 'react';

import { Check, FileText, ImagePlus, Loader2 } from 'lucide-react';

import { HistoryCalendar } from '@/components/papersGuide/HistoryCalendar';
import { SendInBrowser } from '@/components/SendInBrowser';

import type { PictureSorter } from '@/hooks/usePictureSorter';

import { ACCEPT } from '@/app/documents/incomeDocUpload';
import { usePickerWatch } from '@/app/screen/PickerHelp';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { otherLanguage } from '@/lib/otherLanguages';
import { HISTORY_MAX_FILES } from '@/lib/paperBatches';
import { SORTER_COPY } from '@/lib/paperSorterCopy';
import { keepDates, type Paper, type PapersLanguage, paperText } from '@/lib/papersStep';
import { appName, historyNow, type Picture } from '@/lib/pictureSort';
import { type DayRange, isTwoMonths, rangeWords } from '@/lib/twoMonths';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

/** One picture, small; its memory is given back when it leaves the screen. A PDF, or one from before a reload, is a sheet. */
function Thumb({ picture, className }: { picture: Picture; className: string }) {
   const { file } = picture;
   const [src, setSrc] = useState<string | null>(null);
   useEffect(() => {
      if (!file?.type.startsWith('image/')) return undefined;
      const url = URL.createObjectURL(file);
      setSrc(url);
      return () => URL.revokeObjectURL(url);
   }, [file]);
   return src ? (
      <img alt="" className={`object-cover object-top ${className}`} decoding="async" loading="lazy" src={src} />
   ) : (
      <span className={`grid place-items-center text-[#7b6b8c] dark:text-[#b9abcc] ${className}`}>
         <FileText aria-hidden="true" size={16} />
      </span>
   );
}

const length = (r: DayRange) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
const LINK = 'min-h-[44px] shrink-0 text-[15px] font-bold text-[#5a45e0] dark:text-[#b4a6ff]';

/** One drop for all papers: any number of pictures in any order, sorted onto the papers we asked for. */
export function PaperSorter({
   papers,
   sorter,
   language,
   sending,
   error,
   quiet = false,
   onAdd,
   onSend,
   onAway
}: {
   papers: readonly Paper[];
   sorter: PictureSorter;
   language: PapersLanguage;
   sending: boolean;
   /** Another card on the page says what to do first: no picture here, and no second full button. */
   quiet?: boolean;
   /** The send stopped: said here, what is left stays. */
   error: string | null;
   onAdd: (files: File[]) => void;
   onSend: () => void;
   /** They went to Chrome / Safari to add the pictures there. */
   onAway: () => void;
}) {
   const words = SORTER_COPY[language];
   // Indonesian, Thai, Vietnamese: the page translates whole phrases, and a date in the button is not one. The calendar shows the days.
   const locale = useOptionalLocalization()?.locale;
   const other = language === 'fil' ? null : otherLanguage(locale);
   const picker = usePickerWatch();
   const input = useRef<HTMLInputElement>(null);
   const camera = useRef<HTMLInputElement>(null);
   const [see, setSee] = useState(false);
   const { pictures, sorted, looked, failed, busy } = sorter;
   const start = !pictures.length;
   const left = [...sorted.doubles, ...sorted.other];

   const rows = papers.map((paper) => {
      const pile = sorted.piles[paper.id] ?? [];
      const history = paper.id === 'papers_history' && pile.length ? historyNow(paper, pile) : null;
      // No date on any of them (a locked PDF, or the look gave no answer): no calendar, and nothing said about missing days.
      return { paper, pile, history: history?.inHand.length ? history : null };
   });
   const history = rows.find((r) => r.history)?.history ?? null;
   const missing = history?.missing ?? [];
   const toDo = rows.filter(({ paper, pile }) => !pile.length && (paper.state === 'missing' || paper.state === 'not_enough'));
   const full = !busy && !missing.length && !toDo.length;
   const what = missing.map((r) => rangeWords(r, history?.window.to ?? '', language));
   const inNow = looked - left.length;
   const [title, line] = start
      ? [words.start, words.startLine]
      : busy
        ? [words.sorting(looked, pictures.length), words.sortingLine]
        : missing.length
          ? [words.missing(missing.reduce((n, r) => n + length(r), 0)), words.sorted(inNow)]
          : full
            ? [words.full, words.fullLine]
            : [
                 // In pieces: the page translates each one by itself.
                 <Fragment key="still">
                    <span>{words.still}</span>{' '}
                    {toDo.map(({ paper }, i) => (
                       <span key={paper.id}>
                          {i ? ', ' : ''}
                          <span>{paperText(paper.label, language)}</span>
                       </span>
                    ))}
                 </Fragment>,
                 words.sorted(inNow)
              ];
   const picture = start || busy ? 'payslips_before-have_one' : full ? 'short_history-one_go' : 'short_history-gap';

   const pick = (event: ChangeEvent<HTMLInputElement>) => {
      picker.setBlocked(false);
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (files.length) onAdd(files);
   };
   const icon = picker.checking ? (
      <Loader2 aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none" size={18} />
   ) : (
      <ImagePlus aria-hidden="true" className="shrink-0" size={18} strokeWidth={2.5} />
   );
   const say = (text: ReactNode, button?: ReactNode) => (
      <div className="flex min-h-[48px] items-center justify-between gap-3 text-[14px] leading-[19px] text-[#594d65] dark:text-[#cdbfe0]">
         <p>{text}</p>
         {button}
      </div>
   );

   return (
      <section className="flex flex-col" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="paper-sorter">
         <div className="flex items-center gap-3">
            <div aria-live="polite" className="min-w-0 flex-1">
               <h2 className="text-balance text-[22px] font-bold leading-[27px] tracking-[-0.02em] text-[#040033] dark:text-[#f5f0ff]">
                  {title}
               </h2>
               <p className="mt-1 text-[15px] leading-[20px] text-[#594d65] dark:text-[#cdbfe0]">{line}</p>
            </div>
            {start && quiet ? null : <img alt="" className="size-[96px] shrink-0 object-contain" src={`/papers-faults/${picture}.webp`} />}
         </div>

         {start ? null : (
            <ul className="mt-3 divide-y divide-[#ebe4f5] border-y border-[#ebe4f5] dark:divide-[#33284a] dark:border-[#33284a]">
               {rows.map(({ paper, pile, history: h }) => {
                  const held = paper.state === 'done' || paper.state === 'waiting_team';
                  const reading = paper.state === 'reading' || paper.checking === true;
                  const done = held || (pile.length > 0 && !(paper.id === 'papers_history' && (busy || h?.missing.length)));
                  const app = h ? appName(h.app) : null;
                  return (
                     <li className="py-3" data-pile={paper.id} data-pictures={pile.length} key={paper.id}>
                        <div className="flex items-center gap-3">
                           <span
                              className={`grid size-6 shrink-0 place-items-center rounded-full transition-colors duration-300 ease-out motion-reduce:transition-none ${
                                 done ? 'bg-[#2f8a4a] text-white' : 'border-2 border-[#b9aef9] dark:border-[#7a68c9]'
                              }`}
                           >
                              {done ? <Check aria-hidden="true" size={15} strokeWidth={3} /> : null}
                           </span>
                           <div className="min-w-0 flex-1">
                              <p className="text-[16px] font-semibold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                                 {paperText(paper.label, language)}
                              </p>
                              <p className="text-[14px] leading-[19px] text-[#594d65] dark:text-[#cdbfe0]">
                                 {pile.length ? (
                                    <>
                                       {app ? `${app}, ` : null}
                                       <span>{words.pictures(pile.length)}</span>
                                    </>
                                 ) : reading ? (
                                    words.reading
                                 ) : held ? (
                                    words.have
                                 ) : (
                                    words.need
                                 )}
                              </p>
                           </div>
                           {pile.length ? (
                              <span aria-hidden="true" className="ph-no-capture flex shrink-0" data-clarity-mask="true">
                                 {pile.slice(0, 3).map((p, i) => (
                                    <Thumb
                                       className={`h-[42px] w-[31px] rounded-[6px] border-2 border-white bg-[#f6f5f9] shadow-[0_1px_3px_rgba(44,19,82,0.22)] dark:border-[#171024] dark:bg-[#1b1526] ${i ? '-ml-4' : ''}`}
                                       key={p.id}
                                       picture={p}
                                    />
                                 ))}
                              </span>
                           ) : null}
                        </div>
                        {h && !(full && !busy) ? (
                           <div className="mt-2">
                              <HistoryCalendar
                                 inHand={h.inHand}
                                 language={other ?? language}
                                 missing={busy ? [] : h.missing}
                                 window={h.window}
                              />
                           </div>
                        ) : null}
                     </li>
                  );
               })}
            </ul>
         )}

         {left.length && !busy ? (
            <>
               {say(
                  <>
                     {sorted.doubles.length && sorted.other.length ? (
                        <>
                           <span className="font-semibold">{words.leftOut(left.length)}</span>{' '}
                        </>
                     ) : null}
                     {sorted.doubles.length ? <span>{words.twice(sorted.doubles.length)}</span> : null}
                     {sorted.doubles.length && sorted.other.length ? ', ' : null}
                     {sorted.other.length ? <span>{words.noNeed(sorted.other.length)}</span> : null}
                  </>,
                  <button aria-expanded={see} className={LINK} onClick={() => setSee((v) => !v)} type="button">
                     {see ? words.hide : words.see}
                  </button>
               )}
               {see ? (
                  <div className="mb-2 flex flex-col gap-1">
                     <ul className="ph-no-capture grid grid-cols-5 gap-2" data-clarity-mask="true" data-testid="sorter-left-out">
                        {left.map((p) => (
                           <li key={p.id}>
                              <Thumb
                                 className="aspect-[3/4] w-full rounded-[8px] border border-[#e2dcee] bg-[#f6f5f9] dark:border-[#3a2d4f] dark:bg-[#1b1526]"
                                 picture={p}
                              />
                           </li>
                        ))}
                     </ul>
                     {sorted.other.length ? (
                        <button
                           className={`self-start ${LINK}`}
                           onClick={() => sorter.keepOther(sorted.other.map((p) => p.id))}
                           type="button"
                        >
                           {words.useThem}
                        </button>
                     ) : null}
                  </div>
               ) : null}
            </>
         ) : null}
         {failed && !busy
            ? say(
                 <span className="font-semibold text-[#b4540a] dark:text-[#ffb067]">{words.failed(failed)}</span>,
                 <button className={LINK} onClick={sorter.again} type="button">
                    {words.again}
                 </button>
              )
            : null}
         {sorter.refused || error ? (
            <p className="py-2 text-[14px] font-semibold leading-[19px] text-[#b4540a] dark:text-[#ffb067]" role="alert">
               {error ?? (sorter.refused === 'full' ? words.refused.full(HISTORY_MAX_FILES) : words.refused.big)}
            </p>
         ) : null}

         {picker.blocked ? (
            <div className="mt-3">
               <SendInBrowser
                  onCamera={() => camera.current?.click()}
                  onOpened={onAway}
                  paper={papers.some((p) => p.id === 'papers_history') ? 'papers_history' : null}
                  place="loan_papers"
                  twoMonths={papers.some(isTwoMonths)}
                  waiting
               />
            </div>
         ) : null}

         {/* Always in view under a long calendar. */}
         <div className={start ? 'flex flex-col' : 'sticky -bottom-4 z-[2] flex flex-col bg-[#fdfcfd] pb-2'}>
            {sending ? (
               <PrimaryButton busy className="mb-1 mt-3">
                  {words.sending}
               </PrimaryButton>
            ) : full && !start ? (
               <PrimaryButton className="mb-1 mt-3" data-testid="sorter-send" disabled={!inNow} onClick={onSend}>
                  {words.send}
               </PrimaryButton>
            ) : start && quiet ? (
               <button
                  className="mt-3 flex min-h-[50px] items-center justify-center gap-2 rounded-[16px] border-2 border-[#6b55f7] px-3 text-[16px] font-bold text-[#5a45e0] transition active:scale-[0.98] dark:border-[#8d7cff] dark:text-[#b4a6ff]"
                  data-testid="sorter-add"
                  onClick={() => picker.open(input.current)}
                  type="button"
               >
                  {icon}
                  {words.choose}
               </button>
            ) : (
               <PrimaryButton
                  className="mb-1 mt-3 flex items-center justify-center gap-2"
                  data-testid="sorter-add"
                  onClick={() => picker.open(input.current)}
               >
                  {icon}
                  {start
                     ? words.choose
                     : busy || other || !what.length || what.length > 2
                       ? words.more
                       : keepDates(words.add(what.join(words.and)))}
               </PrimaryButton>
            )}
         </div>
         {!start && !busy && !sending ? (
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-6">
               {!full && inNow > 0 ? (
                  <button className={LINK} data-testid="sorter-send-now" onClick={onSend} type="button">
                     {words.sendNow}
                  </button>
               ) : full ? (
                  <button className={LINK} onClick={() => picker.open(input.current)} type="button">
                     {words.more}
                  </button>
               ) : null}
               <button
                  className="min-h-[44px] text-[15px] font-semibold text-[#70617f] dark:text-[#b9abcc]"
                  data-testid="sorter-start-over"
                  onClick={() => sorter.drop('all')}
                  type="button"
               >
                  {words.startOver}
               </button>
            </div>
         ) : null}
         <input accept={ACCEPT} data-testid="sorter-input" hidden multiple onChange={pick} ref={input} type="file" />
         <input accept="image/*" capture="environment" hidden onChange={pick} ref={camera} type="file" />
      </section>
   );
}

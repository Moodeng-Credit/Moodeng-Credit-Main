import { Check, ImagePlus, Loader2 } from 'lucide-react';

import { HistoryCalendar } from '@/components/papersGuide/HistoryCalendar';
import { daysInHand, stillMissing } from '@/lib/historyDays';
import { SORTER_COPY } from '@/lib/paperSorterCopy';
import type { PapersLanguage } from '@/lib/papersStep';
import { type DayRange, rangeWords } from '@/lib/twoMonths';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

/** One paper we need, and the pictures that were sorted onto it. */
export type Pile = {
   id: string;
   label: string;
   count: number;
   /** The account a history is from. */
   app?: string | null;
   /** Two of its pictures, for the eye. */
   thumbs: string[];
   /** A history: the days we need, the ones the server has, and the dates on the new pictures. */
   days?: { window: DayRange; seen: DayRange[]; photos: DayRange[] };
};

const length = (r: DayRange) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;

/** One drop for all papers: any number of pictures in any order, sorted onto the papers we asked for. */
export function PaperSorter({
   piles,
   added,
   sorted,
   doubles,
   other,
   language,
   opening = false,
   onAdd,
   onSend,
   onSeeLeftOut
}: {
   piles: Pile[];
   added: number;
   /** How many of them have been looked at. */
   sorted: number;
   doubles: number;
   other: number;
   language: PapersLanguage;
   opening?: boolean;
   onAdd: () => void;
   onSend: () => void;
   onSeeLeftOut: () => void;
}) {
   const words = SORTER_COPY[language];
   const start = !added;
   const sorting = sorted < added;
   const open = piles.map((p) => ({
      ...p,
      inHand: p.days ? daysInHand(p.days.seen, p.days.photos) : [],
      missing: p.days ? stillMissing(p.days.window, p.days.seen, p.days.photos) : []
   }));
   const history = open.find((p) => p.days);
   const missing = history?.count ? history.missing : [];
   const full = !start && !sorting && open.every((p) => p.count > 0 && !p.missing.length);
   const what = missing.map((r) => rangeWords(r, history?.days?.window.to ?? '', language));
   const [title, line] = start
      ? [words.start, words.startLine]
      : sorting
        ? [words.sorting(sorted, added), words.sortingLine]
        : full
          ? [words.full, words.fullLine]
          : [missing.length ? words.missing(missing.reduce((n, r) => n + length(r), 0)) : words.more, words.sorted(added - doubles - other)];
   const picture = start || sorting ? 'payslips_before-have_one' : full ? 'short_history-one_go' : 'short_history-gap';
   return (
      <div className="flex flex-col" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="paper-sorter">
         <div className="flex items-center gap-3">
            <div aria-live="polite" className="min-w-0 flex-1">
               <p className="text-balance text-[22px] font-bold leading-[27px] tracking-[-0.02em] text-[#040033] dark:text-[#f5f0ff]">{title}</p>
               <p className="mt-1 text-[15px] leading-[20px] text-[#594d65] dark:text-[#cdbfe0]">{line}</p>
            </div>
            <img alt="" className="size-[96px] shrink-0 object-contain" src={`/papers-faults/${picture}.webp`} />
         </div>
         <ul className="mt-3 divide-y divide-[#ebe4f5] border-y border-[#ebe4f5] dark:divide-[#33284a] dark:border-[#33284a]">
            {open.map((p) => {
               const done = p.count > 0 && !p.missing.length && !(sorting && p.days);
               return (
                  <li className="py-3" key={p.id}>
                     <div className="flex items-center gap-3">
                        <span
                           className={`grid size-6 shrink-0 place-items-center rounded-full transition-colors duration-300 ease-out motion-reduce:transition-none ${
                              done ? 'bg-[#2f8a4a] text-white' : 'border-2 border-[#b9aef9] dark:border-[#7a68c9]'
                           }`}
                        >
                           {done ? <Check aria-hidden="true" size={15} strokeWidth={3} /> : null}
                        </span>
                        <div className="min-w-0 flex-1">
                           <p className="text-[16px] font-semibold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">{p.label}</p>
                           <p className="text-[14px] leading-[19px] text-[#594d65] dark:text-[#cdbfe0]">
                              {!p.count ? words.need : p.app ? words.from(p.app, p.count) : words.pictures(p.count)}
                           </p>
                        </div>
                        {p.thumbs.length ? (
                           <span aria-hidden="true" className="ph-no-capture flex shrink-0" data-clarity-mask="true">
                              {p.thumbs.slice(0, 3).map((src, i) => (
                                 <img
                                    alt=""
                                    className={`h-[42px] w-[31px] rounded-[6px] border-2 border-white bg-[#f6f5f9] object-cover object-top shadow-[0_1px_3px_rgba(44,19,82,0.22)] dark:border-[#171024] ${i ? '-ml-4' : ''}`}
                                    key={src}
                                    src={src}
                                 />
                              ))}
                           </span>
                        ) : null}
                     </div>
                     {p.days && p.count && !full ? (
                        <div className="mt-2">
                           <HistoryCalendar inHand={p.inHand} language={language} missing={sorting ? [] : p.missing} window={p.days.window} />
                        </div>
                     ) : null}
                  </li>
               );
            })}
         </ul>
         {doubles + other > 0 && !sorting ? (
            <div className="flex min-h-[48px] items-center justify-between gap-3 text-[14px] leading-[19px] text-[#594d65] dark:text-[#cdbfe0]">
               <p>
                  <span className="font-semibold">{words.leftOut(doubles + other)}:</span> {words.why(doubles, other)}
               </p>
               <button className="min-h-[44px] shrink-0 font-bold text-[#5a45e0] dark:text-[#b4a6ff]" onClick={onSeeLeftOut} type="button">
                  {words.see}
               </button>
            </div>
         ) : null}
         {full ? (
            <PrimaryButton className="mb-1 mt-3" onClick={onSend}>
               {words.send}
            </PrimaryButton>
         ) : (
            <PrimaryButton className="mb-1 mt-3 flex items-center justify-center gap-2" onClick={onAdd}>
               {opening ? (
                  <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={18} />
               ) : (
                  <ImagePlus aria-hidden="true" size={18} strokeWidth={2.5} />
               )}
               {start ? words.choose : sorting || !what.length || what.length > 2 ? words.more : words.add(what.join(words.and))}
            </PrimaryButton>
         )}
         {!start && !full && !sorting ? (
            <button className="mt-1 min-h-[44px] w-full text-[15px] font-bold text-[#5a45e0] dark:text-[#b4a6ff]" onClick={onSend} type="button">
               {words.sendNow}
            </button>
         ) : null}
      </div>
   );
}

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { dayMonthIn, otherLanguage } from '@/lib/otherLanguages';
import type { Paper, PapersLanguage } from '@/lib/papersStep';
import { daysToSend, type HistoryWindow, rangeWords, sameApp, seenOnBar, shortDay, TWO_MONTHS_COPY } from '@/lib/twoMonths';

// Loans over $20 need two months of history. The bar shows which days we have; the sheet shows how to get the rest.

/** The two months as one bar: green = days we have, empty = still to send. */
export function TwoMonthsBar({ window: w, language, today }: { window: HistoryWindow; language: PapersLanguage; today: string }) {
   const words = TWO_MONTHS_COPY[language];
   const locale = useOptionalLocalization()?.locale;
   const other = language === 'fil' ? null : otherLanguage(locale);
   const day = (d: string) => (other ? dayMonthIn(d, other) : shortDay(d));
   return (
      <div className="flex flex-col gap-1.5" data-testid="two-months-bar">
         <div
            aria-hidden="true"
            className="relative h-4 overflow-hidden rounded-full border-2 border-[#e0a35c] bg-[#fff6e5] dark:border-[#8a6430] dark:bg-[#2e2412]"
         >
            {seenOnBar(w).map((s) => (
               <span
                  className="absolute inset-y-0 bg-[#2f8a4a] dark:bg-[#4fb56d]"
                  key={s.left}
                  style={{ left: `${s.left}%`, width: `${s.width}%` }}
               />
            ))}
         </div>
         <div className="flex justify-between text-[13px] font-semibold leading-[16px] text-[#7b6b8c] dark:text-[#b9abcc]">
            <span>{day(w.from)}</span>
            <span className="flex items-center gap-3">
               <span className="flex items-center gap-1">
                  <i aria-hidden="true" className="size-2.5 rounded-full bg-[#2f8a4a] dark:bg-[#4fb56d]" />
                  {words.have}
               </span>
               <span className="flex items-center gap-1">
                  <i aria-hidden="true" className="size-2.5 rounded-full border-2 border-[#e0a35c]" />
                  {words.missing}
               </span>
            </span>
            <span>{w.to >= today ? (language === 'fil' ? 'Ngayon' : 'Today') : day(w.to)}</span>
         </div>
      </div>
   );
}

const Way = ({ title, badge, children }: { title: string; badge?: string; children: React.ReactNode }) => (
   <section className="flex flex-col gap-2 rounded-[16px] border-2 border-[#e5ddf0] px-4 py-3 dark:border-[#3a2d4f]">
      <h4 className="flex items-center gap-2 text-[16px] font-bold leading-[20px]">
         {title}
         {badge ? (
            <span className="rounded-full bg-[#e6f6ea] px-2 py-0.5 text-[13px] font-semibold text-[#2f7a3a] dark:bg-[#17351f] dark:text-[#7ee2a0]">
               {badge}
            </span>
         ) : null}
      </h4>
      {children}
   </section>
);

/** The example sheet's body for two months: the three ways to get it, the easiest first. */
export function TwoMonthsBody({
   paper,
   language,
   max
}: {
   paper: Pick<Paper, 'hint' | 'from' | 'window'>;
   language: PapersLanguage;
   /** Files per send on this page. */
   max: number;
}) {
   const words = TWO_MONTHS_COPY[language];
   const app = sameApp(paper.hint);
   const { ranges, today, rest } = daysToSend(paper);
   // One hole: only those dates. More holes: one PDF over all of it is less work than one per hole.
   const pick = { from: ranges[0].from, to: ranges[ranges.length - 1].to };
   const line = 'text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]';
   return (
      // Our own Filipino: the page translator would also turn GCash’s English button names into Filipino.
      <div className="flex flex-col gap-2.5" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="two-months-body">
         {app === 'Maya' ? null : (
            <Way badge={words.easiest} title={words.gcash}>
               <ol className="flex flex-col gap-2">
                  {words.gcashSteps(rangeWords(pick, today, language)).map((step, i) => (
                     <li className={`flex items-start gap-2.5 ${line}`} key={step}>
                        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#6b55f7] text-[13px] font-bold leading-none text-white">
                           {i + 1}
                        </span>
                        <span>{step}</span>
                     </li>
                  ))}
               </ol>
            </Way>
         )}
         {app === 'GCash' || rest ? null : (
            <Way title={app ?? words.others}>
               <p className={line}>{words.othersLine}</p>
            </Way>
         )}
         <Way title={words.shots}>
            <p className={line}>{words.shotsLine(max)}</p>
         </Way>
      </div>
   );
}

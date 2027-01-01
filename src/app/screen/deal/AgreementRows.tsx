import { useId } from 'react';

import { Check, ChevronDown } from 'lucide-react';

import type { AgreementGroup } from '@/app/screen/deal/agreementText';
import { DEAL_COPY, type DealLang } from '@/app/screen/deal/dealCopy';

// The agreement as rows she can open, on one sheet: a picture and the group's own heading, its points under it. Every word
// is still on the page, in the saved order. Groups that name money are open when she arrives: what it costs is never hidden.

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]';
const LINE = 'border-[#e8e1f1] dark:border-[#33274a]';
const MONEY = /(\$\d+(?:\.\d+)?)/;

/** The groups open on arrival: those with an amount of money in a point. */
export const openOnArrival = (groups: AgreementGroup[]): number[] =>
   groups.flatMap((group, i) => (group.points.some((point) => MONEY.test(point)) ? [i] : []));

/** "$15" and "$16.50" are the strongest thing on the sheet after the title; digits of one width, so they line up. */
const withMoney = (line: string) => {
   let at = 0;
   return line.split(MONEY).map((part) => {
      const key = `${at}-${part}`;
      at += part.length;
      return MONEY.test(part) ? (
         <strong className="whitespace-nowrap text-[21px] font-black tabular-nums tracking-[-0.02em] text-[#2a1d3a] dark:text-white" key={key}>
            {part}
         </strong>
      ) : (
         <span key={key}>{part}</span>
      );
   });
};

/** English | Filipino in one piece: 44 px to tap, on the title's line where there is room, else under it. */
export function LanguageSwitch({ lang, label, onPick }: { lang: DealLang; label: string; onPick: (lang: DealLang) => void }) {
   return (
      <div aria-label={label} className="flex shrink-0 rounded-[14px] bg-[#f1ecf8] dark:bg-[#2a2038]" role="group">
         {(['en', 'fil'] as const).map((l) => (
            <button
               aria-pressed={lang === l}
               className={`group min-h-[44px] rounded-[14px] p-1 text-[14px] font-bold leading-[18px] ${FOCUS}`}
               data-testid={`agreement-lang-${l}`}
               key={l}
               lang={l}
               onClick={() => onPick(l)}
               type="button"
            >
               <span
                  className={`flex min-h-[36px] items-center rounded-[10px] px-3 ${
                     lang === l
                        ? 'bg-[#fffeff] text-[#5a44e0] shadow-[0_1px_3px_rgba(59,47,74,0.16)] dark:bg-[#46346a] dark:text-white dark:shadow-none'
                        : 'text-[#65566f] dark:text-[#c3b6d4]'
                  }`}
               >
                  {l === 'en' ? 'English' : 'Filipino'}
               </span>
            </button>
         ))}
      </div>
   );
}

export function AgreementRows({
   groups,
   pictures,
   open,
   onChange,
   lang
}: {
   groups: AgreementGroup[];
   /** One small picture a group, in order. A group without one still has its heading. */
   pictures: readonly string[];
   open: number[];
   onChange: (open: number[]) => void;
   lang: DealLang;
}) {
   const id = useId();
   const copy = DEAL_COPY[lang].sign;
   const allOpen = groups.every((_, i) => open.includes(i));
   return (
      <div>
         {groups.map((group, i) => {
            const isOpen = open.includes(i);
            return (
               <div className={`border-b ${LINE} ${i === 0 ? 'border-t' : ''}`} key={group.heading}>
                  <h2>
                     <button
                        aria-controls={`${id}-${i}`}
                        aria-expanded={isOpen}
                        className={`flex min-h-[52px] w-full items-center gap-3 rounded-[10px] py-1.5 text-left active:bg-[#f7f3fc] dark:active:bg-[#241a35] ${FOCUS}`}
                        data-testid={`agreement-row-${i}`}
                        onClick={() => onChange(isOpen ? open.filter((x) => x !== i) : [...open, i])}
                        type="button"
                     >
                        {pictures[i] ? (
                           <img alt="" aria-hidden="true" className="size-10 shrink-0 select-none object-contain" draggable={false} src={pictures[i]} />
                        ) : null}
                        <span className="min-w-0 flex-1 text-[18px] font-extrabold leading-[23px] text-[#3b2f4a] dark:text-[#f5f0ff]">{group.heading}</span>
                        <ChevronDown
                           aria-hidden="true"
                           className={`size-5 shrink-0 text-[#7b6b8c] transition-transform duration-[180ms] ease-out motion-reduce:transition-none dark:text-[#b9abcc] ${isOpen ? 'rotate-180' : ''}`}
                           strokeWidth={2.5}
                        />
                     </button>
                  </h2>
                  <div
                     className={`grid transition-[grid-template-rows,visibility] duration-[180ms] ease-out motion-reduce:transition-none ${
                        isOpen ? 'visible grid-rows-[1fr]' : 'invisible grid-rows-[0fr]'
                     }`}
                     id={`${id}-${i}`}
                  >
                     <ul className="min-h-0 overflow-hidden">
                        {group.points.map((point, n) => (
                           <li
                              className={`flex gap-3 text-[16px] leading-[24px] text-[#4a3d59] dark:text-[#ddd3ea] ${n === group.points.length - 1 ? 'pb-3' : 'pb-1.5'}`}
                              key={point}
                           >
                              {/* The ticks stand under the picture, the words under the heading. */}
                              <span aria-hidden="true" className="flex h-6 w-10 shrink-0 items-center justify-center">
                                 <Check className="size-[18px] text-[#1a8f4c] dark:text-[#7be0a0]" strokeWidth={3} />
                              </span>
                              <span className="min-w-0 flex-1 text-pretty">{withMoney(point)}</span>
                           </li>
                        ))}
                     </ul>
                  </div>
               </div>
            );
         })}
         <div className="flex justify-center">
            <button
               className={`min-h-[44px] rounded-[10px] px-4 text-[15px] font-bold text-[#5a44e0] dark:text-[#b4a6ff] ${FOCUS}`}
               data-testid="agreement-open-all"
               onClick={() => onChange(allOpen ? [] : groups.map((_, i) => i))}
               type="button"
            >
               {allOpen ? copy.closeAll : copy.openAll}
            </button>
         </div>
      </div>
   );
}

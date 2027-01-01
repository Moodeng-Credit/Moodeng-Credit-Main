// Income questions: the small building blocks the cards are made of (option list, chips, peso box, the
// "picked · Change" fold). Styled like the rest of pre-screening (src/app/screen/page.tsx, AboutYouStep).
import { type ReactNode, useEffect, useRef, useState } from 'react';

import AnswerIcon from '@/components/AnswerIcon';

import { UI } from '@/app/screen/intake/copy';
import type { Lang, Text } from '@/lib/intake/cards';
import type { AnswerIcons } from '@/lib/intake/icons';
import { formatPeso, pesoKeystroke } from '@/lib/intake/ui';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

const fieldClass =
   'w-full rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:border-[#7661f9] focus:outline-none dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]';
const labelClass = 'mb-1.5 block text-[14px] font-bold text-[#594d65] dark:text-[#d9cfe8]';

const optionClass = (on: boolean) =>
   `w-full rounded-[14px] border-2 px-4 py-3 text-left text-[15px] font-semibold transition active:scale-[0.99] ${
      on
         ? 'border-[#7661f9] bg-[#f4f1fb] text-[#3b2f4a] dark:bg-[#2a2140] dark:text-[#f5f0ff]'
         : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
   }`;
const chipClass = (on: boolean, tall: boolean) =>
   `${tall ? 'min-h-[44px]' : 'min-h-[40px]'} rounded-full border-2 px-3.5 text-[14px] font-semibold transition active:scale-[0.97] ${
      on
         ? 'border-[#6b55f7] bg-[#f3ecff] text-[#3b2f4a] dark:bg-[#2a1740] dark:text-[#f5f0ff]'
         : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
   }`;

export type Opt = { id: string; label: Text };

/** One-tap options (a radio group). */
export function OptionList({
   options,
   value,
   lang,
   onPick,
   twoColumns = false,
   icons,
   pictures
}: {
   options: readonly Opt[];
   value: string | null | undefined;
   lang: Lang;
   onPick: (id: string) => void;
   twoColumns?: boolean;
   /** EVIDENCE: a small logo before an option (where pay lands). None = the plain option, as before. */
   icons?: Partial<Record<string, ReactNode>>;
   /** The clay icon before each option (with the card pictures on). It wins over `icons`. */
   pictures?: AnswerIcons;
}) {
   return (
      <div className={twoColumns ? 'grid grid-cols-2 gap-2' : 'flex flex-col gap-2'} role="radiogroup">
         {options.map((o) => {
            const picture = pictures?.[o.id];
            return (
               <button
                  aria-checked={value === o.id}
                  className={`${optionClass(value === o.id)}${picture ? (twoColumns ? ' !px-3 max-[374px]:!px-2' : ' max-[340px]:!px-3') : ''}`}
                  key={o.id}
                  onClick={() => onPick(o.id)}
                  role="radio"
                  type="button"
               >
                  {picture ? (
                     <span className={`flex items-center ${twoColumns ? 'gap-2 leading-tight max-[374px]:gap-1.5' : 'gap-3 max-[340px]:gap-2'}`}>
                        <AnswerIcon picture={picture} size={twoColumns ? 'md' : 'lg'} />
                        {o.label[lang]}
                     </span>
                  ) : icons?.[o.id] ? (
                     <span className="flex items-center gap-3">
                        {icons[o.id]}
                        {o.label[lang]}
                     </span>
                  ) : (
                     o.label[lang]
                  )}
               </button>
            );
         })}
      </div>
   );
}

/** Chips: one pick (radio) or several (multi). */
export function Chips({
   options,
   value,
   lang,
   onChange,
   multi = false,
   tall = false,
   label,
   pictures
}: {
   options: readonly Opt[];
   value: string | string[] | null | undefined;
   lang: Lang;
   onChange: (next: string | string[]) => void;
   multi?: boolean;
   /** 44 px chips (the rent card with "How do you pay it?" on). */
   tall?: boolean;
   label?: Text;
   /** The clay icon in each chip (with the card pictures on). */
   pictures?: AnswerIcons;
}) {
   const picked = (id: string) => (Array.isArray(value) ? value.includes(id) : value === id);
   return (
      <div>
         {label ? <span className={labelClass}>{label[lang]}</span> : null}
         <div aria-label={label?.[lang]} className="flex flex-wrap gap-2" role="group">
            {options.map((o) => {
               const picture = pictures?.[o.id];
               return (
                  <button
                     aria-pressed={picked(o.id)}
                     className={chipClass(picked(o.id), tall)}
                     key={o.id}
                     onClick={() => {
                        if (!multi) return onChange(o.id);
                        const list = Array.isArray(value) ? value : [];
                        onChange(list.includes(o.id) ? list.filter((x) => x !== o.id) : [...list, o.id]);
                     }}
                     type="button"
                  >
                     {picture ? (
                        <span className="-ml-1.5 flex items-center gap-1 text-left">
                           <AnswerIcon picture={picture} size="sm" />
                           {o.label[lang]}
                        </span>
                     ) : (
                        o.label[lang]
                     )}
                  </button>
               );
            })}
         </div>
      </div>
   );
}

/** A peso box: digits with thousands separators; "Numbers only" / "Too big" for two seconds. */
export function PesoBox({
   id,
   label,
   value,
   lang,
   onChange,
   autoFocus = false,
   prefix = true
}: {
   id: string;
   label: Text;
   value: number | null | undefined;
   lang: Lang;
   onChange: (n: number | null) => void;
   autoFocus?: boolean;
   /** EVIDENCE business branch: false = a count (plates, customers), no ₱ in front. Default: the ₱, as before. */
   prefix?: boolean;
}) {
   const [text, setText] = useState(formatPeso(value));
   const [hint, setHint] = useState<'numbers' | 'big' | null>(null);
   const timer = useRef<number | null>(null);
   useEffect(() => {
      setText(formatPeso(value));
   }, [value]);
   useEffect(() => () => (timer.current ? window.clearTimeout(timer.current) : undefined), []);
   return (
      <div>
         <label className={labelClass} htmlFor={id}>
            {label[lang]}
         </label>
         <div className="flex items-center gap-2 rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 focus-within:border-[#7661f9] dark:border-[#3a2d4f] dark:bg-[#1b1526]">
            {prefix ? (
               <span aria-hidden className="text-[16px] font-bold text-[#8a7f99]">
                  ₱
               </span>
            ) : null}
            <input
               aria-describedby={`${id}-hint`}
               autoComplete="off"
               autoFocus={autoFocus}
               className="w-full bg-transparent py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:outline-none dark:text-[#f5f0ff]"
               id={id}
               inputMode="numeric"
               onChange={(e) => {
                  const r = pesoKeystroke(e.target.value);
                  if (r.hint || r.text == null) {
                     setHint(r.hint);
                     if (timer.current) window.clearTimeout(timer.current);
                     timer.current = window.setTimeout(() => setHint(null), 2000);
                     return;
                  }
                  setText(r.text);
                  onChange(r.value);
               }}
               placeholder="0"
               type="text"
               value={text}
            />
         </div>
         <p aria-live="polite" className="mt-1 min-h-[18px] text-[13px] font-semibold text-[#c2410c]" id={`${id}-hint`} role="status">
            {hint === 'numbers' ? UI.numbersOnly[lang] : hint === 'big' ? UI.tooBig[lang] : ''}
         </p>
      </div>
   );
}

/**
 * FULL LIST (switch signup_full_list): the GScore box and an "I don't know" chip. value: a number = typed, null = "I don't
 * know", undefined = not answered yet (an emptied box goes back to not answered, never to "I don't know").
 */
export function GscoreBox({
   id,
   value,
   lang,
   onChange
}: {
   id: string;
   value: number | null | undefined;
   lang: Lang;
   onChange: (v: number | null | undefined) => void;
}) {
   return (
      <div className="flex flex-col gap-1">
         <PesoBox id={id} label={UI.gscore} lang={lang} onChange={(n) => onChange(n ?? undefined)} prefix={false} value={value ?? null} />
         {value != null && value > 1000 ? (
            <p className="-mt-1 text-[13px] font-semibold text-[#c2410c]" role="status">
               {UI.gscoreRange[lang]}
            </p>
         ) : null}
         <Chips
            lang={lang}
            onChange={() => onChange(value === null ? undefined : null)}
            options={[{ id: 'dunno', label: UI.dontKnow }]}
            value={value === null ? 'dunno' : null}
         />
      </div>
   );
}

/** A short typed answer ("Who?", "What for?"), 60 characters at most (EVIDENCE follow-ups: `max` 80). */
export function ShortText({
   id,
   label,
   value,
   lang,
   onChange,
   max = 60
}: {
   id: string;
   label: Text;
   value: string;
   lang: Lang;
   onChange: (v: string) => void;
   max?: number;
}) {
   return (
      <div>
         <label className={labelClass} htmlFor={id}>
            {label[lang]}
         </label>
         <input
            autoComplete="off"
            className={fieldClass}
            id={id}
            maxLength={max}
            onChange={(e) => onChange(e.target.value.slice(0, max))}
            type="text"
            value={value}
         />
      </div>
   );
}

/**
 * When an answer opens more fields, the options shrink to one "picked · Change" line, so the fields and
 * Next stay on a 320×568 screen above the keyboard.
 */
export function Fold({
   open,
   picked,
   lang,
   onChange,
   options,
   children
}: {
   open: boolean;
   picked: string;
   lang: Lang;
   onChange: () => void;
   options: ReactNode;
   children: ReactNode;
}) {
   if (!open) return <div className="flex flex-col gap-3">{options}</div>;
   return (
      <div className="flex flex-col gap-3">
         <div className="flex items-center justify-between gap-2 rounded-[14px] border-2 border-[#7661f9] bg-[#f4f1fb] px-4 py-2.5 dark:bg-[#2a2140]">
            <span className="min-w-0 truncate text-[15px] font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]">{picked}</span>
            <button className="shrink-0 text-[14px] font-bold text-[#6b55f7] underline" onClick={onChange} type="button">
               {UI.change[lang]}
            </button>
         </div>
         {children}
      </div>
   );
}

/** On a long card the open field may be far above Next: bring its label into view and light it up for a moment. */
const showField = (button: HTMLElement, label: string) => {
   const found = [...(button.parentElement?.querySelectorAll<HTMLElement>('label, p, span, legend') ?? [])].find(
      (el) => el.textContent?.trim() === label && !el.closest('[data-testid="intake-missing"]')
   );
   if (!found) return;
   const box = found.getBoundingClientRect();
   if (box.top < 0) found.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
   found.animate?.([{ color: '#c2410c' }, { color: '#c2410c', offset: 0.7 }, {}], { duration: 1800 });
};

/** Next. Tapped too early it says what is still open, in that field's own words: a grey button said nothing. */
export const NextButton = ({
   ok,
   lang,
   onClick,
   missing
}: {
   ok: boolean;
   lang: Lang;
   onClick: () => void;
   missing: { en: string; fil: string } | null;
}) => {
   const [asked, setAsked] = useState(false);
   const line = useRef<HTMLParagraphElement>(null);
   useEffect(() => {
      if (asked && !ok) line.current?.scrollIntoView?.({ block: 'nearest' });
   }, [asked, ok]);
   return (
      <>
         {asked && !ok ? (
            <p
               className="text-center text-[14px] font-semibold text-[#c2410c] dark:text-[#ffb38a]"
               data-testid="intake-missing"
               ref={line}
               role="alert"
            >
               <span>{UI.needed[lang]}</span> <span>{(missing ?? UI.pickOne)[lang]}</span>
            </p>
         ) : null}
         <PrimaryButton
            onClick={(event) => {
               if (ok) return onClick();
               setAsked(true);
               return showField(event.currentTarget, (missing ?? UI.pickOne)[lang]);
            }}
         >{UI.next[lang]}</PrimaryButton>
      </>
   );
};

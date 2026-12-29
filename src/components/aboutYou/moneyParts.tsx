import { chipClass, labelClass } from '@/components/aboutYou/familyParts';
import AnswerIcon from '@/components/AnswerIcon';

import type { LocaleCode } from '@/i18n/translations';
import type { AnswerIcons, AnswerPicture } from '@/lib/intake/icons';
import { nameOf, signOf } from '@/lib/payCurrency';

// The peso box, the No / Yes row and the tap chip shared by the "Your pay" card (PayStep) and the "Your money now"
// card (MoneyNowStep): one look for every money question a returning borrower answers over the request form.

/** The most a peso box takes: 7 digits. */
export const digits = (text: string) => text.replace(/\D/g, '').slice(0, 7);
export const withCommas = (text: string) => text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const chip = (on: boolean) =>
   `min-h-12 rounded-[14px] border-2 px-3 py-1.5 text-[15px] leading-tight font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff] ${chipClass(on)}`;

/** A chip's words, with the answer's picture before them (over them when three share a row). */
export function ChipText({ text, picture, stacked = false }: { text: string; picture?: AnswerPicture; stacked?: boolean }) {
   if (!picture) return text;
   return (
      <span
         className={
            stacked
               ? 'flex flex-col items-center gap-2 pt-2 max-[340px]:pt-0'
               : '-mx-1 flex items-center gap-2 text-left max-[374px]:gap-1.5'
         }
      >
         <AnswerIcon picture={picture} />
         {text}
      </span>
   );
}

/** The question over a row: bold words and an optional grey line under them. */
export function Label({ text, hint, picture }: { text: string; hint?: string; picture?: AnswerPicture }) {
   if (picture)
      return (
         <span className="flex items-center gap-2">
            <AnswerIcon picture={picture} />
            <Label hint={hint} text={text} />
         </span>
      );
   return (
      <span className={labelClass}>
         {text}
         {hint ? <span className="block text-[12px] font-semibold text-[#8c7fa3]">{hint}</span> : null}
      </span>
   );
}

/** A money box, in pesos unless told another currency: digits only, commas as they type, the number pad on a phone. */
export function Peso({
   label,
   hint,
   value,
   onChange,
   invalid,
   disabled,
   prefilled,
   currency = null,
   testId
}: {
   label?: string;
   hint?: string;
   value: string;
   onChange: (v: string) => void;
   invalid?: boolean;
   disabled?: boolean;
   /** We filled it in: the first tap selects the number, so typing replaces it and is not added after it. */
   prefilled?: boolean;
   /** Another currency than pesos (payCurrency.ts): its sign before the number and its name after it. */
   currency?: string | null;
   testId: string;
}) {
   return (
      <label className="flex flex-col gap-2" data-testid={testId}>
         {label ? <Label hint={hint} text={label} /> : null}
         <span
            className={`flex items-center gap-2 rounded-[14px] border-2 bg-white px-4 py-2.5 focus-within:border-[#7661f9] dark:bg-[#1b1526] ${
               invalid ? 'border-[#c2410c]' : 'border-[#e2dcee] dark:border-[#3a2d4f]'
            } ${disabled ? 'opacity-50' : ''}`}
         >
            <span className="text-[20px] font-extrabold text-[#a99fb6]">{signOf(currency)}</span>
            <input
               aria-invalid={invalid}
               aria-label={label ? undefined : hint}
               className="w-full min-w-0 bg-transparent text-[22px] font-extrabold text-[#3b2f4a] outline-none placeholder:text-[#c9bef9] dark:text-[#f5f0ff]"
               disabled={disabled}
               enterKeyHint="done"
               inputMode="numeric"
               onChange={(event) => onChange(digits(event.target.value))}
               // A box low on the screen: keep it (and the button under it) above the phone's keyboard.
               onFocus={(event) => {
                  const el = event.currentTarget;
                  if (prefilled) setTimeout(() => el.select(), 0); // after the tap has placed its cursor
                  setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300);
               }}
               placeholder="0"
               value={withCommas(value)}
            />
            {/* "¥" could be two countries; "HK$" and "SAR" say it already, and their long names would cover the number. */}
            {currency && !/[A-Z]/.test(signOf(currency)) ? (
               <span className="shrink-0 text-[13px] font-bold text-[#8c7fa3]">{nameOf(currency)}</span>
            ) : null}
         </span>
      </label>
   );
}

const SWITCH = {
   en: (name: string) => `Paid in ${name} instead?`,
   // FIL: NEEDS A NATIVE SPEAKER CHECK.
   fil: (name: string) => `${name === 'pesos' ? 'Piso' : name} ba ang sahod mo?`,
   id: (name: string) => `Dibayar dalam ${name}?`,
   th: (name: string) => `ได้รับเงินเป็น${name}ใช่ไหม?`,
   vi: (name: string) => `Bạn được trả bằng ${name}?`
} satisfies Record<LocaleCode, (name: string) => string>;
/** The money's name in the reader's language: our own words in English and Filipino, the phone's in the others. */
const nameIn = (currency: string | null, lang: LocaleCode): string => {
   if (lang === 'en' || lang === 'fil') return nameOf(currency);
   if (!currency) return lang === 'th' ? 'เปโซ' : 'peso';
   return 'DisplayNames' in Intl
      ? (new Intl.DisplayNames([lang], { type: 'currency' }).of(currency) ?? nameOf(currency))
      : nameOf(currency);
};
/** Under the first money box, only for someone abroad: the other currency. Our guess is from their connection, so it can be wrong. */
export function CurrencySwitch({
   offered,
   inPesos,
   lang,
   onSwitch
}: {
   offered: string;
   inPesos: boolean;
   lang: LocaleCode;
   onSwitch: () => void;
}) {
   return (
      <button
         className="-my-2 min-h-[44px] self-start text-left text-[14px] font-bold text-[#6b55f7] underline underline-offset-2 dark:text-[#b9aef9]"
         data-testid="pay-currency-switch"
         onClick={onSwitch}
         type="button"
      >
         {SWITCH[lang](nameIn(inPesos ? offered : null, lang))}
      </button>
   );
}

const COLS = { 2: 'grid-cols-2', 3: 'grid-cols-3', 7: 'grid-cols-7' } as const;

/** One pick from a list, as tap chips (two columns; an odd last chip takes the whole row). */
export function ChoiceChips<T extends string | number>({
   label,
   hint,
   options,
   value,
   onPick,
   testId,
   cols = 2,
   icons
}: {
   label: string;
   hint?: string;
   options: ReadonlyArray<{ id: T; text: string }>;
   value: T | null | undefined;
   onPick: (id: T) => void;
   testId: string;
   cols?: 2 | 3 | 7;
   /** A picture before each answer, by its id. */
   icons?: AnswerIcons;
}) {
   return (
      <div className="flex flex-col gap-2" data-testid={testId}>
         <Label hint={hint} text={label} />
         <div aria-label={label} className={`grid ${cols === 7 ? 'gap-1.5' : 'gap-2'} ${COLS[cols]}`} role="radiogroup">
            {options.map((o, i) => (
               <button
                  aria-checked={value === o.id}
                  className={`${chip(value === o.id)} ${cols === 7 ? 'px-0' : cols === 3 ? 'max-[374px]:px-1' : ''} ${
                     cols === 2 && options.length % 2 === 1 && i === options.length - 1 ? 'col-span-2' : ''
                  }`}
                  key={String(o.id)}
                  onClick={() => onPick(o.id)}
                  role="radio"
                  type="button"
               >
                  <ChipText picture={icons?.[String(o.id)]} stacked={cols === 3} text={o.text} />
               </button>
            ))}
         </div>
      </div>
   );
}

export type YesAmountValue = { yes: boolean | null; text: string };

/** A No / Yes row; Yes opens one amount. */
export function YesAmount({
   label,
   hint,
   ask,
   words,
   value,
   onChange,
   currency = null,
   testId,
   picture
}: {
   label: string;
   hint?: string;
   ask: string;
   /** The two chips' words. */
   words: { no: string; yes: string };
   value: YesAmountValue;
   onChange: (v: YesAmountValue) => void;
   currency?: string | null;
   testId: string;
   /** A picture before the question. */
   picture?: AnswerPicture;
}) {
   return (
      <div className="flex flex-col gap-2" data-testid={testId}>
         <Label hint={hint} picture={picture} text={label} />
         <div aria-label={label} className="grid grid-cols-2 gap-2" role="radiogroup">
            {[false, true].map((yes) => (
               <button
                  aria-checked={value.yes === yes}
                  className={chip(value.yes === yes)}
                  key={String(yes)}
                  onClick={() => onChange({ yes, text: yes ? value.text : '' })}
                  role="radio"
                  type="button"
               >
                  {yes ? words.yes : words.no}
               </button>
            ))}
         </div>
         {value.yes ? (
            <Peso
               currency={currency}
               label={ask}
               onChange={(text) => onChange({ yes: true, text })}
               testId={`${testId}-amount`}
               value={value.text}
            />
         ) : null}
      </div>
   );
}

/** A typed name: plain text, 16px so a phone does not zoom in. */
export function NameBox({
   label,
   hint,
   value,
   onChange,
   bad,
   testId,
   maxLength
}: {
   label: string;
   hint?: string;
   value: string;
   onChange: (v: string) => void;
   bad?: string | null;
   testId: string;
   maxLength: number;
}) {
   return (
      <label className="flex flex-col gap-2" data-testid={testId}>
         <Label hint={hint} text={label} />
         <input
            aria-invalid={Boolean(bad)}
            autoCapitalize="words"
            autoComplete="off"
            className={`min-h-[52px] w-full rounded-[14px] border-2 bg-white px-4 text-[18px] font-bold text-[#3b2f4a] outline-none focus:border-[#7661f9] dark:bg-[#1b1526] dark:text-[#f5f0ff] ${
               bad ? 'border-[#c2410c]' : 'border-[#e2dcee] dark:border-[#3a2d4f]'
            }`}
            enterKeyHint="done"
            maxLength={maxLength}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(event) => {
               const el = event.currentTarget;
               setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300);
            }}
            type="text"
            value={value}
         />
         {bad ? (
            <span className="text-[13px] font-semibold text-[#c2410c]" role="alert">
               {bad}
            </span>
         ) : null}
      </label>
   );
}

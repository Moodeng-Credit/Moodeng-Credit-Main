import { type FormEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';

import { X } from 'lucide-react';

import { AgreementRows, LanguageSwitch, openOnArrival } from '@/app/screen/deal/AgreementRows';
import { parseAgreement } from '@/app/screen/deal/agreementText';
import { DEAL_COPY, type DealLang } from '@/app/screen/deal/dealCopy';
import type { DealSign } from '@/lib/firstLoanDeal';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// The agreement they sign before the income questions and papers. The words come from the database as plain text
// (agreementText.ts has the format), so what is saved is exactly what they read, in the language they read it in.
// It is drawn as one sheet of paper: the groups, then a signature line where the name they type shows up in ink.
// The name is never filled in for them.

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]';
// Handwriting from the phone itself (no web fonts): Android's cursive is Dancing Script, iPhones have Snell Roundhand.
const HAND = '"Snell Roundhand", "Segoe Script", "Bradley Hand", "Dancing Script", cursive';

const INK_SIZES = [30, 27, 24, 21, 18, 16, 14, 12];

const twoWords = (name: string) => name.trim().split(/\s+/).filter(Boolean).length >= 2;

/** Money amounts in a line stand out a little ("$15", "$16.50"). */
const withAmounts = (line: string): ReactNode[] => {
   let at = 0;
   return line.split(/(\$\d+(?:\.\d+)?)/).map((part) => {
      const key = `${at}-${part}`;
      at += part.length;
      return /^\$\d/.test(part) ? (
         <strong className="font-extrabold" key={key}>
            {part}
         </strong>
      ) : (
         <span key={key}>{part}</span>
      );
   });
};

export default function AgreementCard({
   text,
   initialLang,
   onSign,
   onSigned,
   onBack,
   button,
   title,
   pictures
}: {
   /** The agreement body in both languages, plain text. */
   text: Record<DealLang, string>;
   initialLang: DealLang;
   onSign: (name: string, lang: DealLang) => Promise<DealSign>;
   onSigned: () => void;
   onBack: () => void;
   /** Another word on the button than "Sign and start" (the old loan agreement, OldLoanContract.tsx). */
   button?: Record<DealLang, string>;
   /** Another title than "Read, then sign" (the partner rules, PartnerRulesCard.tsx). */
   title?: Record<DealLang, string>;
   /** The sign-up's look (FirstLoanDeal): one sheet, and every group a row with its picture that opens. Left out = the sheet of paper below. */
   pictures?: readonly string[];
}) {
   const id = useId();
   const [lang, setLang] = useState<DealLang>(initialLang);
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<'name' | 'other' | null>(null);
   const copy = DEAL_COPY[lang].sign;
   const groups = parseAgreement(text[lang]);
   // By place, not by heading: the other language keeps the same rows open.
   const [open, setOpen] = useState<number[]>(() => openOnArrival(groups));
   const signed = name.trim().replace(/\s+/g, ' ');
   const ready = twoWords(name);
   const today = new Date().toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' });
   // A long name gets smaller ink until all of it is on the line (a signature is never cut off).
   const inkRef = useRef<HTMLSpanElement>(null);
   useLayoutEffect(() => {
      const el = inkRef.current;
      if (!el) return;
      for (const size of INK_SIZES) {
         el.style.fontSize = `${size}px`;
         if (el.scrollWidth <= el.clientWidth) break;
      }
      // A very long name with large text on a small phone: as small as it has to be.
      if (pictures && el.scrollWidth > el.clientWidth)
         el.style.fontSize = `${(Number.parseFloat(el.style.fontSize) * el.clientWidth * 0.96) / el.scrollWidth}px`;
   }, [signed, lang, pictures]);

   const sign = async (event: FormEvent) => {
      event.preventDefault();
      if (busy || !ready) return;
      setBusy(true);
      setProblem(null);
      const result = await onSign(signed, lang).catch((): DealSign => ({ ok: false, problem: 'other' }));
      if (result.ok) {
         onSigned();
         return;
      }
      setBusy(false);
      setProblem(result.problem);
   };

   const pickLang = (next: DealLang) => {
      setLang(next);
      setProblem(null);
   };
   // The name they type, in ink, and what stands under the line.
   const ink = (
      <span
         aria-hidden="true"
         className="min-w-0 flex-1 origin-bottom-left -rotate-2 overflow-hidden whitespace-nowrap pb-0.5 pr-2 text-[30px] italic leading-[1.25] text-[#2a2f9e] dark:text-[#c3b8ff]"
         data-testid="agreement-signature"
         ref={inkRef}
         style={{ fontFamily: HAND }}
      >
         {signed}
      </span>
   );
   const underLine = (
      <div className="flex items-baseline justify-between gap-3 text-[13px] leading-[17px] text-[#7b6b8c] dark:text-[#b9abcc]">
         <span>{copy.signature}</span>
         <span>{today}</span>
      </div>
   );

   return (
      <section
         className="flex flex-col gap-3 rounded-[20px] bg-white px-5 pb-3 pt-4 dark:bg-dv2-card"
         data-i18n-skip
         data-testid="agreement-card"
         lang={lang}
      >
         {pictures ? (
            <>
               <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                     <img
                        alt=""
                        aria-hidden="true"
                        className="h-11 w-auto shrink-0 select-none object-contain"
                        decoding="async"
                        draggable={false}
                        src="/intake-interview/h-paper.webp"
                     />
                     <h1 className="text-[22px] font-black leading-[26px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.title}</h1>
                  </div>
                  <LanguageSwitch label={copy.language} lang={lang} onPick={pickLang} />
               </div>
               <AgreementRows groups={groups} lang={lang} onChange={setOpen} open={open} pictures={pictures} />
               <div className="flex flex-col gap-1.5">
                  <label className="flex h-[60px] cursor-text items-end gap-2 border-b-2 border-[#3b2f4a] pb-1 dark:border-[#d9cfe8]" htmlFor={id}>
                     <X aria-hidden="true" className="mb-1 size-4 shrink-0 text-[#7b6b8c] dark:text-[#b9abcc]" strokeWidth={3} />
                     {ink}
                  </label>
                  {underLine}
               </div>
            </>
         ) : (
            <>
               <div className="flex items-center gap-3">
                  <img
                     alt=""
                     aria-hidden="true"
                     className="h-[76px] w-[54px] shrink-0 select-none object-contain drop-shadow-[0_4px_6px_rgba(89,77,101,0.18)] dark:drop-shadow-none"
                     decoding="async"
                     draggable={false}
                     src="/intake-interview/h-paper.webp"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                     <h1 className="text-[22px] font-black leading-[26px] text-[#3b2f4a] dark:text-[#f5f0ff]">{title?.[lang] ?? copy.title}</h1>
                     <div aria-label={copy.language} className="flex gap-1.5" role="group">
                        {(['en', 'fil'] as const).map((l) => (
                           <button
                              aria-pressed={lang === l}
                              className={`min-h-[44px] flex-1 rounded-[12px] border-2 px-2 text-[14px] font-bold ${FOCUS} ${
                                 lang === l
                                    ? 'border-[#6b55f7] bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2140] dark:text-[#b4a6ff]'
                                    : 'border-[#e2dcee] text-[#594d65] dark:border-[#3a2d4f] dark:text-[#d9cfe8]'
                              }`}
                              data-testid={`agreement-lang-${l}`}
                              key={l}
                              lang={l}
                              onClick={() => pickLang(l)}
                              type="button"
                           >
                              {l === 'en' ? 'English' : 'Filipino'}
                           </button>
                        ))}
                     </div>
                  </div>
               </div>

               {/* The sheet of paper: the groups, then the signature line. */}
               <div className="flex flex-col gap-2.5 rounded-[14px] border border-[#e2dcee] bg-[#fdfbff] px-4 pb-3 pt-3 shadow-[0_2px_0_#ece6f5] dark:border-[#3a2d4f] dark:bg-[#1a1326] dark:shadow-[0_2px_0_#120d1b]">
                  {groups.map((group) => (
                     <div className="flex flex-col gap-0.5" key={group.heading}>
                        <h2 className="text-[12px] font-extrabold uppercase leading-[16px] tracking-[0.06em] text-[#6b55f7] dark:text-[#b4a6ff]">
                           {group.heading}
                        </h2>
                        {group.points.length ? (
                           <ul className="flex flex-col gap-0.5">
                              {group.points.map((point) => (
                                 <li
                                    className="relative pl-3.5 text-[14px] leading-[19px] text-[#3b2f4a] before:absolute before:left-0 before:top-[7px] before:size-[5px] before:rounded-full before:bg-[#c9bdf2] dark:text-[#f5f0ff] dark:before:bg-[#5a4a8a]"
                                    key={`${group.heading}-${point}`}
                                 >
                                    {withAmounts(point)}
                                 </li>
                              ))}
                           </ul>
                        ) : null}
                     </div>
                  ))}
                  <div className="mt-1 flex flex-col gap-1">
                     {/* The line to sign gets tapped: it puts them in the box where the name is typed. */}
                     <label className="flex h-[46px] items-end gap-2 border-b-2 border-[#3b2f4a] pb-0.5 dark:border-[#d9cfe8]" htmlFor={id}>
                        <span aria-hidden="true" className="pb-1 text-[15px] font-bold leading-none text-[#7b6b8c] dark:text-[#b9abcc]">
                           ✕
                        </span>
                        {ink}
                     </label>
                     {underLine}
                  </div>
               </div>
            </>
         )}

         <form className="flex flex-col gap-3" noValidate onSubmit={(event) => void sign(event)}>
            <div className="flex flex-col gap-1.5">
               <label className="text-[16px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor={id}>
                  {copy.name}
                  <span className="block text-[14px] font-normal leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.sameAsId}</span>
               </label>
               <input
                  aria-describedby={problem ? `${id}-problem` : undefined}
                  aria-invalid={problem === 'name'}
                  autoCapitalize="words"
                  autoComplete="off"
                  autoCorrect="off"
                  className={`min-h-[52px] w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 text-[17px] text-[#3b2f4a] outline-none placeholder:font-normal placeholder:italic placeholder:text-[#a99fb6] focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#1a1326] dark:text-[#f5f0ff] dark:placeholder:text-[#6f6280]${pictures ? ' text-ellipsis placeholder:text-[16px]' : ''}`}
                  data-testid="agreement-name"
                  enterKeyHint="done"
                  id={id}
                  maxLength={120}
                  onChange={(event) => {
                     setName(event.target.value);
                     setProblem(null);
                  }}
                  placeholder={copy.example}
                  readOnly={busy}
                  spellCheck={false}
                  type="text"
                  value={name}
               />
            </div>
            {problem ? (
               <p
                  className="text-[15px] font-semibold leading-[20px] text-[#c0392b] dark:text-[#ff9d92]"
                  data-testid="agreement-problem"
                  id={`${id}-problem`}
                  role="alert"
               >
                  {problem === 'name' ? copy.badName : copy.failed}
               </p>
            ) : null}
            <div className="flex flex-col">
               <PrimaryButton busy={busy} className={FOCUS} data-testid="agreement-sign" disabled={!ready || busy} type="submit">
                  {busy ? copy.busy : (button?.[lang] ?? copy.button)}
               </PrimaryButton>
               <GhostButton className={`mt-1 ${FOCUS}`} data-testid="agreement-back" disabled={busy} onClick={onBack}>
                  {copy.back}
               </GhostButton>
            </div>
         </form>
      </section>
   );
}

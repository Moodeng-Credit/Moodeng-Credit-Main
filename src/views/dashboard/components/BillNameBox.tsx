import { useState } from 'react';

import { chip } from '@/components/aboutYou/moneyParts';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import {
   BILL_NAME_COPY,
   BILL_NAME_MAX,
   billAnswerReady,
   type BillNameAnswer,
   billUnderQuestion,
   type BillWho,
   billWhoChoices,
   type BillWhose
} from '@/lib/billName';
import type { PapersLanguage } from '@/lib/papersStep';

const input =
   'min-h-[44px] w-full rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 text-[16px] text-[#3b2f4a] placeholder:text-[#8a7c9c] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#a99cbb]';

/**
 * Under a bill that is in another name (or one we could not read): who is that to them? One tap saves it; "Someone else" and
 * a name we could not read need a few words. Answered, it is one line with "Change". Never in a recording.
 */
export default function BillNameBox({
   whose,
   electric,
   language,
   onSay
}: {
   whose: BillWhose;
   electric: boolean;
   language: PapersLanguage;
   onSay: (answer: BillNameAnswer) => Promise<boolean>;
}) {
   const copy = BILL_NAME_COPY[language] ?? BILL_NAME_COPY.en;
   const locale = useOptionalLocalization()?.locale;
   // We could not read the name: they type it, and can change it with the answer.
   const typed = !whose.read;
   const [changing, setChanging] = useState(false);
   const [who, setWho] = useState<BillWho | null>(null);
   const [name, setName] = useState('');
   const [words, setWords] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);

   if (whose.who && !changing)
      return (
         <div className="ph-no-capture flex items-center gap-3 pl-9" data-clarity-mask="true" data-testid="bill-name-said">
            <p className="min-w-0 flex-1 break-words text-[14px] leading-[19px] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {/* The name and who it is are two pieces of text: the page translates the second whatever the name is. */}
               {whose.name ? (
                  <>
                     <span data-i18n-skip="">{whose.name}</span>
                     {' · '}
                  </>
               ) : null}
               {whose.who === 'other' && whose.words ? whose.words : copy.who[whose.who]}
            </p>
            <button
               className="min-h-[36px] shrink-0 text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
               onClick={() => {
                  setWho(whose.who);
                  setName(whose.name ?? '');
                  setWords(whose.words ?? '');
                  setChanging(true);
               }}
               type="button"
            >
               {copy.change}
            </button>
         </div>
      );

   const needsWords = who !== null && who !== 'me' && (typed || who === 'other');
   const save = async (a: BillNameAnswer) => {
      setBusy(true);
      setFailed(false);
      const ok = await onSay(a).catch(() => false);
      setBusy(false);
      if (ok) setChanging(false);
      else setFailed(true);
   };
   const tap = (w: BillWho) => {
      setWho(w);
      setFailed(false);
      if (w === 'me' || (!typed && w !== 'other')) void save({ who: w });
   };

   return (
      <div className="ph-no-capture flex flex-col gap-2" data-clarity-mask="true" data-testid="bill-name-box">
         <p
            className="break-words text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]"
            id={`bill-name-${whose.key}`}
         >
            {!typed && whose.name ? billUnderQuestion(whose.name, language, locale) : copy.whoseName}
         </p>
         <div aria-labelledby={`bill-name-${whose.key}`} className="grid grid-cols-2 gap-2" role="radiogroup">
            {billWhoChoices(electric).map((w, i, all) => (
               <button
                  aria-checked={who === w}
                  className={`${chip(who === w)} disabled:opacity-50 ${all.length % 2 === 1 && i === all.length - 1 ? 'col-span-2' : ''}`}
                  data-testid={`bill-who-${w}`}
                  disabled={busy}
                  key={w}
                  onClick={() => tap(w)}
                  role="radio"
                  type="button"
               >
                  {copy.who[w]}
               </button>
            ))}
         </div>
         {needsWords ? (
            <>
               {typed ? (
                  <label className="flex flex-col gap-1 text-[14px] font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.nameLabel}
                     <input
                        autoComplete="off"
                        className={input}
                        data-ph-mask="true"
                        data-testid="bill-name-name"
                        maxLength={BILL_NAME_MAX}
                        onChange={(e) => setName(e.target.value)}
                        value={name}
                     />
                  </label>
               ) : null}
               {who === 'other' ? (
                  <label className="flex flex-col gap-1 text-[14px] font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.wordsLabel}
                     <input
                        autoComplete="off"
                        className={input}
                        data-ph-mask="true"
                        data-testid="bill-name-words"
                        maxLength={BILL_NAME_MAX}
                        onChange={(e) => setWords(e.target.value)}
                        placeholder={copy.wordsExample}
                        value={words}
                     />
                  </label>
               ) : null}
               <button
                  className="min-h-[44px] self-end rounded-[12px] border-2 border-[#6b55f7] px-5 text-[15px] font-bold text-[#6b55f7] disabled:opacity-40 dark:text-[#b4a6ff]"
                  data-testid="bill-name-save"
                  disabled={busy || !billAnswerReady(whose, { who, name, words })}
                  onClick={() =>
                     who && void save({ who, ...(typed ? { name: name.trim() } : {}), ...(who === 'other' ? { words: words.trim() } : {}) })
                  }
                  type="button"
               >
                  {copy.save}
               </button>
            </>
         ) : null}
         {failed ? <p className="text-[14px] font-semibold text-[#c0392b]">{copy.failed}</p> : null}
      </div>
   );
}

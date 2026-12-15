import { Check, Loader2, Upload } from 'lucide-react';

import { ChoiceChips } from '@/components/aboutYou/moneyParts';
import type { RentHowControl } from '@/components/aboutYou/useRentHow';

import { Chips } from '@/app/screen/intake/IntakeInputs';
import { SEND_ACCEPT, SEND_COPY, SEND_MAX_TRIES } from '@/lib/evidence/cardSend';
import { RENT_HOW_COPY, type RentVia } from '@/lib/rentHow';

type Lang = 'en' | 'fil';
const OPTIONS = (['bank', 'cash'] as const).map((id) => ({ id, label: RENT_HOW_COPY[id] }));

/**
 * "How do you pay it?" under the rent amount (switch rent_how, default off): GCash or bank, or cash. Cash opens one row
 * to add a rent receipt or agreement. All optional: no button waits for it. `look` picks the chips of the screen it is
 * on ("Your money now", or sign-up), so it looks like the questions around it. Nothing shows until the server says the
 * switch is on (an older database has no such call: nothing shows). `rent` is the card's own useRentHow.
 */
export default function RentHow({ lang, look, rent }: { lang: Lang; look: 'card' | 'signup'; rent: RentHowControl }) {
   const { how, pick } = rent;
   if (!how.on) return null;
   return (
      <div className="flex flex-col gap-3" data-testid="rent-how">
         {look === 'signup' ? (
            <Chips label={RENT_HOW_COPY.ask} lang={lang} onChange={(id) => pick(id as RentVia)} options={OPTIONS} tall value={how.via} />
         ) : (
            <ChoiceChips
               label={RENT_HOW_COPY.ask[lang]}
               onPick={pick}
               options={OPTIONS.map((o) => ({ id: o.id, text: o.label[lang] }))}
               testId="money-rent-how"
               value={how.via}
            />
         )}
         {how.via === 'cash' ? <RentPaperRow lang={lang} rent={rent} /> : null}
      </div>
   );
}

/** One optional upload. A paper we can't read says so once, kindly; after 3 tries, or "I don't have one", the row goes. */
function RentPaperRow({ lang, rent }: { lang: Lang; rent: RentHowControl }) {
   const { stage, line, tries, used } = rent.paper;
   if (stage === 'gone') return null;
   const busy = stage === 'sending' || stage === 'reading';
   const open = stage !== 'done' && tries < SEND_MAX_TRIES;
   return (
      <div className={`flex flex-col ${used ? 'min-h-[88px]' : ''}`} data-testid="rent-paper">
         {/* Always here, so a screen reader hears the line that comes into it. */}
         <div role="status">
            {stage === 'done' ? (
               <p className="flex items-center gap-2 text-[15px] font-semibold text-[#2f8a4a]" data-testid="rent-paper-done">
                  <Check aria-hidden="true" size={18} strokeWidth={3} />
                  {RENT_HOW_COPY.got[lang]}
               </p>
            ) : line ? (
               <p className="pb-1 text-[14px] font-semibold leading-[19px] text-[#b4540a] dark:text-[#ffb067]">{line[lang]}</p>
            ) : null}
         </div>
         {open ? (
            <>
               <label
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#b9aef9] px-3 text-center text-[15px] font-bold text-[#6b55f7] focus-within:ring-2 focus-within:ring-[#6b55f7] focus-within:ring-offset-2 dark:border-[#4a3d80] dark:focus-within:ring-[#b9aef9] dark:focus-within:ring-offset-[#1b1526] ${
                     busy ? '' : 'cursor-pointer'
                  }`}
               >
                  {busy ? (
                     <>
                        <Loader2 aria-hidden="true" className="animate-spin" size={16} />
                        {(stage === 'sending' ? SEND_COPY.sending : SEND_COPY.reading)[lang]}
                     </>
                  ) : (
                     <>
                        <Upload aria-hidden="true" className="shrink-0" size={16} />
                        {RENT_HOW_COPY.add[lang]}
                     </>
                  )}
                  <input
                     accept={SEND_ACCEPT.rent}
                     className="sr-only"
                     data-testid="rent-paper-input"
                     disabled={busy}
                     onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) void rent.send(file);
                     }}
                     type="file"
                  />
               </label>
               {/* Hidden, not gone, while a file is on its way: the row keeps its height. */}
               <button
                  className={`min-h-[44px] self-center px-3 text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc] ${
                     busy ? 'invisible' : ''
                  }`}
                  data-testid="rent-paper-none"
                  disabled={busy}
                  onClick={rent.none}
                  type="button"
               >
                  {RENT_HOW_COPY.none[lang]}
               </button>
            </>
         ) : null}
      </div>
   );
}

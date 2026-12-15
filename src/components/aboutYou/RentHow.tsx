import { type ChangeEvent, useEffect, useRef, useState } from 'react';

import { Check, Loader2, Upload } from 'lucide-react';

import { ChoiceChips } from '@/components/aboutYou/moneyParts';

import { Chips } from '@/app/screen/intake/IntakeInputs';
import { readSendFile, SEND_ACCEPT, SEND_COPY, SEND_MAX_TRIES, type SendReply, uploadSendFile } from '@/lib/evidence/cardSend';
import { fetchRentHow, RENT_HOW_COPY, type RentHowState, type RentVia, saveRentHow } from '@/lib/rentHow';

type Lang = 'en' | 'fil';
const OPTIONS = (['bank', 'cash'] as const).map((id) => ({ id, label: RENT_HOW_COPY[id] }));

/**
 * "How do you pay it?" under the rent amount (switch rent_how, default off): GCash or bank, or cash. Cash opens one row
 * to add a rent receipt or agreement. All optional: no button waits for it. `look` picks the chips of the screen it is
 * on ("Your money now", or sign-up), so it looks like the questions around it. Nothing shows until the server says the
 * switch is on (an older database has no such call: nothing shows).
 */
export default function RentHow({ lang, look }: { lang: Lang; look: 'card' | 'signup' }) {
   const [how, setHow] = useState<RentHowState | null>(null);
   const tapped = useRef(false);
   useEffect(() => {
      let live = true;
      void fetchRentHow().then((h) => {
         if (live && !tapped.current) setHow(h);
      });
      return () => {
         live = false;
      };
   }, []);
   if (!how?.on) return null;
   const pick = (via: RentVia) => {
      tapped.current = true;
      if (via === how.via) return;
      setHow({ ...how, via });
      void saveRentHow(via);
   };
   return (
      <div className="flex flex-col gap-3" data-testid="rent-how">
         {look === 'signup' ? (
            <Chips label={RENT_HOW_COPY.ask} lang={lang} onChange={(id) => pick(id as RentVia)} options={OPTIONS} value={how.via} />
         ) : (
            <ChoiceChips
               label={RENT_HOW_COPY.ask[lang]}
               onPick={pick}
               options={OPTIONS.map((o) => ({ id: o.id, text: o.label[lang] }))}
               testId="money-rent-how"
               value={how.via}
            />
         )}
         {how.via === 'cash' ? <RentPaperRow lang={lang} sent={how.paper} /> : null}
      </div>
   );
}

/** One optional upload. A paper we can't read says so once, kindly; after 3 tries, or "I don't have one", the row goes. */
function RentPaperRow({ lang, sent }: { lang: Lang; sent: boolean }) {
   const [stage, setStage] = useState<'ready' | 'sending' | 'reading' | 'done' | 'gone'>(sent ? 'done' : 'ready');
   const [line, setLine] = useState<string | null>(null);
   const [tries, setTries] = useState(0);
   const live = useRef(true);
   useEffect(() => {
      live.current = true;
      return () => {
         live.current = false;
      };
   }, []);

   const pick = async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setLine(null);
      setStage('sending');
      const path = await uploadSendFile('rent', file);
      if (!path) {
         if (!live.current) return;
         setLine(RENT_HOW_COPY.failed[lang]);
         return setStage('ready');
      }
      // They may have gone on to the next question by now: the file is there, so it is read all the same.
      if (live.current) setStage('reading');
      const reply: SendReply = await readSendFile('rent', path);
      if (!live.current) return;
      if (reply.readable) return setStage('done');
      const tried = reply.reason === 'limit' ? SEND_MAX_TRIES : tries + 1;
      setTries(tried);
      // The last try never asks for one more. A read that broke on our side is not a bad photo.
      if (reply.reason === 'limit') setLine(SEND_COPY.limit[lang]);
      else if (tried >= SEND_MAX_TRIES) setLine(RENT_HOW_COPY.okay[lang]);
      else setLine((reply.reason === 'unreadable' || reply.reason === 'not_rent' ? SEND_COPY.retry.rent : RENT_HOW_COPY.failed)[lang]);
      setStage('ready');
   };

   if (stage === 'gone') return null;
   if (stage === 'done')
      return (
         <p className="flex items-center gap-2 text-[15px] font-semibold text-[#2f8a4a]" data-testid="rent-paper-done">
            <Check aria-hidden="true" size={18} strokeWidth={3} />
            {RENT_HOW_COPY.got[lang]}
         </p>
      );
   const busy = stage === 'sending' || stage === 'reading';
   const spent = tries >= SEND_MAX_TRIES;
   return (
      <div className="flex flex-col gap-1" data-testid="rent-paper">
         {line ? (
            <p className="text-[14px] font-semibold leading-[19px] text-[#b4540a] dark:text-[#ffb067]" role="status">
               {line}
            </p>
         ) : null}
         {spent ? null : (
            <>
               <label
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#b9aef9] px-3 text-center text-[15px] font-bold text-[#6b55f7] dark:border-[#4a3d80] ${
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
                     onChange={(event) => void pick(event)}
                     type="file"
                  />
               </label>
               {busy ? null : (
                  <button
                     className="min-h-[36px] self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
                     data-testid="rent-paper-none"
                     onClick={() => setStage('gone')}
                     type="button"
                  >
                     {RENT_HOW_COPY.none[lang]}
                  </button>
               )}
            </>
         )}
      </div>
   );
}

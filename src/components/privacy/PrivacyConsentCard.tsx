import { useId, useState } from 'react';

import { FileCheck2, Lock, ShieldCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { useLocalization } from '@/i18n/LocalizationProvider';
import { acceptConsent, type ConsentWhere } from '@/lib/privacyConsent';
import { CONNECT_HIPPOS, GhostButton } from '@/views/dashboard/components/connectKit';

// The data privacy consent card (team request 2026-12-01), shown once before the first question of an application
// (and once before an existing account's next data step). ONE tick box, not pre-ticked; the purple button stays off
// until it is ticked; nothing red. The tick is recorded with method 'tick' (privacy_consent_accept). Filipino is a
// DRAFT for the native check. Never: wallet, tier, score, rejected.

export const PRIVACY_COPY = {
   en: {
      title: 'Your data stays safe with us',
      lines: [
         'We ask for your ID, proof of income, your last 30 days of bank or e-wallet history, and short videos.',
         'We use them only to check your loan and keep your account safe.',
         'We never sell your data. You can ask us to delete it anytime.'
      ],
      tickBefore: 'I agree to Moodeng Credit processing my data and personal information as described in the ',
      tickLink: 'Privacy Notice',
      tickAfter: '.',
      start: 'Let’s start',
      hint: 'Tick the box to continue',
      full: 'Read the full privacy notice',
      notNow: 'Not now',
      failed: 'Couldn’t save. Try again.'
   },
   fil: {
      title: 'Ligtas sa amin ang data mo',
      lines: [
         'Hihingin namin ang ID mo, proof of income, ang bank o e-wallet history mo sa huling 30 araw, at maiikling video.',
         'Gagamitin lang namin ang mga ito para i-check ang loan mo at panatilihing ligtas ang account mo.',
         'Hindi namin ibinebenta ang data mo. Puwede mong ipabura ito anumang oras.'
      ],
      tickBefore: 'Pumapayag akong iproseso ng Moodeng Credit ang data at personal na impormasyon ko ayon sa ',
      tickLink: 'Privacy Notice',
      tickAfter: '.',
      start: 'Simulan na natin',
      hint: 'I-tick ang box para magpatuloy',
      full: 'Basahin ang buong privacy notice',
      notNow: 'Hindi muna',
      failed: 'Hindi na-save. Subukan ulit.'
   }
} as const;

const ICONS = [FileCheck2, ShieldCheck, Lock];
export const PRIVACY_PATH = '/privacy';

export default function PrivacyConsentCard({
   version,
   where,
   onDone,
   onNotNow,
   embedded = false,
   accept = acceptConsent
}: {
   version: string;
   where: ConsentWhere;
   onDone: () => void;
   /** "Not now" leaves the flow (default: the home page). */
   onNotNow?: () => void;
   /** Inside a sheet (the loan request): no page frame around it. */
   embedded?: boolean;
   accept?: typeof acceptConsent;
}) {
   const { locale } = useLocalization();
   const lang = locale === 'fil' ? 'fil' : 'en';
   const copy = PRIVACY_COPY[lang];
   const navigate = useNavigate();
   const boxId = useId();
   const [ticked, setTicked] = useState(false);
   const [hint, setHint] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failedOnce, setFailedOnce] = useState(false);
   const [error, setError] = useState(false);

   const start = async () => {
      if (!ticked) {
         setHint(true);
         return;
      }
      if (busy) return;
      setBusy(true);
      setError(false);
      const r = await accept(version, where, lang);
      setBusy(false);
      // One retry shown; a second failure lets them go on (they ticked; the card asks again next time).
      if (!r.ok && !failedOnce) {
         setFailedOnce(true);
         setError(true);
         return;
      }
      onDone();
   };

   const card = (
      <div
         className="flex flex-col gap-3 overflow-hidden rounded-[20px] bg-white px-5 pb-4 pt-5 dark:bg-dv2-card"
         data-testid="privacy-consent"
      >
         {/* The painted scene, compact so the whole card fits a 320×568 phone: Moodeng waving, the title beside it. */}
         <div className="-mx-5 -mt-5 flex items-end gap-2 bg-gradient-to-b from-[#f3ecff] via-[#faf7ff] to-white px-4 pb-1 pt-3 dark:from-[#211735] dark:via-[#171024] dark:to-[#100d17]">
            <img
               alt=""
               aria-hidden="true"
               className="h-[84px] w-[72px] shrink-0 select-none object-contain drop-shadow-[0_6px_10px_rgba(89,77,101,0.18)]"
               draggable={false}
               src={CONNECT_HIPPOS.hello}
            />
            <h1 className="mb-3 min-w-0 flex-1 text-[22px] font-black leading-[26px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.title}</h1>
         </div>
         <ul className="-mt-1 flex flex-col gap-2">
            {copy.lines.map((line, i) => {
               const Icon = ICONS[i];
               return (
                  <li key={line} className="flex items-start gap-2.5 text-[14px] leading-[19px] text-[#45556c] dark:text-[#cbbfdc]">
                     <Icon aria-hidden="true" className="mt-[1px] size-[18px] shrink-0 text-[#6b55f7]" />
                     <span>{line}</span>
                  </li>
               );
            })}
         </ul>
         <label
            htmlFor={boxId}
            className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[14px] border-2 px-3 py-2 ${
               ticked
                  ? 'border-[#6b55f7] bg-[#f3ecff] dark:bg-[#2a1740]'
                  : 'border-[#e2dcee] bg-white dark:border-[#3a2d4f] dark:bg-[#1b1526]'
            }`}
            data-testid="privacy-tick-row"
         >
            <input
               id={boxId}
               type="checkbox"
               checked={ticked}
               onChange={(event) => {
                  setTicked(event.target.checked);
                  if (event.target.checked) setHint(false);
               }}
               className="mt-0.5 size-6 shrink-0 cursor-pointer accent-[#6b55f7]"
               data-testid="privacy-tick"
            />
            <span className="text-[14px] font-semibold leading-[18px] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {copy.tickBefore}
               <Link
                  to={PRIVACY_PATH}
                  target="_blank"
                  className="text-[#6b55f7] underline underline-offset-2"
                  onClick={(event) => event.stopPropagation()}
               >
                  {copy.tickLink}
               </Link>
               {copy.tickAfter}
            </span>
         </label>
         <div className="flex flex-col gap-1">
            <button
               type="button"
               aria-disabled={!ticked || busy}
               onClick={() => void start()}
               data-testid="privacy-start"
               className={`min-h-[54px] w-full rounded-[16px] px-5 text-[17px] font-bold tracking-[0.01em] transition duration-100 ease-out ${
                  ticked
                     ? 'bg-[#6b55f7] text-white shadow-[0_4px_0_#4a35c9] hover:brightness-110 active:translate-y-[4px] active:shadow-none'
                     : 'cursor-not-allowed bg-[#e8e3ef] text-[#a99fb6] shadow-[0_4px_0_#d6cfe0] dark:bg-[#2a2235] dark:text-[#6f6280] dark:shadow-[0_4px_0_#1c1626]'
               }`}
            >
               {copy.start}
            </button>
            <p
               className={`text-center text-[14px] font-semibold leading-[18px] text-[#6b55f7] ${(hint && !ticked) || error ? 'pt-1' : 'sr-only'}`}
               role="status"
               aria-live="polite"
               data-testid="privacy-hint"
            >
               {hint && !ticked ? copy.hint : error ? copy.failed : ''}
            </p>
            <div className="flex items-center justify-between gap-2">
               <Link
                  to={PRIVACY_PATH}
                  className="flex min-h-[44px] items-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2"
                  data-testid="privacy-full"
               >
                  {copy.full}
               </Link>
               <GhostButton
                  className="!w-auto shrink-0 whitespace-nowrap px-2"
                  onClick={() => (onNotNow ? onNotNow() : navigate('/'))}
                  data-testid="privacy-not-now"
               >
                  {copy.notNow}
               </GhostButton>
            </div>
         </div>
      </div>
   );

   if (embedded) return <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-4">{card}</div>;
   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-2 px-3 pb-2 pt-2">
            <div className="flex items-center justify-center gap-2 [@media(max-height:640px)]:hidden">
               <img alt="" className="size-7 rounded-full object-contain" src="/moodenglogo.webp" />
               <span className="text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">Moodeng Credit</span>
            </div>
            {card}
         </div>
      </div>
   );
}

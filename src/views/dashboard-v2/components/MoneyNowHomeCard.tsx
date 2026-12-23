import { useEffect, useState } from 'react';

import posthog from 'posthog-js';

import MoneyNowStep from '@/components/aboutYou/MoneyNowStep';

import { type CheckinAnswers, homeCheckinCard } from '@/lib/loanCheckin';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectKit';

// "A few questions about your money" (GAPS2.md part B, switch returning_card_home, default off): the dashboard card
// for approved borrowers who never answered "Your money now". "Answer now" opens the same MoneyNowStep as the loan
// form, saved through save_loan_checkin, so the form does not ask again. "Later" hides it for 3 days; after the 3rd
// "Later" it stops (on this phone, like the income card's "Later"). Never over a due or late loan (the dashboard
// puts it under them), never while the account is locked to /repay. No promise of approval or a bigger limit, and
// nothing is ever sent anywhere: no push, Messenger, text or email.

export const MONEY_CARD_COPY: Record<DashboardV2Language, { title: string; body: string; button: string; later: string; thanks: string }> =
   {
      en: {
         title: 'A few questions about your money',
         body: 'Takes 2 minutes. It saves time on your next request.',
         button: 'Answer now',
         later: 'Later',
         thanks: 'Thanks, saved.'
      },
      // FIL: native check
      fil: {
         title: 'Ilang tanong tungkol sa pera mo',
         body: '2 minuto lang. Mas mabilis ang susunod mong request.',
         button: 'Sagutin na',
         later: 'Mamaya na',
         thanks: 'Salamat, na-save na.'
      }
   };

export const MONEY_CARD_SNOOZE_MS = 3 * 86_400_000;
export const MONEY_CARD_MAX_LATER = 3;

type Later = { n: number; at: number };
const laterKey = (userId: string) => `md_money_card_later:${userId}`;
const laterThisSession = new Map<string, Later>();

/** Their "Later" taps on this phone: how many, and the last one (ms). */
export const readMoneyCardLater = (userId: string): Later => {
   const inSession = laterThisSession.get(userId);
   if (inSession) return inSession;
   try {
      const raw = JSON.parse(window.localStorage.getItem(laterKey(userId)) ?? 'null') as Partial<Later> | null;
      const n = Number(raw?.n);
      const at = Number(raw?.at);
      return { n: Number.isInteger(n) && n > 0 ? n : 0, at: Number.isFinite(at) && at > 0 ? at : 0 };
   } catch {
      return { n: 0, at: 0 };
   }
};

export const writeMoneyCardLater = (userId: string, now: number = Date.now()): Later => {
   const next = { n: readMoneyCardLater(userId).n + 1, at: now };
   laterThisSession.set(userId, next);
   try {
      window.localStorage.setItem(laterKey(userId), JSON.stringify(next));
   } catch {
      // Storage blocked: the session map still keeps it closed for this visit.
   }
   return next;
};

/** Pure: hidden by "Later"? 3 days after each tap; for good after the 3rd. */
export const moneyCardSnoozed = (later: Later, now: number = Date.now()) =>
   later.n >= MONEY_CARD_MAX_LATER || (later.n > 0 && now - later.at < MONEY_CARD_SNOOZE_MS);

const track = (action: 'shown' | 'open' | 'later' | 'saved' | 'closed') => {
   try {
      posthog.capture('money_card_home', { action });
   } catch {
      // Analytics must never block the card.
   }
};

/** The card itself, no data: also what the DEV preview renders. */
export function MoneyNowHomeCardView({
   language,
   onAnswer,
   onLater,
   thanks = false
}: {
   language: DashboardV2Language;
   onAnswer: () => void;
   onLater: () => void;
   thanks?: boolean;
}) {
   const copy = MONEY_CARD_COPY[language] ?? MONEY_CARD_COPY.en;
   return (
      <section
         aria-label={copy.title}
         className="mx-5 flex items-center gap-3 rounded-[20px] bg-white px-4 py-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card"
         data-testid="money-card-home"
      >
         <img
            alt=""
            aria-hidden="true"
            className="h-[72px] w-[62px] shrink-0 select-none object-contain"
            draggable={false}
            src={CONNECT_HIPPOS.hello}
         />
         {thanks ? (
            <p className="flex-1 text-[17px] font-semibold text-[#040033] dark:text-[#F0EAFF]" role="status">
               {copy.thanks}
            </p>
         ) : (
            <div className="flex min-w-0 flex-1 flex-col gap-2">
               <div>
                  <p className="text-[17px] font-semibold leading-[22px] text-[#040033] dark:text-[#F0EAFF]">{copy.title}</p>
                  <p className="mt-0.5 text-[14px] text-[#70617F] dark:text-[#A89BB8]">{copy.body}</p>
               </div>
               <div className="flex items-center gap-2">
                  <button
                     className="flex min-h-[44px] flex-1 items-center justify-center rounded-2xl bg-[#6b55f7] px-4 py-1 text-center leading-tight text-[15px] font-semibold text-white transition-transform duration-150 active:scale-[0.96]"
                     onClick={onAnswer}
                     type="button"
                  >
                     {copy.button}
                  </button>
                  <button
                     className="min-h-[44px] shrink-0 px-2 text-[15px] font-semibold text-[#8a7c9c] dark:text-[#a99cbb]"
                     onClick={onLater}
                     type="button"
                  >
                     {copy.later}
                  </button>
               </div>
            </div>
         )}
      </section>
   );
}

/**
 * The live card. `locked`: an open loan past its due day (the app sends them to /repay): nothing shows. `preview`:
 * the DEV preview's sample (no server, never saves to an account).
 */
export default function MoneyNowHomeCard({
   userId,
   language,
   locked,
   preview
}: {
   userId: string;
   language: DashboardV2Language;
   locked: boolean;
   preview?: { known: Partial<CheckinAnswers> };
}) {
   const [state, setState] = useState<{ show: boolean; known: Partial<CheckinAnswers> } | null>(
      preview ? { show: true, known: preview.known } : null
   );
   const [hidden, setHidden] = useState(() => !preview && moneyCardSnoozed(readMoneyCardLater(userId)));
   const [open, setOpen] = useState(false);
   const [saved, setSaved] = useState(false);
   const ask = !preview && !locked && !hidden && Boolean(userId);

   useEffect(() => {
      if (!ask) return;
      let live = true;
      void homeCheckinCard().then((s) => {
         if (live) setState(s);
      });
      return () => {
         live = false;
      };
   }, [ask]);

   // "Thanks, saved." for a moment, then the card is gone.
   useEffect(() => {
      if (!saved) return;
      const t = window.setTimeout(() => setHidden(true), 4000);
      return () => window.clearTimeout(t);
   }, [saved]);

   const show = !locked && !hidden && (saved || Boolean(state?.show));
   useEffect(() => {
      if (show && !saved) track('shown');
   }, [show, saved]);

   if (!show) return null;
   return (
      <>
         <MoneyNowHomeCardView
            language={language}
            onAnswer={() => {
               track('open');
               setOpen(true);
            }}
            onLater={() => {
               if (!preview) writeMoneyCardLater(userId);
               setHidden(true);
               track('later');
            }}
            thanks={saved}
         />
         {open && state ? (
            <MoneyNowStep
               known={state.known}
               mode="full"
               onClose={() => {
                  track('closed');
                  setOpen(false);
               }}
               onDone={(ok) => {
                  setOpen(false);
                  if (ok) {
                     track('saved');
                     setSaved(true);
                  }
               }}
            />
         ) : null}
      </>
   );
}

import { useEffect, useState } from 'react';

import posthog from 'posthog-js';
import { Link } from 'react-router-dom';

import { useIncomeAsk } from '@/hooks/useIncomeAsk';

import { INCOME_ASK_COPY, type IncomeAskLanguage, writeIncomeAskLater } from '@/lib/incomeAsk';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectKit';

// "Show your income to grow your limit" (2026-11-28): the light, dismissible invitation on the dashboard
// for a borrower whose ceiling rests on their sign-up answer alone (who: @/lib/incomeAsk). One line, one
// purple button to /documents, a quiet "Later" that hides it for a week. Never mentions anyone else's rules.

const track = (event: string) => {
   try {
      posthog.capture(event, { place: 'dashboard' });
   } catch {
      // Analytics unavailable: the card still works.
   }
};

/** The card itself, no data: also what the DEV preview renders. */
export function ShowIncomeCardView({ language, onGo, onLater }: { language: IncomeAskLanguage; onGo?: () => void; onLater: () => void }) {
   const copy = INCOME_ASK_COPY[language] ?? INCOME_ASK_COPY.en;
   return (
      <section
         className="mx-5 flex flex-col gap-2 rounded-[20px] bg-white px-4 py-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card"
         aria-label={copy.cardTitle}
         data-testid="show-income-card"
      >
         <div className="flex items-center gap-3">
            <img
               alt=""
               aria-hidden="true"
               className="h-[72px] w-[62px] shrink-0 select-none object-contain"
               draggable={false}
               src={CONNECT_HIPPOS.hello}
            />
            <div className="min-w-0 flex-1">
               <p className="text-[17px] font-semibold leading-[22px] text-[#040033] dark:text-[#F0EAFF]">{copy.cardTitle}</p>
               <p className="mt-0.5 text-[14px] text-[#70617F] dark:text-[#A89BB8]">{copy.cardBody}</p>
            </div>
         </div>
         {/* Under the picture too, the whole card wide: beside it the button's words were cut off on small phones. */}
         <div className="flex items-center gap-2">
            <Link
               to="/documents?again=1"
               onClick={onGo}
               className="flex min-h-[44px] flex-1 items-center justify-center rounded-2xl bg-[#6b55f7] px-3 py-1 text-center leading-tight text-[15px] font-semibold text-white transition-transform duration-150 active:scale-[0.96]"
            >
               {copy.cardButton}
            </Link>
            <button
               type="button"
               onClick={onLater}
               className="min-h-[44px] shrink-0 px-2 text-[15px] font-semibold text-[#8a7c9c] dark:text-[#a99cbb]"
            >
               {copy.cardLater}
            </button>
         </div>
      </section>
   );
}

export default function ShowIncomeCard({
   userId,
   language,
   verified,
   joinedAt,
   hasOpenOverdueLoan
}: {
   userId: string;
   language: IncomeAskLanguage;
   verified: boolean;
   joinedAt?: string | number | Date | null;
   hasOpenOverdueLoan: boolean;
}) {
   const [hidden, setHidden] = useState(false);
   const ask = useIncomeAsk({ enabled: true, userId, verified, joinedAt, hasOpenOverdueLoan, locale: language });
   const show = ask.dashboard && !hidden;

   useEffect(() => {
      if (show) track('income_ask_shown');
   }, [show]);

   if (!show) return null;
   return (
      <ShowIncomeCardView
         language={language}
         onGo={() => track('income_ask_tap')}
         onLater={() => {
            writeIncomeAskLater(userId);
            setHidden(true);
            track('income_ask_later');
         }}
      />
   );
}

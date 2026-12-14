import { Fragment, type ReactNode, useEffect } from 'react';

import posthog from 'posthog-js';

import { useWhoIsThis } from '@/hooks/useWhoIsThis';

import { nextAsk, WHO_COPY, type WhoAnswer, type WhoAsk, type WhoLanguage, whoOptions, whoQuestion } from '@/lib/moneyGoes/whoIsThis';

// "Who is this?" (switch money_goes_ask, off by default). Off = the server answers "off" and this renders nothing.
// On = one card, one question about one recipient on their own money history, answered with one tap. After the
// last one, a short thank-you until they leave. No meter, count or bar.

const track = (event: string, props?: Record<string, unknown>) => {
   try {
      posthog.capture(event, { place: 'dashboard', ...props });
   } catch {
      // Analytics unavailable: the card still works.
   }
};

/** "You sent **₱6,500** to …" → the starred words bold. */
const bold = (text: string): ReactNode =>
   text
      .split('**')
      .map((part, i) => ({ part, strong: i % 2 === 1, at: i }))
      .filter((x) => x.part)
      .map(({ part, strong, at }) => (strong ? <strong key={at}>{part}</strong> : <Fragment key={at}>{part}</Fragment>));

/** The card itself, no data: also what a local preview renders. */
export function WhoIsThisView({
   ask,
   thanks,
   language,
   onAnswer,
   onNotNow
}: {
   ask: WhoAsk | null;
   /** Show the thank-you (they answered at least one this visit and nothing is left). */
   thanks: boolean;
   language: WhoLanguage;
   onAnswer: (ask: WhoAsk, answer: WhoAnswer) => void;
   onNotNow: (ask: WhoAsk) => void;
}) {
   if (!ask && !thanks) return null;
   return (
      <section className="mx-5 flex flex-col gap-3" aria-label={WHO_COPY.section[language]} data-testid="who-is-this">
         <div className="rounded-[20px] bg-white px-4 pb-3 pt-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card">
            <div className="flex items-center gap-3">
               <img
                  alt=""
                  aria-hidden="true"
                  className="h-[72px] w-[62px] shrink-0 select-none object-contain"
                  draggable={false}
                  src={ask ? '/intake-interview/h-listen.webp' : '/intake-interview/h-thanks.webp'}
               />
               <div className="min-w-0 flex-1">
                  {ask ? (
                     <>
                        <p
                           className="text-[17px] font-semibold leading-[22px] text-[#040033] dark:text-[#F0EAFF]"
                           data-testid="who-question"
                        >
                           {bold(whoQuestion(ask, language))}
                        </p>
                        <p className="mt-1 text-[14px] leading-[19px] text-[#70617F] dark:text-[#A89BB8]">{WHO_COPY.why[language]}</p>
                     </>
                  ) : (
                     <p className="text-[17px] font-semibold leading-[22px] text-[#040033] dark:text-[#F0EAFF]" data-testid="who-thanks">
                        {WHO_COPY.thanks[language]}
                     </p>
                  )}
               </div>
            </div>
            {ask ? (
               <>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                     {whoOptions(ask.kind, language).map((o, i, all) => (
                        <button
                           key={o.id}
                           type="button"
                           data-answer={o.id}
                           onClick={() => onAnswer(ask, o.id)}
                           className={`min-h-11 rounded-2xl bg-[#f3ecff] px-3 py-2 text-[15px] font-semibold text-[#4a35c9] transition-transform duration-150 active:scale-[0.97] dark:bg-[#2a2140] dark:text-[#c9bcff] ${
                              all.length % 2 === 1 && i === all.length - 1 ? 'col-span-2' : ''
                           }`}
                        >
                           {o.label}
                        </button>
                     ))}
                  </div>
                  <p className="mt-2.5 text-center text-[12.5px] font-semibold leading-[17px] text-[#70617F] dark:text-[#A89BB8]">
                     <span aria-hidden="true">🔒 </span>
                     {WHO_COPY.lock[language]}
                  </p>
                  <div className="mt-1 flex items-center justify-center">
                     <button
                        type="button"
                        onClick={() => onNotNow(ask)}
                        className="h-9 text-[13px] font-semibold text-[#8a7c9c] dark:text-[#a99cbb]"
                     >
                        {WHO_COPY.notNow[language]}
                     </button>
                  </div>
               </>
            ) : null}
         </div>
      </section>
   );
}

/** The dashboard's "Who is this?" card. Nothing until the server says the switch is on and there is a question. */
export default function WhoIsThisCard({ userId, language }: { userId: string; language: WhoLanguage }) {
   const { facts, gone, answered, answer } = useWhoIsThis(userId);
   const ask = facts ? nextAsk(facts, gone) : null;
   const askKey = ask?.key ?? null;
   useEffect(() => {
      if (askKey) track('who_is_this_shown');
   }, [askKey]);
   if (!facts?.on) return null;
   const thanks = ask === null ? answered > 0 : false;
   return (
      <WhoIsThisView
         ask={ask}
         thanks={thanks}
         language={language}
         onAnswer={(a, value) => {
            answer(a.key, value);
            track('who_is_this_answer', { kind: a.kind, answer: value });
         }}
         onNotNow={(a) => {
            answer(a.key, 'not_now');
            track('who_is_this_not_now', { kind: a.kind });
         }}
      />
   );
}

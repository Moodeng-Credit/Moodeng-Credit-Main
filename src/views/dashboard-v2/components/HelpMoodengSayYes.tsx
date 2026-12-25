import { Fragment, type ReactNode, Suspense, useEffect, useMemo, useState } from 'react';

import posthog from 'posthog-js';
import { Link } from 'react-router-dom';

import { useEvidenceSwitches } from '@/hooks/useEvidenceSwitches';
import { useHelpCards } from '@/hooks/useHelpCards';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import {
   gotItIn,
   HELP_COPY,
   type HelpCardId,
   type HelpLanguage,
   type HelpSendCard,
   type HelpView,
   type OpenHelpCard,
   openHelpCards
} from '@/lib/evidence/helpCards';
import { lazyPage } from '@/lib/lazyPage';
import { homeLocale } from '@/views/dashboard-v2/homeCopy';

// The bill / GScore send sheet: fetched only when one of those buttons is tapped (never with the switch off).
const HelpSendSheet = lazyPage(() => import('@/views/dashboard-v2/components/HelpSendSheet'));

// "Help Moodeng say yes" (evidence spec phase 4, switch evidence_dashboard; default off). Off = this renders nothing
// and asks the server nothing: the dashboard is exactly as before. On = at most two cards, each naming one exact thing
// to send, with why it helps them, who sees it, a "Why?" sheet and a quiet "Not now" (7 days). No meter, count or bar.

const track = (event: string, card?: HelpCardId) => {
   try {
      posthog.capture(event, { place: 'dashboard', ...(card ? { card } : {}) });
   } catch {
      // Analytics unavailable: the cards still work.
   }
};

/** "Send your **GCash history**" → the starred words bold. */
const bold = (text: string): ReactNode => {
   if (!text.includes('**')) return text;
   const parts = text
      .split('**')
      .map((part, i) => ({ part, strong: i % 2 === 1 }))
      .filter((x) => x.part);
   return parts.map(({ part, strong }) =>
      strong ? <strong key={`b:${part}`}>{part}</strong> : <Fragment key={`t:${part}`}>{part}</Fragment>
   );
};

const purple =
   'flex h-12 w-full items-center justify-center rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97]';
const quietLink = 'text-[13px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#a99cff]';

/** The card's purple button: a link to the place that takes it, or (bill, GScore) a button that opens the send sheet. */
function CardAction({
   card,
   className,
   onGo,
   onSend
}: {
   card: OpenHelpCard;
   className: string;
   onGo: () => void;
   onSend?: (send: HelpSendCard) => void;
}) {
   if (card.to) {
      return (
         <Link to={card.to} onClick={onGo} className={className}>
            {card.button}
         </Link>
      );
   }
   const send = card.send;
   return (
      <button
         type="button"
         className={className}
         onClick={() => {
            onGo();
            if (send) onSend?.(send);
         }}
      >
         {card.button}
      </button>
   );
}

function WhySheet({
   card,
   language,
   onClose,
   onGo,
   onSend
}: {
   card: OpenHelpCard;
   language: HelpLanguage;
   onClose: () => void;
   onGo: () => void;
   onSend?: (send: HelpSendCard) => void;
}) {
   return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1b1430]/40" onClick={onClose} data-testid="help-why-sheet">
         <div
            role="dialog"
            aria-modal="true"
            aria-label={HELP_COPY.sheetTitle[language]}
            className="w-full max-w-[440px] rounded-t-[24px] bg-white px-5 pb-8 pt-5 shadow-[0_-6px_30px_rgba(59,47,74,0.18)] dark:bg-dv2-card"
            onClick={(e) => e.stopPropagation()}
         >
            <p className="text-[18px] font-bold text-[#040033] dark:text-[#F0EAFF]">{HELP_COPY.sheetTitle[language]}</p>
            <ul className="mt-3 flex flex-col gap-2">
               {card.sheet.map((line) => (
                  <li key={line} className="flex gap-2.5 text-[15px] font-medium leading-[21px] text-[#3b2f4a] dark:text-[#D9CFF0]">
                     <span aria-hidden="true" className="w-4 shrink-0 text-center text-[#6b55f7]">
                        •
                     </span>
                     {line}
                  </li>
               ))}
            </ul>
            <CardAction card={card} className={`${purple} mt-5`} onGo={onGo} onSend={onSend} />
            <button
               type="button"
               onClick={onClose}
               className="mt-2 h-11 w-full rounded-2xl bg-[#f3ecff] text-[15px] font-semibold text-[#4a35c9] dark:bg-[#2a2140] dark:text-[#c9bcff]"
            >
               {HELP_COPY.close[language]}
            </button>
         </div>
      </div>
   );
}

function HelpCard({
   card,
   language,
   onGo,
   onWhy,
   onNotNow,
   onSend
}: {
   card: OpenHelpCard;
   language: HelpLanguage;
   onGo: () => void;
   onWhy: () => void;
   onNotNow: () => void;
   onSend?: (send: HelpSendCard) => void;
}) {
   return (
      <div
         className="rounded-[20px] bg-white px-4 pb-3 pt-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card"
         data-testid={`help-card-${card.id}`}
      >
         <div className="flex items-center gap-3">
            <img
               alt=""
               aria-hidden="true"
               className="h-[72px] w-[62px] shrink-0 select-none object-contain"
               draggable={false}
               src={card.hippo}
            />
            <div className="min-w-0 flex-1">
               <p className="text-[17px] font-semibold leading-[22px] text-[#040033] dark:text-[#F0EAFF]">{bold(card.title)}</p>
               <p className="mt-1 text-[14px] leading-[19px] text-[#70617F] dark:text-[#A89BB8]">{card.why}</p>
            </div>
         </div>
         <CardAction card={card} className={`${purple} mt-3`} onGo={onGo} onSend={onSend} />
         <p className="mt-2.5 text-center text-[12.5px] font-semibold leading-[17px] text-[#70617F] dark:text-[#A89BB8]">
            <span aria-hidden="true">🔒 </span>
            {HELP_COPY.lock[language]}
         </p>
         <div className="mt-1 flex items-center justify-center gap-5">
            <button type="button" onClick={onWhy} className={`${quietLink} h-9`}>
               {HELP_COPY.why[language]}
            </button>
            <button type="button" onClick={onNotNow} className="h-9 text-[13px] font-semibold text-[#8a7c9c] dark:text-[#a99cbb]">
               {HELP_COPY.notNow[language]}
            </button>
         </div>
      </div>
   );
}

const Tick = () => (
   <span
      aria-hidden="true"
      className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#e9e3ff] text-[12px] font-bold text-[#6b55f7] dark:bg-[#2a2140]"
   >
      ✓
   </span>
);

/** The section itself, no data: also what a local preview renders. `none` renders nothing. */
export function HelpMoodengSayYesView({
   view,
   language,
   onNotNow,
   onGo,
   onWhy,
   onSend
}: {
   view: HelpView;
   language: HelpLanguage;
   onNotNow: (card: HelpCardId) => void;
   onGo?: (card: HelpCardId) => void;
   onWhy?: (card: HelpCardId) => void;
   /** Bill / GScore: open the send sheet. */
   onSend?: (card: HelpSendCard) => void;
}) {
   const locale = homeLocale(language, useOptionalLocalization()?.locale);
   const [whyFor, setWhyFor] = useState<HelpCardId | null>(null);
   if (view.kind === 'none') return null;
   const sheetCard = view.kind === 'cards' ? (view.open.find((c) => c.id === whyFor) ?? null) : null;
   return (
      <section className="mx-5 flex flex-col gap-3" aria-label={HELP_COPY.section[language]} data-testid="help-moodeng-say-yes">
         <h2 className="text-[20px] font-bold leading-[26px] text-[#040033] dark:text-[#F0EAFF]">{HELP_COPY.section[language]}</h2>
         {view.kind === 'cards' ? (
            <>
               {view.open.map((card) => (
                  <HelpCard
                     key={card.id}
                     card={card}
                     language={language}
                     onGo={() => onGo?.(card.id)}
                     onWhy={() => {
                        setWhyFor(card.id);
                        onWhy?.(card.id);
                     }}
                     onNotNow={() => onNotNow(card.id)}
                     onSend={onSend}
                  />
               ))}
               {view.done.map((row) => (
                  <div
                     key={row.id}
                     className="flex items-center gap-2.5 px-2 text-[14px] text-[#70617F] dark:text-[#A89BB8]"
                     data-testid={`help-done-${row.id}`}
                  >
                     <Tick />
                     <span className="flex-1">{row.label}</span>
                     <span className="text-[13px] font-semibold">{gotItIn(locale)}</span>
                  </div>
               ))}
            </>
         ) : (
            <div
               className="flex items-center gap-3 rounded-[20px] bg-white px-4 py-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card"
               data-testid="help-all-done"
            >
               <img
                  alt=""
                  aria-hidden="true"
                  className="h-[72px] w-[62px] shrink-0 select-none object-contain"
                  draggable={false}
                  src="/intake-interview/h-thanks.webp"
               />
               <div className="min-w-0 flex-1">
                  <p className="text-[17px] font-semibold leading-[22px] text-[#040033] dark:text-[#F0EAFF]">
                     {HELP_COPY.allDone[language]}
                  </p>
                  <ul className="mt-2 flex flex-col gap-1.5">
                     {view.checklist.map((row) => (
                        <li key={row.id} className="flex items-center gap-2 text-[14px] text-[#3b2f4a] dark:text-[#D9CFF0]">
                           <Tick />
                           {row.label}
                        </li>
                     ))}
                  </ul>
               </div>
            </div>
         )}
         {sheetCard ? (
            <WhySheet
               card={sheetCard}
               language={language}
               onClose={() => setWhyFor(null)}
               onGo={() => {
                  setWhyFor(null);
                  onGo?.(sheetCard.id);
               }}
               onSend={onSend}
            />
         ) : null}
      </section>
   );
}

/**
 * The dashboard's "Help Moodeng say yes". Renders nothing (and asks the server nothing) unless the
 * evidence_dashboard switch is on for them; then nothing until the answer lands, and nothing when nothing is open.
 */
export default function HelpMoodengSayYes({ userId, language }: { userId: string; language: HelpLanguage }) {
   const locale = homeLocale(language, useOptionalLocalization()?.locale);
   const switches = useEvidenceSwitches();
   const { facts, hiddenNow, doneNow, notNow, markDone, hideNow } = useHelpCards(userId, switches.dashboard);
   const view = useMemo<HelpView>(
      () => (facts ? openHelpCards({ facts, lang: language, locale, today: new Date(), hiddenNow, doneNow }) : { kind: 'none' }),
      [facts, hiddenNow, doneNow, language, locale]
   );
   // The send sheet open for this card (bill / GScore), with the card's own words kept while it is open.
   const [sending, setSending] = useState<OpenHelpCard | null>(null);
   const shownKey = view.kind === 'cards' ? view.open.map((c) => c.id).join(',') : view.kind;
   useEffect(() => {
      if (shownKey !== 'none') track('help_cards_shown');
   }, [shownKey]);

   if (!switches.dashboard) return null;
   const send = sending?.send ?? null;
   return (
      <>
         <HelpMoodengSayYesView
            view={view}
            language={language}
            onGo={(card) => track('help_card_tap', card)}
            onWhy={(card) => track('help_card_why', card)}
            onNotNow={(card) => {
               notNow(card);
               track('help_card_not_now', card);
            }}
            onSend={(card) => setSending(view.kind === 'cards' ? (view.open.find((c) => c.send === card) ?? null) : null)}
         />
         {sending && send ? (
            <Suspense fallback={null}>
               <HelpSendSheet
                  card={send}
                  title={bold(sending.title)}
                  hippo={sending.hippo}
                  button={sending.button}
                  language={language}
                  onClose={() => setSending(null)}
                  onDone={() => {
                     setSending(null);
                     markDone(send);
                  }}
                  onNotNow={() => {
                     setSending(null);
                     notNow(send);
                     track('help_card_not_now', send);
                  }}
                  onCall={() => {
                     setSending(null);
                     hideNow(send);
                  }}
                  onEvent={(event, props) => {
                     try {
                        posthog.capture(event, { place: 'dashboard', ...props });
                     } catch {
                        // Analytics unavailable: the sheet still works.
                     }
                  }}
               />
            </Suspense>
         ) : null}
      </>
   );
}

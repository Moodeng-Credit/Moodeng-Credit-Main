import { type MouseEvent, useEffect } from 'react';

import { Check, ChevronRight, Clock, FileText, MessageCircle } from 'lucide-react';

import CheckSteps from '@/components/CheckSteps';
import '@/components/nextStep.css';
import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { useMarkNextStepOnScreen } from '@/hooks/useNextStep';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { trackNextStepShown, trackNextStepTap } from '@/lib/analytics/nextStepEvents';
import { checkProgress } from '@/lib/checkProgress';
import { nextStepItemName, type NextStepLanguage, nextStepLocale, nextStepSince, nextStepWords } from '@/lib/nextStepCopy';
import { isCallStep, isPrivateNextStepLink, type NextStepCard as NextStepCardModel } from '@/lib/nextStepModel';
import { paperText } from '@/lib/papersStep';
import { REQUEST_COPY } from '@/lib/requestStatusCopy';
import { RequestHelp } from '@/views/dashboard/components/RequestStatusCard';

// "Your next step" (George, 2026-12-25): where they are, whose move it is, the named missing things, ONE gold button.
// On the home screen for every stage the "Your request" card does not already cover; the screen after the interview
// (WaitingCard) says the same words. States: @/lib/nextStepModel. Words: @/lib/nextStepCopy.

const MAX_NAMES = 3;
/** Their papers that are done or with us: a few, so the list stays short. */
const MAX_HAVE = 4;

/** PostHog: one `next_step_shown` each time the state on screen changes (not on every re-render). */
export function useNextStepShown(card: NextStepCardModel | null, where: string) {
   const step = card?.step;
   const stage = card?.stage;
   const whose = card?.whose;
   const slow = card?.slow;
   useEffect(() => {
      if (card) trackNextStepShown(card, where);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per state on screen
   }, [step, stage, whose, slow, where]);
}

/** The one gold button: a page of ours, or our Messenger chat. */
export function NextStepButton({ card, label, where }: { card: NextStepCardModel; label: string; where: string }) {
   const tapped = () => trackNextStepTap(card, where);
   if (card.link === 'messenger') {
      const chat = messengerSupportLinkProps(`next_step_${card.step}`);
      return (
         <a
            {...chat}
            className="ns-btn"
            data-testid="next-step-button"
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
               tapped();
               chat.onClick(event);
            }}
         >
            <MessageCircle aria-hidden="true" />
            {label}
         </a>
      );
   }
   const { link } = card;
   if (!link) return null;
   // A private address is opened on tap and is never in the page: Clarity records the href of every link.
   if (isPrivateNextStepLink(link)) {
      return (
         <button
            className="ns-btn"
            data-testid="next-step-button"
            onClick={() => {
               tapped();
               window.location.assign(link);
            }}
            type="button"
         >
            {label}
            <ChevronRight aria-hidden="true" />
         </button>
      );
   }
   return (
      <a className="ns-btn" data-testid="next-step-button" href={link} onClick={tapped}>
         {label}
         <ChevronRight aria-hidden="true" />
      </a>
   );
}

/** "Your turn" (gold) or "Our turn" (calm), and since when it has been with us. */
export function NextStepTurn({
   card,
   language,
   timeZone,
   className = ''
}: {
   card: NextStepCardModel;
   language: NextStepLanguage;
   timeZone?: string;
   className?: string;
}) {
   const locale = nextStepLocale(language, useOptionalLocalization()?.locale);
   const { turn } = nextStepWords(card, language, timeZone);
   const since = nextStepSince(card, locale, timeZone);
   if (!turn) return null;
   return (
      <p className={`ns-top ${className}`}>
         <span className={`rs-turn${card.turn === 'you' ? ' amber' : ''}`}>{turn}</span>
         {since ? <span className="ns-since">{since}</span> : null}
      </p>
   );
}

/** What is missing by name, then what we have or are checking. */
export function NextStepNames({ card, language }: { card: NextStepCardModel; language: NextStepLanguage }) {
   const locale = nextStepLocale(language, useOptionalLocalization()?.locale);
   const more = card.items.length - MAX_NAMES;
   if (!card.items.length && !card.have.length) return null;
   return (
      <ul className="rs-names">
         {card.items.slice(0, MAX_NAMES).map((item, i) => (
            <li key={`${i}:${item.label}`}>
               <FileText aria-hidden="true" />
               <span>
                  {nextStepItemName(item, language, locale)}
                  {/* What exactly to send. For "One more thing for our team" it is the only place that says it. */}
                  {item.hint ? <span className="ns-hint">{paperText(item.hint, language, locale)}</span> : null}
               </span>
            </li>
         ))}
         {more > 0 ? <li className="more">{REQUEST_COPY[language].more(more)}</li> : null}
         {card.have.slice(0, MAX_HAVE).map(({ label, state }) => (
            <li className={`ns-have ${state}`} key={`have:${label}`}>
               {state === 'done' ? <Check aria-hidden="true" /> : <Clock aria-hidden="true" />}
               <span>{paperText(label, language, locale)}</span>
               <span className={state === 'done' ? 'sr-only' : 'ns-state'}>{state === 'done' ? 'Done' : 'Being checked'}</span>
            </li>
         ))}
      </ul>
   );
}

export default function NextStepCard({
   card,
   language,
   where = 'home',
   className = '',
   timeZone,
   checkSteps = true
}: {
   card: NextStepCardModel;
   language: NextStepLanguage;
   /** Which screen it is on, for PostHog. */
   where?: string;
   className?: string;
   /** Tests and previews: the clock a call time is written in (their own phone's otherwise). */
   timeZone?: string;
   /** false: "Sent, Reading, Deciding" stays away, where the screen already shows how far they are. */
   checkSteps?: boolean;
}) {
   const locale = nextStepLocale(language, useOptionalLocalization()?.locale);
   const words = nextStepWords(card, language, timeZone, locale);
   useNextStepShown(card, where);
   useMarkNextStepOnScreen();
   // The call before any request: the amount is only from a form they never sent, so it is not "Your request".
   const beforeRequest = isCallStep(card) && card.link === '/onboarding/connect';
   const checking = checkSteps ? (checkProgress(card)?.now ?? null) : null;
   const aboutRequest = card.amount !== null && card.turn !== 'none' && !beforeRequest;
   return (
      <section
         aria-label={words.title}
         className={`rs-card ns-card ${className}`}
         data-step={card.step}
         data-testid="next-step-card"
         data-turn={card.turn}
      >
         {aboutRequest ? (
            <p className="rs-eyebrow ph-no-capture mb-2">
               {REQUEST_COPY[language].name} · ${card.amount}
            </p>
         ) : null}
         {checking ? <CheckSteps now={checking} /> : null}
         <div aria-live="polite">
            <NextStepTurn card={card} language={language} timeZone={timeZone} />
            <p className="rs-title" style={words.turn ? undefined : { marginTop: 0 }}>
               {words.title}
            </p>
            <NextStepNames card={card} language={language} />
            {words.line ? <p className="rs-sub">{words.line}</p> : null}
            {words.more ? <p className="rs-sub">{words.more}</p> : null}
            {words.action ? <NextStepButton card={card} label={words.action} where={where} /> : null}
            {/* A person, one tap away, on their turn too: before, only our turn had it and the way was Account, Help, chat. */}
            {words.help || (card.turn === 'you' && card.link !== 'messenger') || card.step === 'on_board' ? (
               <RequestHelp language={language} source={`next_step_${where}`} />
            ) : null}
         </div>
      </section>
   );
}

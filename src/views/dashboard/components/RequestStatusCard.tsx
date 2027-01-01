import { Check, ChevronRight, FileText, Hourglass, Lock, X } from 'lucide-react';

import { MessengerGlyph, messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import type { RequestCard, RequestInMotion, RequestStepIndex } from '@/lib/requestStatus';
import { REQUEST_COPY, requestItemName, type RequestLanguage, requestStepsRead, requestWords } from '@/lib/requestStatusCopy';
import RequestFilm from '@/views/dashboard/components/RequestFilm';
import { requestFilm } from '@/views/dashboard/components/requestFilmState';
import '@/views/dashboard/components/requestStatus.css';

// "Your request": where it is, whose move it is, one thing to tap (George, 2026-12-21). On the board and home for an
// unsent request; inside their own request card once it is sent (SentRequestStatus). States: @/lib/requestStatus.

/** Papers → Check → On the board → Funded. */
export function RequestSteps({
   now,
   needsYou = false,
   language,
   wrap = false
}: {
   now: RequestStepIndex;
   needsYou?: boolean;
   language: RequestLanguage;
   /** Narrow places: a long step name may take two lines. */
   wrap?: boolean;
}) {
   return (
      <div
         aria-label={requestStepsRead(now, needsYou, language)}
         className={`rs-steps${wrap ? ' wrap' : ''}`}
         // Filipino keeps its own step names: the page translator would turn "Funded" into a word too long for its step.
         data-i18n-skip={language === 'fil' ? true : undefined}
         role="img"
      >
         {REQUEST_COPY[language].steps.map((name, i) => {
            // On the board, "Funded" is waited for: never drawn as reached.
            const state = i < now ? 'done' : i > now ? 'todo' : i === 3 ? 'wait' : needsYou ? 'now amber' : 'now';
            return (
               <div aria-hidden="true" className={`rs-step ${state}${i > 0 && i <= now && state !== 'wait' ? ' reached' : ''}`} key={name}>
                  <span className="rs-node">
                     {state === 'done' ? (
                        <Check strokeWidth={3} />
                     ) : state === 'wait' ? (
                        <Hourglass strokeWidth={2.25} />
                     ) : state === 'now amber' ? (
                        '!'
                     ) : (
                        i + 1
                     )}
                  </span>
                  <span className="rs-label">{name}</span>
               </div>
            );
         })}
      </div>
   );
}

export function RequestHelp({ language, source }: { language: RequestLanguage; source: string }) {
   return (
      <a className="rs-help" {...messengerSupportLinkProps(source)}>
         <span aria-hidden="true">
            <MessengerGlyph />
         </span>
         {REQUEST_COPY[language].help}
      </a>
   );
}

const MAX_NAMES = 2;

export default function RequestStatusCard({
   card,
   request,
   requestId = request?.stage === 'sent' ? request.loanId : undefined,
   language,
   onAction,
   onDismiss,
   onOpen,
   busy = false,
   className = ''
}: {
   card: RequestCard;
   /** Left out inside their own request card: the amount and the reason are right above. */
   request?: RequestInMotion;
   /** The sent request's id, where `request` is left out: the cloth comes off the board once for each request. */
   requestId?: string;
   language: RequestLanguage;
   onAction: () => void;
   onDismiss?: () => void;
   busy?: boolean;
   className?: string;
   /** The request is on the board: a tap on those words shows it there. */
   onOpen?: () => void;
}) {
   const copy = REQUEST_COPY[language];
   const words = requestWords(card, language);
   const amber = card.key === 'needs_you' || card.key === 'missed_call';
   const yours = words.action !== undefined;
   const more = card.items.length - MAX_NAMES;
   const film = requestFilm(card.key);
   const head = (
      <>
         <span className={`rs-turn${amber ? ' amber' : yours ? ' you' : ''}`}>{words.turn}</span>
         {onOpen && card.key === 'on_board' ? (
            <button className="rs-title rs-open" onClick={onOpen} type="button">
               {words.title}
               <ChevronRight aria-hidden="true" />
            </button>
         ) : (
            <p className="rs-title">{words.title}</p>
         )}
      </>
   );
   const line = words.line ? <p className="rs-sub">{words.line}</p> : null;
   // With a list of papers the line stays under the list, where it belongs.
   const lineInside = film !== null && !card.items.length;
   return (
      <section
         aria-label={copy.name}
         className={`rs-card${request ? '' : ' compact'}${card.key === 'checking' ? ' working' : ''} ${className}`}
         data-state={card.key}
         data-testid="request-status-card"
      >
         {request ? (
            <div className="rs-head">
               <div className="min-w-0 flex-1">
                  <p className="rs-eyebrow">
                     {copy.name}
                     {card.key === 'on_board' || card.seen ? null : (
                        <span className="rs-only">
                           <Lock aria-hidden="true" />
                           {copy.onlyYou}
                        </span>
                     )}
                  </p>
                  <p className="rs-what ph-no-capture" data-i18n-skip>
                     ${request.amount}
                     {request.reason ? ` · ${request.reason}` : ''}
                  </p>
               </div>
               {onDismiss ? (
                  <button aria-label={copy.dismiss} className="rs-x" onClick={onDismiss} type="button">
                     <X aria-hidden="true" />
                  </button>
               ) : null}
            </div>
         ) : card.key === 'on_board' || card.seen ? null : (
            <p className="rs-eyebrow">
               <Lock aria-hidden="true" />
               {copy.onlyYou}
            </p>
         )}
         <RequestSteps language={language} needsYou={amber} now={card.now} wrap={!request} />
         <div aria-live="polite" className="rs-status">
            {film ? (
               <div className="rs-pic">
                  <div className="min-w-0 flex-1">
                     {head}
                     {lineInside ? line : null}
                  </div>
                  <RequestFilm film={film} key={requestId} requestId={requestId} />
               </div>
            ) : (
               head
            )}
            {card.items.length ? (
               <ul className={`rs-names${card.key === 'team' ? ' plain' : ''}`}>
                  {card.items.slice(0, MAX_NAMES).map((item) => (
                     <li key={item.kind === 'paper' || item.kind === 'info' ? item.label : item.kind}>
                        {/* With our team: it is in, a tick. Still to send: the name opens the same place as the button. */}
                        {card.key === 'team' ? <Check aria-hidden="true" /> : <FileText aria-hidden="true" />}
                        {words.action?.kind === 'missing' ? (
                           <button className="rs-item" disabled={busy} onClick={onAction} type="button">
                              {requestItemName(item, language)}
                           </button>
                        ) : (
                           <span>{requestItemName(item, language)}</span>
                        )}
                     </li>
                  ))}
                  {more > 0 ? <li className="more">{copy.more(more)}</li> : null}
               </ul>
            ) : null}
            {lineInside ? null : line}
            {words.action ? (
               <button className={`rs-btn${card.key === 'needs_you' ? ' whole' : ''}`} disabled={busy} onClick={onAction} type="button">
                  {words.action.label}
                  {words.action.kind === 'missing' ? <ChevronRight aria-hidden="true" /> : null}
               </button>
            ) : null}
            {words.help ? <RequestHelp language={language} source="request_status" /> : null}
         </div>
      </section>
   );
}

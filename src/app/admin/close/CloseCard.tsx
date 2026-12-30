'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { ChevronDown, MessageCircleQuestion, MessageSquareText, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import AskBox from '@/app/admin/close/AskBox';
import {
   aiWords,
   canSend,
   cap,
   type CardKind,
   isAhead,
   joinedWords,
   kindOf,
   type Local,
   type Note,
   tintOf,
   wantsParts,
   whenWords
} from '@/app/admin/close/closeModel';
import PersonLink from '@/app/admin/trail/PersonLink';

import type { AskAnswer, AskTurn, ClosePerson } from '../../../../supabase/functions/_shared/closePeople';

// One person on the way to a loan: face, first name, job, what they want, how far, the one line of what is left, and
// exactly one next thing. The AI has it (calm, nothing to press), or one big button. The card itself stays short, so
// every card in a row is the same height: the words our AI would send, "Send it now" and the chat about them open in a
// strip under the card, as wide as the row. The words can be read there before the button that sends them is pressed.

const WAY: Record<string, string> = { Messenger: 'Messenger', push: 'a notification', email: 'email' };
const waysWords = (ways: readonly string[]) => ways.map((w) => WAY[w] ?? w).join(' and ');
const CHIP: Record<CardKind, { tone: 'plain' | 'warn' | 'good'; words: (ai: string) => string }> = {
   ai: { tone: 'good', words: (ai) => `${cap(ai)} has it` },
   you: { tone: 'warn', words: () => 'Needs you' },
   ask: { tone: 'plain', words: (ai) => `${cap(ai)} can ask them` },
   none: { tone: 'plain', words: () => 'Waiting for them' }
};

export type CloseCardProps = {
   person: ClosePerson;
   /** big = closest to a loan. small = on the way: folded until opened, unless it needs us. */
   size: 'big' | 'small';
   face?: AdminCallFace | null;
   aiName: string;
   now: number;
   local?: Local;
   note?: Note;
   busy: boolean;
   startOpen?: boolean;
   askOpen: boolean;
   onAskToggle: () => void;
   onStart: () => void;
   onStop: () => void;
   onAsk: (userId: string, turns: AskTurn[]) => Promise<AskAnswer>;
   onSendDraft: (userId: string, text: string) => Promise<{ ok: boolean; words?: string }>;
   claudeLink?: string | null;
   trailIds: string[];
};

export default function CloseCard(props: CloseCardProps) {
   const { person: p, size, aiName, now, local, note, busy, askOpen } = props;
   const kind = kindOf(p, local);
   const big = size === 'big';
   const [opened, setOpened] = useState(!!props.startOpen);
   // An AI card can be hurried: the words first, then "Yes, send it".
   const [sure, setSure] = useState(false);
   const more = opened || askOpen || sure || (!big && !!note);
   // Butter only where a button waits for us on the card itself.
   const tone = kind === 'you' || (kind === 'ask' && big) ? 'butter' : kind === 'ai' || kind === 'ask' ? 'white' : undefined;

   // When the big button turns into "being done", the keyboard and the screen reader land on that line.
   const status = useRef<HTMLDivElement>(null);
   const before = useRef(kind);
   useEffect(() => {
      if (before.current !== kind && (kind === 'ai' || local?.at === 'stopped')) status.current?.focus();
      before.current = kind;
   }, [kind, local]);

   const planned = local?.at === 'started' ? local.when : p.plan.at;
   // The list is saved every few hours: a time that has passed says nothing about what comes next.
   const when = planned && isAhead(planned, now) ? planned : null;
   const follow = local ? null : p.follow;
   const canStop = local?.at === 'started' || !!follow;
   const stepsWords = `${p.done} of ${p.total} done${p.joined ? `, signed up ${joinedWords(p.joined, now)}` : p.waiting ? `, waiting ${p.waiting}` : ''}`;
   const canHurry = kind === 'ai' && canSend(p) && !p.follow && !local;
   const wants = wantsParts(p.wants);
   const panelId = useId();

   const words = p.message ? (
      <figure className="bento-close-bubble" data-testid="close-words">
         <figcaption className="bento-close-label">
            {cap(aiName)} sends this by {waysWords(p.message.ways)}
            {p.message.goesOn ? `, then keeps reminding ${p.first}:` : ' once. After that it is up to them:'}
         </figcaption>
         <blockquote className="bento-close-words">{p.message.text}</blockquote>
         {p.message.button ? (
            <span className="bento-close-theirs">
               <span className="sr-only">Their button: </span>
               {p.message.button}
            </span>
         ) : null}
      </figure>
   ) : null;

   const calm = (
      <div className="bento-close-calm" data-testid="close-calm" ref={status} tabIndex={-1}>
         <b>{cap(aiName)} is doing it</b>
         <span className="bento-close-plan">
            {local?.at === 'started' ? `The message to ${p.first} went out.` : aiWords(p.plan.line, aiName)}
         </span>
         <span className="bento-dim">
            {when ? `Next: ${whenWords(when, now)}. ` : ''}
            {follow ? `Sent ${follow.sent} of ${follow.max}${follow.by ? `, started by ${follow.by}` : ''}. ` : ''}
            Nothing for you to do.
         </span>
      </div>
   );
   const todo = p.todo ? (
      /^https?:/.test(p.todo.to) ? (
         <a className="bento-btn bento-close-go" data-kind="go" href={p.todo.to}>
            {p.todo.label}
         </a>
      ) : (
         <Link className="bento-btn bento-close-go" data-kind="go" to={p.todo.to}>
            {p.todo.label}
         </Link>
      )
   ) : null;
   const letAi = (
      <div className="bento-close-press" ref={status} tabIndex={-1}>
         <button className="bento-btn bento-close-go" data-kind="go" disabled={busy} onClick={props.onStart} type="button">
            {busy ? 'Sending…' : `Let ${aiName} do it`}
         </button>
      </div>
   );
   // Nothing to press and nobody of us to wait for: their own next step stands where the others have their "why".
   const theirs = local?.at !== 'stopped' && !p.message;
   const quiet = (
      <>
         {theirs ? <p className="bento-close-why">{aiWords(p.plan.line, aiName)}</p> : null}
         <div className="bento-close-quiet" ref={status} tabIndex={-1}>
            <BentoState tone="plain">
               {local?.at === 'stopped'
                  ? `Stopped. No more reminders go to ${p.first}.`
                  : p.message
                    ? `We have no way to reach ${p.first}.`
                    : `Waiting for ${p.first}`}
            </BentoState>
         </div>
      </>
   );
   /** The one next thing, with why it is ours right above the button. */
   const next =
      kind === 'ai' ? (
         calm
      ) : kind === 'you' ? (
         todo ? (
            <>
               <p className="bento-close-why">{aiWords(p.plan.line, aiName)}</p>
               {todo}
            </>
         ) : (
            <BentoState tone="warn">{aiWords(p.plan.line, aiName)}</BentoState>
         )
      ) : kind === 'ask' && p.message ? (
         <>
            <p className="bento-close-why">
               {cap(aiName)} writes to {p.first} by {waysWords(p.message.ways)}
               {p.message.goesOn ? ', then keeps reminding.' : ', once.'}
            </p>
            {letAi}
         </>
      ) : (
         quiet
      );
   const noteLine = note ? (
      <BentoState className="bento-close-note" tone={note.tone}>
         <span role={note.tone === 'bad' ? 'alert' : 'status'}>{note.words}</span>
      </BentoState>
   ) : null;
   const askLink = (
      <button aria-expanded={askOpen} className="bento-link" onClick={props.onAskToggle} type="button">
         <MessageCircleQuestion aria-hidden className="size-[18px]" strokeWidth={2.4} />
         Ask {aiName}
      </button>
   );
   const hurryLinks = (
      <>
         {canHurry && !sure ? (
            <button className="bento-link bento-close-stop" disabled={busy} onClick={() => setSure(true)} type="button">
               {busy ? 'Sending…' : 'Send it now'}
            </button>
         ) : null}
         {kind === 'ai' && canStop ? (
            <button className="bento-link bento-close-stop" disabled={busy} onClick={props.onStop} type="button">
               {busy ? 'Stopping…' : 'Stop the reminders'}
            </button>
         ) : null}
      </>
   );
   const shut = () => {
      setOpened(false);
      setSure(false);
      if (askOpen) props.onAskToggle();
   };

   return (
      <div
         className="bento-close-cell"
         data-folded={big || more || kind === 'you' ? undefined : ''}
         data-kind={kind}
         data-size={size}
         data-testid="close-card"
      >
         <article aria-label={p.name} className="bento-box bento-close-card" data-kind={kind} data-size={size} data-tone={tone}>
            <header className="bento-close-who">
               <BentoPhoto
                  className={`bento-close-photo bento-close-tint-${tintOf(p.userId)}`}
                  face={props.face}
                  name={p.name}
                  trail={{ label: 'Home', ids: props.trailIds }}
                  userId={p.userId}
               />
               <span className="bento-close-name">
                  <span className="bento-close-first-row">
                     <PersonLink
                        className="bento-close-first"
                        title={`Open everything about ${p.name}`}
                        trail={{ label: 'Home', ids: props.trailIds }}
                        userId={p.userId}
                     >
                        {p.first}
                     </PersonLink>
                     {p.joined && p.lane !== 'new' ? <span className="bento-close-new">New</span> : null}
                  </span>
                  {big ? (
                     <>
                        <span className="bento-dim bento-close-job">{p.job ?? 'Job not told yet'}</span>
                        {wants.what ? <span className="bento-dim bento-close-what">{wants.what}</span> : null}
                     </>
                  ) : (
                     <span className="bento-close-left">{p.leftLine}</span>
                  )}
               </span>
               {wants.amount ? (
                  <span className="bento-close-wants">
                     <span className="sr-only">Wants </span>
                     <b className="bento-num">{wants.amount}</b>
                  </span>
               ) : null}
            </header>

            <div className="bento-close-far">
               <span aria-hidden className="bento-close-grains">
                  {Array.from({ length: p.total }, (_, i) => (
                     <i data-done={i < p.done ? '' : undefined} key={i} />
                  ))}
               </span>
               <span className="bento-close-steps">{stepsWords}</span>
            </div>

            {big ? (
               <>
                  <p className="bento-close-left">{p.leftLine}</p>
                  {p.news ? (
                     <BentoState className="bento-close-news" pill tone="good">
                        New: {p.news}
                     </BentoState>
                  ) : null}
                  <div className="bento-close-act">
                     {next}
                     {noteLine}
                  </div>
                  <footer className="bento-close-foot">
                     {kind === 'ask' && p.message ? (
                        <button
                           aria-controls={opened ? panelId : undefined}
                           aria-expanded={opened}
                           className="bento-link bento-close-see"
                           onClick={() => setOpened(!opened)}
                           type="button"
                        >
                           <MessageSquareText aria-hidden className="size-[18px]" strokeWidth={2.4} />
                           {opened ? 'Hide the message' : 'See the message'}
                        </button>
                     ) : null}
                     {hurryLinks}
                     {askLink}
                  </footer>
               </>
            ) : (
               <div className="bento-close-fold">
                  {kind === 'you' && todo ? (
                     todo
                  ) : (
                     <BentoState tone={CHIP[kind].tone}>
                        {CHIP[kind].words(aiName)}
                        {kind === 'ai' && when ? `: ${whenWords(when, now)}` : ''}
                     </BentoState>
                  )}
                  <button
                     aria-controls={more ? panelId : undefined}
                     aria-expanded={more}
                     aria-label={`Show ${more ? 'less' : 'more'} about ${p.first}`}
                     className="bento-close-more"
                     onClick={() => (more ? shut() : setOpened(true))}
                     type="button"
                  >
                     <ChevronDown aria-hidden strokeWidth={2.6} />
                  </button>
               </div>
            )}
         </article>

         {more ? (
            <div aria-label={`More about ${p.name}`} className="bento-close-panel" data-testid="close-more" id={panelId} role="group">
               {big && !opened && !sure ? null : (
                  <div className="bento-close-panel-top">
                     <p>
                        <b>{p.first}</b>
                        {big ? null : (
                           <span className="bento-dim">
                              {[p.job ?? 'Job not told yet', wants.what, stepsWords].filter(Boolean).join(' · ')}
                           </span>
                        )}
                     </p>
                     <button aria-label={`Close what is open about ${p.first}`} className="bento-close-x" onClick={shut} type="button">
                        <X aria-hidden strokeWidth={2.6} />
                     </button>
                  </div>
               )}
               {big ? null : (
                  <div className="bento-close-panel-next">
                     {p.news ? (
                        <BentoState className="bento-close-news" pill tone="good">
                           New: {p.news}
                        </BentoState>
                     ) : null}
                     {kind === 'you' && todo ? (
                        <p className="bento-close-why">{aiWords(p.plan.line, aiName)}</p>
                     ) : kind === 'ask' && p.message ? (
                        // The words stand above the button that sends them.
                        <>
                           {words}
                           {letAi}
                        </>
                     ) : (
                        next
                     )}
                     {noteLine}
                  </div>
               )}
               {kind === 'ask' && big && opened ? words : null}
               {canHurry && sure ? (
                  <div className="bento-close-hurry" data-testid="close-hurry">
                     {words}
                     <div className="bento-close-yesno">
                        <button
                           className="bento-btn"
                           data-kind="ink"
                           disabled={busy}
                           onClick={() => {
                              setSure(false);
                              props.onStart();
                           }}
                           type="button"
                        >
                           Yes, send it
                        </button>
                        <button className="bento-btn" onClick={() => setSure(false)} type="button">
                           No
                        </button>
                     </div>
                  </div>
               ) : null}
               {big ? null : (
                  <div className="bento-close-foot">
                     {hurryLinks}
                     {askLink}
                  </div>
               )}
               {askOpen ? (
                  <AskBox
                     aiName={aiName}
                     claudeLink={props.claudeLink}
                     first={p.first}
                     onAsk={props.onAsk}
                     onClose={props.onAskToggle}
                     onSendDraft={props.onSendDraft}
                     userId={p.userId}
                  />
               ) : null}
            </div>
         ) : null}
      </div>
   );
}

'use client';

import { useEffect, useRef, useState } from 'react';

import { ChevronDown, MessageCircleQuestion } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import AskBox from '@/app/admin/close/AskBox';
import {
   aiWords,
   canSend,
   cap,
   type CardKind,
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
// exactly one next thing. The AI has it (calm, nothing to press), or one big button. "Ask" opens a chat about them.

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
   const [opened, setOpened] = useState(!!props.startOpen);
   const open = size === 'big' || opened || kind === 'you' || askOpen || !!note;
   // Butter only where a button waits for us. A folded small card never shouts.
   const tone = kind === 'you' || (kind === 'ask' && open) ? 'butter' : kind === 'ai' || kind === 'ask' ? 'white' : undefined;

   // When the big button turns into "being done", the keyboard and the screen reader land on that line.
   const status = useRef<HTMLDivElement>(null);
   const before = useRef(kind);
   useEffect(() => {
      if (before.current !== kind && (kind === 'ai' || local?.at === 'stopped')) status.current?.focus();
      before.current = kind;
   }, [kind, local]);

   const when = local?.at === 'started' ? local.when : p.plan.at;
   const follow = local ? null : p.follow;
   const canStop = local?.at === 'started' || !!follow;
   const stepsWords = `${p.done} of ${p.total} done`;
   // An AI card can be hurried: the words first, then "Yes, send it".
   const [sure, setSure] = useState(false);
   const canHurry = kind === 'ai' && canSend(p) && !p.follow && !local;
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
   const wants = wantsParts(p.wants);

   return (
      <article
         aria-label={p.name}
         className="bento-box bento-close-card"
         data-kind={kind}
         data-folded={open ? undefined : ''}
         data-size={size}
         data-testid="close-card"
         data-tone={tone}
      >
         <header className="bento-close-who">
            <BentoPhoto className={`bento-close-photo bento-close-tint-${tintOf(p.userId)}`} face={props.face} name={p.name} />
            <span className="bento-close-name">
               <PersonLink
                  className="bento-close-first"
                  title={`Open everything about ${p.name}`}
                  trail={{ label: 'Home', ids: props.trailIds }}
                  userId={p.userId}
               >
                  {p.first}
               </PersonLink>
               {open ? (
                  <>
                     <span className="bento-dim">{p.job ?? 'Job not told yet'}</span>
                     {wants.what ? <span className="bento-dim">{wants.what}</span> : null}
                  </>
               ) : (
                  <span className="bento-close-left">{p.leftLine}</span>
               )}
               {p.joined && p.lane !== 'new' ? <span className="bento-close-new">New</span> : null}
            </span>
            {wants.amount ? (
               <span className="bento-close-wants">
                  <span className="sr-only">Wants </span>
                  <b className="bento-num">{wants.amount}</b>
               </span>
            ) : null}
         </header>

         {p.news ? (
            <BentoState className="bento-close-news" pill tone="good">
               New: {p.news}
            </BentoState>
         ) : null}

         <div className="bento-close-far">
            <span aria-hidden className="bento-close-grains">
               {Array.from({ length: p.total }, (_, i) => (
                  <i data-done={i < p.done ? '' : undefined} key={i} />
               ))}
            </span>
            <span className="bento-close-steps">
               {stepsWords}
               {p.joined ? `, signed up ${joinedWords(p.joined, now)}` : p.waiting ? `, waiting ${p.waiting}` : ''}
            </span>
         </div>
         {open ? <p className="bento-close-left">{p.leftLine}</p> : null}

         {!open ? (
            <div className="bento-close-fold">
               <BentoState tone={CHIP[kind].tone}>
                  {CHIP[kind].words(aiName)}
                  {kind === 'ai' && when ? `: ${whenWords(when, now)}` : ''}
               </BentoState>
               <button
                  aria-expanded="false"
                  aria-label={`Show more about ${p.first}`}
                  className="bento-close-more"
                  onClick={() => setOpened(true)}
                  type="button"
               >
                  <ChevronDown aria-hidden strokeWidth={2.6} />
               </button>
            </div>
         ) : (
            <>
               {kind === 'ai' ? (
                  <div className="bento-close-calm" data-testid="close-calm" ref={status} tabIndex={-1}>
                     <img alt="" height={56} src="/admin/moodeng-hello.webp" width={42} />
                     <span>
                        <b>{cap(aiName)} is doing it</b>
                        <span className="bento-close-plan">
                           {local?.at === 'started' ? `The message to ${p.first} went out.` : aiWords(p.plan.line, aiName)}
                        </span>
                        <span className="bento-dim">
                           {when ? `Next: ${whenWords(when, now)}. ` : ''}
                           {follow ? `Sent ${follow.sent} of ${follow.max}${follow.by ? `, started by ${follow.by}` : ''}. ` : ''}
                           Nothing for you to do.
                        </span>
                     </span>
                  </div>
               ) : kind === 'you' ? (
                  p.todo ? (
                     <>
                        <p className="bento-close-why">{aiWords(p.plan.line, aiName)}</p>
                        {/^https?:/.test(p.todo.to) ? (
                           <a className="bento-btn bento-close-go" data-kind="go" href={p.todo.to}>
                              {p.todo.label}
                           </a>
                        ) : (
                           <Link className="bento-btn bento-close-go" data-kind="go" to={p.todo.to}>
                              {p.todo.label}
                           </Link>
                        )}
                     </>
                  ) : (
                     <BentoState tone="warn">{aiWords(p.plan.line, aiName)}</BentoState>
                  )
               ) : kind === 'ask' && p.message ? (
                  <>
                     <div ref={status} tabIndex={-1}>
                        <button className="bento-btn bento-close-go" data-kind="go" disabled={busy} onClick={props.onStart} type="button">
                           {busy ? 'Sending…' : `Let ${aiName} do it`}
                        </button>
                     </div>
                     {words}
                  </>
               ) : (
                  <div className="bento-close-quiet" ref={status} tabIndex={-1}>
                     <BentoState tone="plain">
                        {local?.at === 'stopped'
                           ? `Stopped. No more reminders go to ${p.first}.`
                           : p.message
                             ? `We have no way to reach ${p.first}.`
                             : aiWords(p.plan.line, aiName)}
                     </BentoState>
                  </div>
               )}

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

               {note ? (
                  <BentoState className="bento-close-note" tone={note.tone}>
                     <span role={note.tone === 'bad' ? 'alert' : 'status'}>{note.words}</span>
                  </BentoState>
               ) : null}

               <footer className="bento-close-foot">
                  <button aria-expanded={askOpen} className="bento-link" onClick={props.onAskToggle} type="button">
                     <MessageCircleQuestion aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     Ask {aiName}
                  </button>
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
               </footer>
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
            </>
         )}
      </article>
   );
}

'use client';

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';

import { ExternalLink, Send, X } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { cap, readyQuestions } from '@/app/admin/close/closeModel';

import type { AskAnswer, AskTurn } from '../../../../supabase/functions/_shared/closePeople';

// The small chat about ONE person, inside their card: three ready questions, a field, the answers, and when the AI wrote
// a message for them, one button that sends it. Nothing goes to the person before that button.

type Sent = { ok: boolean; words?: string };
type Props = {
   userId: string;
   first: string;
   aiName: string;
   onAsk: (userId: string, turns: AskTurn[]) => Promise<AskAnswer>;
   onSendDraft: (userId: string, text: string) => Promise<Sent>;
   /** Opens the Claude app with this person ready. */
   claudeLink?: string | null;
   onClose: () => void;
};

export default function AskBox({ userId, first, aiName, onAsk, onSendDraft, claudeLink, onClose }: Props) {
   const [turns, setTurns] = useState<AskTurn[]>([]);
   const [text, setText] = useState('');
   const [waiting, setWaiting] = useState(false);
   const [failed, setFailed] = useState('');
   const [draft, setDraft] = useState<string | null>(null);
   const [send, setSend] = useState<{ at: 'idle' | 'sending' | 'sent' } | { at: 'no'; words: string }>({ at: 'idle' });
   const field = useRef<HTMLInputElement>(null);
   const alive = useRef(true);
   const id = useId();
   useEffect(() => {
      alive.current = true;
      field.current?.focus();
      return () => {
         alive.current = false;
      };
   }, []);

   const ask = async (question: string) => {
      const q = question.trim();
      if (!q || waiting) return;
      const next: AskTurn[] = [...turns, { who: 'us', text: q }];
      setTurns(next);
      setText('');
      setFailed('');
      setWaiting(true);
      try {
         const answer = await onAsk(userId, next);
         if (!alive.current) return;
         setTurns([...next, { who: 'ai', text: answer.text }]);
         if (answer.draft) {
            setDraft(answer.draft);
            setSend({ at: 'idle' });
         }
      } catch {
         if (!alive.current) return;
         // The question goes back into the field, so one press asks it again.
         setTurns(turns);
         setText(q);
         setFailed(`No answer came back. Press "Ask" to try again.`);
      } finally {
         if (alive.current) setWaiting(false);
      }
   };
   const sendDraft = async () => {
      if (!draft || send.at === 'sending' || send.at === 'sent') return;
      setSend({ at: 'sending' });
      try {
         const res = await onSendDraft(userId, draft);
         if (!alive.current) return;
         setSend(res.ok ? { at: 'sent' } : { at: 'no', words: `It did not go out. ${res.words ?? 'You can try again.'}` });
      } catch {
         if (alive.current)
            setSend({ at: 'no', words: `We do not know if it went out. Look at ${first}'s Messenger before you send it again.` });
      }
   };
   const submit = (e: FormEvent) => {
      e.preventDefault();
      void ask(text);
   };

   return (
      <section aria-label={`Ask ${aiName} about ${first}`} className="bento-close-ask" data-testid="close-ask">
         <div className="bento-close-ask-top">
            <b>
               Ask {aiName} about {first}
            </b>
            <button aria-label="Close the questions" className="bento-close-x" onClick={onClose} type="button">
               <X aria-hidden strokeWidth={2.6} />
            </button>
         </div>
         {turns.length || waiting ? (
            <ol aria-live="polite" className="bento-close-turns">
               {turns.map((turn, i) => (
                  // Turns are only ever added at the end.
                  <li data-who={turn.who} key={i}>
                     <span className="sr-only">{turn.who === 'us' ? 'You asked: ' : `${cap(aiName)} answered: `}</span>
                     {turn.text}
                  </li>
               ))}
               {waiting ? (
                  <li data-who="ai" data-wait="">
                     {cap(aiName)} is thinking…
                  </li>
               ) : null}
            </ol>
         ) : (
            <div className="bento-close-ready">
               {readyQuestions(first).map((q) => (
                  <button className="bento-close-q" key={q} onClick={() => void ask(q)} type="button">
                     {q}
                  </button>
               ))}
            </div>
         )}
         {draft ? (
            <div className="bento-close-draft" data-testid="close-draft">
               <span className="bento-close-label">Message for {first}</span>
               <p className="bento-close-words">{draft}</p>
               {send.at === 'sent' ? (
                  <BentoState tone="good">
                     <span role="status">Sent to {first}.</span>
                  </BentoState>
               ) : (
                  <button
                     className="bento-btn"
                     data-kind="ink"
                     disabled={send.at === 'sending'}
                     onClick={() => void sendDraft()}
                     type="button"
                  >
                     <Send aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     {send.at === 'sending' ? 'Sending…' : `Send this to ${first}`}
                  </button>
               )}
               {send.at === 'no' ? (
                  <BentoState className="mt-2" tone="bad">
                     <span role="alert">{send.words}</span>
                  </BentoState>
               ) : null}
            </div>
         ) : null}
         {failed ? (
            <BentoState className="mt-2" tone="bad">
               <span role="alert">{failed}</span>
            </BentoState>
         ) : null}
         <form className="bento-close-form" onSubmit={submit}>
            <label className="sr-only" htmlFor={id}>
               Your question about {first}
            </label>
            <input
               autoComplete="off"
               className="bento-field"
               id={id}
               maxLength={500}
               onChange={(e) => setText(e.target.value)}
               placeholder={`Type a question about ${first}`}
               ref={field}
               value={text}
            />
            <button className="bento-btn" disabled={waiting || !text.trim()} type="submit">
               Ask
            </button>
         </form>
         {claudeLink ? (
            <a className="bento-link bento-close-app" href={claudeLink} rel="noreferrer" target="_blank">
               <ExternalLink aria-hidden className="size-[16px]" strokeWidth={2.4} />
               Open {first} in the Claude app
            </a>
         ) : null}
      </section>
   );
}

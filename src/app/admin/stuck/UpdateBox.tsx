'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { Send } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/path.css';
import { draftUpdate, sendUpdate, type UpdateDraft } from '@/app/admin/stuck/stuckApi';
import { UPDATE_HOURS, type UpdateSeen } from '@/app/admin/stuck/stuckModel';

// "Send an update": tells one stuck person what is done, what we are checking and what comes next. The words come first,
// they can be changed, and nothing goes out before "Send it". Server: supabase/functions/person-update.

const REFUSED: Record<string, string> = {
   nothing_to_say: 'There is nothing to tell them right now. Their own Home screen says nothing either.',
   no_way: 'We have no way to reach them: no Messenger, no notifications, no email.',
   no_person: 'This account is gone.',
   already_told: `Somebody sent them an update in the last ${UPDATE_HOURS} hours, so this one did not go out.`,
   not_delivered: 'It did not reach them. You can try again.',
   heard_lately: 'They heard from us in the last 20 hours, so this one did not go out.',
   own_card: 'Something changed since the list was made. Press “Check now” and look at their card.',
   text_length: 'The message is too short or too long.',
   moved_on: 'They did something in the meantime, so the words changed. Please read them again. Nothing was sent.'
};
/** Why nothing went out. `papers` = what they still owe while the update would say "nothing to do now". Pure. */
export const refusedWords = ({ reason, words, papers }: { reason: string; words?: string; papers?: string[] }) =>
   reason === 'papers_first'
      ? `Still missing: ${papers?.length ? papers.join(', ') : 'a paper'}. An update now would say there is nothing to do, so nothing was sent. Ask for it first: “Ask them” in New applicants, or “Ask for proof” on the call sheet.`
      : (words ?? REFUSED[reason] ?? 'Something went wrong. Nothing was sent.');
const errorWords = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');

const WAY: Record<string, string> = { Messenger: 'Messenger', push: 'a notification on their phone', email: 'email' };
/** "Messenger and a notification on their phone". Pure. */
export const waysWords = (ways: readonly string[]) => ways.map((w) => WAY[w] ?? w).join(' and ');
const daysWords = (hours: number) => `${Math.floor(hours / 24)} days`;

type Draft = Extract<UpdateDraft, { ok: true }>;
type State =
   | { at: 'closed' }
   | { at: 'loading' }
   | { at: 'open'; draft: Draft; note?: string }
   | { at: 'sending'; draft: Draft }
   | { at: 'sent'; ways: string[] }
   | { at: 'no'; words: string; again: boolean };

type Props = {
   userId: string;
   /** Their first name, for the button. */
   name: string;
   seen: UpdateSeen | null;
   /** Opened from the row's own button: the words are asked for at once. */
   start?: boolean;
   onSent?: () => void;
   /** For the look check: no server. */
   preview?: Draft;
};

export default function UpdateBox({ userId, name, seen, start = false, onSent, preview }: Props) {
   const [state, setState] = useState<State>({ at: 'closed' });
   const [text, setText] = useState('');
   const box = useId();
   const alive = useRef(true);
   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
      };
   }, []);

   const open = async (note?: string) => {
      setState({ at: 'loading' });
      try {
         const draft = preview ?? (await draftUpdate(userId));
         if (!alive.current) return;
         if (!draft.ok) return setState({ at: 'no', words: refusedWords(draft), again: false });
         if (!draft.ways.length) return setState({ at: 'no', words: REFUSED.no_way, again: false });
         setText(draft.text);
         setState({ at: 'open', draft, note });
      } catch (err) {
         if (alive.current) setState({ at: 'no', words: `Couldn’t get the words. (${errorWords(err)})`, again: true });
      }
   };
   const started = useRef(false);
   useEffect(() => {
      if (!start || started.current || seen?.fresh) return;
      started.current = true;
      void open();
      // Only when the row's button opened it.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [start]);

   const send = async (draft: Draft) => {
      if (preview) return setState({ at: 'sent', ways: draft.ways });
      setState({ at: 'sending', draft });
      try {
         const res = await sendUpdate(userId, draft.step, text);
         if (!alive.current) return;
         if (res.ok) {
            setState({ at: 'sent', ways: res.ways });
            onSent?.();
         } else if (res.reason === 'moved_on') await open(REFUSED.moved_on);
         else if (res.reason === 'wrong_day' || res.reason === 'text_length') setState({ at: 'open', draft, note: refusedWords(res) });
         else setState({ at: 'no', words: refusedWords(res), again: res.reason === 'not_delivered' });
      } catch (err) {
         // The words stay on the screen. A second press cannot send it twice: the server lets one through in 12 hours.
         if (alive.current) setState({ at: 'open', draft, note: `We don’t know if it went out. (${errorWords(err)})` });
      }
   };

   const busy = state.at === 'sending';
   return (
      <div className="bento-update" data-testid="update-box">
         {state.at === 'closed' ? (
            seen?.fresh ? (
               <BentoState tone="good">{seen.words}. You can send the next one {UPDATE_HOURS} hours after it.</BentoState>
            ) : (
               <div className="bento-update-row">
                  <button className="bento-btn" onClick={() => void open()} type="button">
                     <Send aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     Send an update
                  </button>
                  <span className="bento-dim">{seen ? `${seen.words}.` : 'You see the words before anything goes out.'}</span>
               </div>
            )
         ) : state.at === 'loading' ? (
            <div aria-busy="true" aria-label="Writing the update">
               <span className="bento-wait h-[180px]" />
            </div>
         ) : state.at === 'no' ? (
            <div className="bento-update-row" role="status">
               <BentoState tone="warn">{state.words}</BentoState>
               {state.again ? (
                  <button className="bento-btn" onClick={() => void open()} type="button">
                     Try again
                  </button>
               ) : null}
            </div>
         ) : state.at === 'sent' ? (
            <p role="status">
               <BentoState tone="good">Sent by {waysWords(state.ways)}.</BentoState>
            </p>
         ) : (
            <form
               onSubmit={(e) => {
                  e.preventDefault();
                  void send(state.draft);
               }}
            >
               <label className="bento-update-label" htmlFor={box}>
                  What {name} will read. You can change it.
               </label>
               <textarea
                  className="bento-field bento-update-text"
                  disabled={busy}
                  id={box}
                  maxLength={1500}
                  onChange={(e) => setText(e.target.value)}
                  rows={Math.min(16, Math.max(8, state.draft.text.split('\n').length + 3))}
                  value={text}
               />
               <p className="bento-dim">
                  Goes by {waysWords(state.draft.ways)}.{state.draft.button ? ` Under it is a button: “${state.draft.button}”.` : ''}
                  {state.draft.messenger_closed_hours ? ` Not by Messenger: they last wrote there ${daysWords(state.draft.messenger_closed_hours)} ago, and Facebook allows 7 days.` : ''}
               </p>
               {'note' in state && state.note ? (
                  <p role="alert">
                     <BentoState tone="warn">{state.note}</BentoState>
                  </p>
               ) : null}
               <div className="bento-update-row">
                  <button className="bento-btn" data-kind="ink" disabled={busy || text.trim().length < 10} type="submit">
                     <Send aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     {busy ? 'Sending' : 'Send it'}
                  </button>
                  <button className="bento-btn" disabled={busy} onClick={() => setState({ at: 'closed' })} type="button">
                     Cancel
                  </button>
               </div>
            </form>
         )}
      </div>
   );
}

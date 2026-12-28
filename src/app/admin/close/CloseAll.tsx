import { ArrowRight, Send, Sparkles } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { type AllCount, goesByWords, leftOutWords, nightWords } from '@/app/admin/close/closeModel';

import type { ClosePerson } from '../../../../supabase/functions/_shared/closePeople';

// The one button for everybody (George, 2026-12-27: "an overall button on that page so AI can contact all of them and get
// them to finish"). It names everyone first and says who is left out and why. Two ways to go on: our AI sends the words on
// the cards, or the real Claude writes to each one in its own words. Nothing goes out before a second press.

export type AllState =
   | { at: 'idle' | 'checking' | 'sure' }
   /** `people` = who it is for, as named before the press: the list itself gets shorter with every message sent. */
   | { at: 'running'; done: number; people: ClosePerson[] }
   | { at: 'done'; words: string; ok: boolean };

type Props = {
   state: AllState;
   people: ClosePerson[];
   leftOut: AllCount;
   aiName: string;
   now: number;
   /** null = this admin has no Claude on the computer. */
   claudeLink: string | null;
   onOpen: () => void;
   onYes: () => void;
   onNo: () => void;
};

export default function CloseAll({ state, people: listed, leftOut, aiName, now, claudeLink, onOpen, onYes, onNo }: Props) {
   const people = state.at === 'running' ? state.people : listed;
   const n = people.length;
   if (state.at === 'idle' || state.at === 'checking') {
      const checking = state.at === 'checking';
      return (
         <div className="bento-close-all" data-testid="close-all">
            <button className="bento-btn" data-kind="ink" disabled={checking} onClick={onOpen} type="button">
               <Send aria-hidden className="size-[18px]" strokeWidth={2.6} />
               {checking ? 'Checking everyone first…' : n ? `Write to all ${n} who have to finish` : 'Write to everyone who has to finish'}
            </button>
         </div>
      );
   }
   if (state.at === 'done')
      return (
         <div className="bento-close-all" data-testid="close-all">
            <BentoState tone={state.ok ? 'good' : 'bad'}>
               <span role={state.ok ? 'status' : 'alert'}>{state.words}</span>
            </BentoState>
         </div>
      );

   const running = state.at === 'running';
   const night = nightWords(now);
   const out = leftOutWords(leftOut, aiName);
   return (
      <div aria-label="Write to everyone" className="bento-close-all" data-open="" data-testid="close-all" role="group">
         <p className="bento-close-all-who">
            {n ? (
               <>
                  <b>{n === 1 ? '1 person gets' : `${n} people get`} a message:</b> {people.map((p) => p.first).join(', ')}.
               </>
            ) : (
               <b>Nobody to write to right now.</b>
            )}
         </p>
         {n && !running ? <p>{goesByWords(people)}</p> : null}
         {out && !running ? <p className="bento-dim">{out}</p> : null}
         {n && night ? <p className="bento-close-all-night">{night}</p> : null}
         <div className="bento-close-all-ways">
            {n ? (
               <button className="bento-btn" data-kind="ink" disabled={running} onClick={onYes} type="button">
                  {running ? `Sent ${state.done} of ${n}…` : `Yes, send to ${n}`}
                  {running ? null : <ArrowRight aria-hidden className="size-[18px]" strokeWidth={2.6} />}
               </button>
            ) : null}
            {n && claudeLink && !running ? (
               <a className="bento-btn" href={claudeLink}>
                  <Sparkles aria-hidden className="size-[18px]" strokeWidth={2.6} />
                  Let Claude write them
               </a>
            ) : null}
            <button className="bento-btn" disabled={running} onClick={onNo} type="button">
               {n ? 'No' : 'Close'}
            </button>
         </div>
         {n && !running ? (
            <p className="bento-dim">
               {`"Yes" sends the words on their cards, and ${aiName} reminds them again.`}
               {claudeLink ? ' Claude reads each person, writes its own words, and shows you all of them before it sends.' : ''}
            </p>
         ) : null}
      </div>
   );
}

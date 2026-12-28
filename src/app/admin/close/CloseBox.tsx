'use client';

import { useEffect, useMemo, useState } from 'react';

import { ArrowRight, RefreshCw } from 'lucide-react';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/close.css';
import '@/app/admin/bento/requests.css';
import { useCallFaces } from '@/app/admin/CallFaces';
import CloseAll, { type AllState } from '@/app/admin/close/CloseAll';
import CloseCard from '@/app/admin/close/CloseCard';
import {
   checkedWords,
   countsOf,
   headline,
   inAll,
   joinedWords,
   keepLocals,
   kindOf,
   leftOutOf,
   type Local,
   type Note,
   tintOf
} from '@/app/admin/close/closeModel';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

import type { AskAnswer, AskTurn, CloseBoard, ClosePerson } from '../../../../supabase/functions/_shared/closePeople';

// Admin → Home, "Who is close to a loan" (George, 2026-12-27: "10x simpler … click buttons, send questions, or see the
// AI will do it and be like okay that is being done"). One bento card per person, in three shelves: almost done (big),
// on the way (small, folded), just started or quiet (faces). Every card has ONE next thing. The list is worked out
// every 6 hours; "Check now" does it at once. All data and every action come in from outside.

export type CloseBoxProps = {
   /** null = not here yet. */
   board: CloseBoard | null;
   failed: boolean;
   checking: boolean;
   /** "Claude" or "our AI". */
   aiName: string;
   onCheckNow: () => void;
   /** `everyone` = from the button for everybody. */
   onStart: (userId: string, everyone?: boolean) => Promise<{ ok: boolean; words?: string; at?: string | null }>;
   onStop: (userId: string) => Promise<{ ok: boolean; words?: string }>;
   onAsk: (userId: string, turns: AskTurn[]) => Promise<AskAnswer>;
   onSendDraft: (userId: string, text: string) => Promise<{ ok: boolean; words?: string }>;
   /** The real Claude app with this person ready. null = not for this viewer. */
   openInClaude?: (userId: string) => string | null;
   /** The real Claude app, ready to write to everybody. null = not for this viewer. */
   allInClaude?: string | null;
   /** Admin → Stuck people. */
   onOpenList: () => void;
   /** For tests and the look check: the clock, and pictures without the server. */
   now?: number;
   faces?: Record<string, AdminCallFace>;
};

/**
 * Three new people and three on the way, the rest behind "Show all" (George, 2026-12-27: Home was too long). "Almost done"
 * is never cut: the server puts six there at most, and each of them has a button.
 */
const FIRST = 3;
/** The small faces at the bottom: one line of them. */
const LATER_FIRST = 12;
const NO_IDS: string[] = [];
/** Older than this, the button for everybody looks again before it names anyone. */
const FRESH_MS = 30 * 60_000;
/** Messages of that button side by side. */
const AT_ONCE = 4;

export default function CloseBox(props: CloseBoxProps) {
   const { board, failed, checking, aiName } = props;
   const now = props.now ?? Date.now();
   const [locals, setLocals] = useState<Record<string, Local>>({});
   const [notes, setNotes] = useState<Record<string, Note>>({});
   const [busy, setBusy] = useState<Record<string, boolean>>({});
   const [askFor, setAskFor] = useState<string | null>(null);
   const [allLater, setAllLater] = useState(false);
   const [allNew, setAllNew] = useState(false);
   const [allSoon, setAllSoon] = useState(false);
   const [picked, setPicked] = useState<string | null>(null);
   const [toAll, setToAll] = useState<AllState>({ at: 'idle' });

   // A fresh list knows what was pressed: what we remembered here is dropped.
   const readAt = board?.readAt;
   useEffect(() => {
      setLocals((had) => keepLocals(had, readAt));
      setNotes({});
      // It asked for this look: now it can name them. Messages on their way go on.
      setToAll((s) => (s.at === 'running' ? s : { at: s.at === 'checking' ? 'sure' : 'idle' }));
   }, [readAt]);
   useEffect(() => {
      if (failed && !checking) setToAll((s) => (s.at === 'checking' ? { at: 'idle' } : s));
   }, [failed, checking]);

   const people = useMemo(() => board?.people ?? [], [board]);
   const lanes = useMemo(
      () => ({
         now: people.filter((p) => p.lane === 'now'),
         fresh: people.filter((p) => p.lane === 'new'),
         soon: people.filter((p) => p.lane === 'soon'),
         later: people.filter((p) => p.lane === 'later')
      }),
      [people]
   );
   const needsUs = (p: ClosePerson) => kindOf(p, locals[p.userId]) === 'you';
   // Never behind "Show all": the ones that need us, and a card somebody is busy with here.
   const stays = (p: ClosePerson) => needsUs(p) || !!locals[p.userId] || !!notes[p.userId] || !!busy[p.userId] || askFor === p.userId;
   const firstOnes = (list: ClosePerson[], all: boolean, n: number) => (all ? list : list.filter((p, i) => i < n || stays(p)));
   const newShown = firstOnes(lanes.fresh, allNew, FIRST);
   const soonShown = firstOnes(lanes.soon, allSoon, FIRST);
   const laterShown = firstOnes(lanes.later, allLater, LATER_FIRST);
   // Only the faces on screen are asked for.
   const shownIds = useMemo(
      () => [...lanes.now, ...newShown, ...soonShown, ...laterShown].map((p) => p.userId),
      [lanes, newShown, soonShown, laterShown]
   );
   const loaded = useCallFaces(props.faces ? NO_IDS : shownIds);
   const faces = props.faces ?? loaded;

   const busyOn = (id: string, on: boolean) => setBusy((all) => ({ ...all, [id]: on }));
   const noteOn = (id: string, note: Note | null) =>
      setNotes((all) => {
         const next = { ...all };
         if (note) next[id] = note;
         else delete next[id];
         return next;
      });
   /** One press: the AI sends the words and keeps following up. True when it went out. */
   const start = async (p: ClosePerson, everyone = false): Promise<boolean> => {
      if (busy[p.userId]) return false;
      busyOn(p.userId, true);
      noteOn(p.userId, null);
      try {
         const res = await (everyone ? props.onStart(p.userId, true) : props.onStart(p.userId));
         if (res.ok) {
            setLocals((all) => ({ ...all, [p.userId]: { at: 'started', when: res.at ?? null, pressed: props.now ?? Date.now() } }));
            return true;
         }
         noteOn(p.userId, { tone: 'bad', words: `It did not go out. ${res.words ?? 'You can try again.'}` });
      } catch {
         noteOn(p.userId, { tone: 'bad', words: `We do not know if it went out. Look at ${p.first}'s Messenger before you press again.` });
      } finally {
         busyOn(p.userId, false);
      }
      return false;
   };
   const stop = async (p: ClosePerson) => {
      if (busy[p.userId]) return;
      busyOn(p.userId, true);
      noteOn(p.userId, null);
      try {
         const res = await props.onStop(p.userId);
         if (res.ok) setLocals((all) => ({ ...all, [p.userId]: { at: 'stopped', pressed: props.now ?? Date.now() } }));
         else noteOn(p.userId, { tone: 'bad', words: `It was not stopped. ${res.words ?? 'You can try again.'}` });
      } catch {
         noteOn(p.userId, { tone: 'bad', words: 'It was not stopped. You can try again.' });
      } finally {
         busyOn(p.userId, false);
      }
   };

   const forAll = people.filter((p) => inAll(p, locals[p.userId]));
   const openAll = () => {
      if (board && now - Date.parse(board.readAt) <= FRESH_MS) return setToAll({ at: 'sure' });
      setToAll({ at: 'checking' });
      props.onCheckNow();
   };
   const sendAll = async () => {
      const list = [...forAll];
      const missed: string[] = [];
      let next = 0;
      let done = 0;
      setToAll({ at: 'running', done, people: list });
      const work = async () => {
         while (next < list.length) {
            const p = list[next++];
            if (!(await start(p, true))) missed.push(p.first);
            done += 1;
            setToAll({ at: 'running', done, people: list });
         }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      const sent = list.length - missed.length;
      setToAll({
         at: 'done',
         ok: !missed.length,
         words: missed.length ? `${sent} sent. Not sent: ${missed.join(', ')}. Look at their cards.` : `Done. ${sent} got a message.`
      });
   };

   const card = (p: ClosePerson, size: 'big' | 'small', startOpen = false) => (
      <CloseCard
         aiName={aiName}
         askOpen={askFor === p.userId}
         busy={!!busy[p.userId]}
         claudeLink={props.openInClaude?.(p.userId) ?? null}
         face={faces[p.userId]}
         key={p.userId}
         local={locals[p.userId]}
         note={notes[p.userId]}
         now={now}
         onAsk={props.onAsk}
         onAskToggle={() => setAskFor((id) => (id === p.userId ? null : p.userId))}
         onSendDraft={props.onSendDraft}
         onStart={() => void start(p)}
         onStop={() => void stop(p)}
         person={p}
         size={size}
         startOpen={startOpen}
         trailIds={shownIds}
      />
   );
   const pickedLater = lanes.later.find((p) => p.userId === picked);
   const pickedNew = lanes.fresh.find((p) => p.userId === picked);
   const newOthers = board?.newOthers ?? 0;

   return (
      <section aria-labelledby="close-title" className="bento bento-close ph-no-capture" data-clarity-mask="true" data-testid="close-box">
         <div className="bento-close-top">
            <img alt="" className="bento-close-hippo" height={96} src="/admin/moodeng-hello.webp" width={72} />
            <div className="bento-close-head">
               <p className="bento-close-label">
                  <BentoIcon inline name="sprout" size={22} />
                  Who is close to a loan
               </p>
               <h3 id="close-title">
                  {!board
                     ? failed
                        ? 'This list did not load.'
                        : 'Looking at everyone…'
                     : people.length
                       ? headline(countsOf(people, locals), aiName)
                       : 'Nobody is on the way to a loan right now.'}
               </h3>
               {board ? (
                  <p className="bento-dim" data-testid="close-checked">
                     {checking ? 'Checking now…' : checkedWords(board, now)}
                  </p>
               ) : null}
            </div>
            <button className="bento-btn" disabled={checking || (!board && !failed)} onClick={props.onCheckNow} type="button">
               <RefreshCw
                  aria-hidden
                  className={`size-[18px] ${checking ? 'animate-spin motion-reduce:animate-none' : ''}`}
                  strokeWidth={2.6}
               />
               {checking ? 'Checking…' : !board && failed ? 'Try again' : 'Check now'}
            </button>
         </div>
         {failed && board ? (
            <BentoState className="bento-close-warn" tone="bad">
               <span role="alert">The last check did not work. This is the list from before. Press "Check now" to try again.</span>
            </BentoState>
         ) : null}

         {!board ? (
            failed ? null : (
               <div aria-busy="true" aria-label="Loading who is close to a loan" className="bento-tray bento-close-grid" data-lane="now">
                  {[0, 1, 2].map((i) => (
                     <span className="bento-wait h-[230px]" key={i} />
                  ))}
               </div>
            )
         ) : !people.length ? (
            <div className="bento-tray">
               <div className="bento-box bento-close-none">
                  <img alt="" height={120} src="/admin/moodeng-hello.webp" width={90} />
                  <p>
                     When somebody starts, their card shows up here.
                     {newOthers > 0 ? (
                        <span className="bento-dim bento-close-next" data-testid="close-new-others">
                           {newOthers} signed up since yesterday and {newOthers === 1 ? 'is' : 'are'} not in this list: we said no, they
                           look like a no, or there is nothing left to do.
                        </span>
                     ) : null}
                  </p>
               </div>
            </div>
         ) : (
            <div className="bento-tray bento-close-tray">
               <CloseAll
                  aiName={aiName}
                  claudeLink={props.allInClaude ?? null}
                  leftOut={leftOutOf(people, locals)}
                  now={now}
                  onNo={() => setToAll({ at: 'idle' })}
                  onOpen={openAll}
                  onYes={() => void sendAll()}
                  people={forAll}
                  state={toAll}
               />
               {lanes.now.length ? (
                  <section aria-labelledby="close-now" data-testid="close-lane-now">
                     <div className="bento-close-lane">
                        <h4 id="close-now">
                           Almost done <b>{lanes.now.length}</b>
                        </h4>
                     </div>
                     <div className="bento-close-grid" data-lane="now">
                        {lanes.now.map((p) => card(p, 'big'))}
                     </div>
                  </section>
               ) : null}
               <section aria-labelledby="close-new" data-testid="close-lane-new">
                  <div className="bento-close-lane">
                     <h4 id="close-new">
                        New since yesterday <b>{lanes.fresh.length}</b>
                     </h4>
                  </div>
                  {lanes.fresh.length ? (
                     <ul className="bento-close-rows">
                        {newShown.map((p) => (
                           <li key={p.userId}>
                              <button
                                 aria-pressed={picked === p.userId}
                                 className="bento-close-row"
                                 onClick={() => setPicked((id) => (id === p.userId ? null : p.userId))}
                                 type="button"
                              >
                                 <BentoPhoto
                                    className={`bento-close-photo bento-close-tint-${tintOf(p.userId)}`}
                                    face={faces[p.userId]}
                                    name={p.name}
                                 />
                                 <span>
                                    <b>{p.first}</b>
                                    {p.joined ? (
                                       <span className="bento-dim">
                                          <span className="sr-only"> signed up</span> {joinedWords(p.joined, now)}
                                       </span>
                                    ) : null}
                                    <span className="bento-close-next">{p.leftLine}</span>
                                    {needsUs(p) ? <BentoState tone="warn">Needs you</BentoState> : null}
                                 </span>
                              </button>
                           </li>
                        ))}
                     </ul>
                  ) : (
                     <p className="bento-dim bento-close-line">Nobody new is waiting.</p>
                  )}
                  {lanes.fresh.length > newShown.length || allNew ? (
                     <button
                        aria-expanded={allNew}
                        className="bento-link bento-close-line"
                        onClick={() => setAllNew((v) => !v)}
                        type="button"
                     >
                        {allNew ? 'Show fewer' : `Show all ${lanes.fresh.length}`}
                     </button>
                  ) : null}
                  {pickedNew ? (
                     <div className="bento-close-grid" data-lane="picked">
                        {card(pickedNew, 'small', true)}
                     </div>
                  ) : null}
                  {newOthers > 0 ? (
                     <p className="bento-dim bento-close-line" data-testid="close-new-others">
                        {newOthers} more signed up and {newOthers === 1 ? 'is' : 'are'} not in this list: we said no, they look like a no,
                        they did not answer for a day, or there is nothing left to do.
                     </p>
                  ) : null}
               </section>
               {lanes.soon.length ? (
                  <section aria-labelledby="close-soon" data-testid="close-lane-soon">
                     <div className="bento-close-lane">
                        <h4 id="close-soon">
                           On the way <b>{lanes.soon.length}</b>
                        </h4>
                     </div>
                     <div className="bento-close-grid" data-lane="soon">
                        {soonShown.map((p) => card(p, 'small'))}
                     </div>
                     {lanes.soon.length > soonShown.length || allSoon ? (
                        <button
                           aria-expanded={allSoon}
                           className="bento-link bento-close-line"
                           onClick={() => setAllSoon((v) => !v)}
                           type="button"
                        >
                           {allSoon ? 'Show fewer' : `Show all ${lanes.soon.length}`}
                        </button>
                     ) : null}
                  </section>
               ) : null}
               {lanes.later.length ? (
                  <section aria-labelledby="close-later" data-testid="close-lane-later">
                     <div className="bento-close-lane">
                        <h4 id="close-later">
                           Just started, or quiet <b>{lanes.later.length}</b>
                        </h4>
                     </div>
                     <ul className="bento-close-faces">
                        {laterShown.map((p) => (
                           <li key={p.userId}>
                              <button
                                 aria-label={`${p.name}. ${p.leftLine}${needsUs(p) ? '. Needs you' : ''}`}
                                 aria-pressed={picked === p.userId}
                                 className="bento-close-face"
                                 onClick={() => setPicked((id) => (id === p.userId ? null : p.userId))}
                                 type="button"
                              >
                                 <BentoPhoto
                                    className={`bento-close-photo bento-close-tint-${tintOf(p.userId)}`}
                                    face={faces[p.userId]}
                                    name={p.name}
                                 />
                                 <span>{p.first}</span>
                                 {needsUs(p) ? <b className="bento-close-flag">Needs you</b> : null}
                              </button>
                           </li>
                        ))}
                        {lanes.later.length > laterShown.length || allLater ? (
                           <li className="bento-close-all">
                              <button aria-expanded={allLater} className="bento-link" onClick={() => setAllLater((v) => !v)} type="button">
                                 {allLater ? 'Show fewer' : `Show all ${lanes.later.length}`}
                              </button>
                           </li>
                        ) : null}
                     </ul>
                     {pickedLater ? (
                        <div className="bento-close-grid" data-lane="picked">
                           {card(pickedLater, 'small', true)}
                        </div>
                     ) : null}
                  </section>
               ) : null}
            </div>
         )}
         {board || failed ? (
            <button className="bento-link bento-close-list" onClick={props.onOpenList} type="button">
               Open the full list
               <ArrowRight aria-hidden className="size-[18px]" strokeWidth={2.4} />
            </button>
         ) : null}
      </section>
   );
}

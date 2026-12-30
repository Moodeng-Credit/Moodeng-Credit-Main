import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { type LastMove, LIFT, MOVE, moveBox, moveSrc, nextMove, nextNewcomers } from '@/components/aboutYou/familyMoves';
import {
   type CastMember,
   familyFromHome,
   familyOnStage,
   type Home,
   nextCast,
   PEOPLE,
   type PersonKey
} from '@/components/aboutYou/familyPeople';
import '@/components/aboutYou/familyStage.css';
import { useFilmStill, wantsStill } from '@/components/waiting/filmLoad';
import { filmAnimation } from '@/components/waiting/filmTimeline';

import type { AboutGender } from '@/lib/aboutYou';

const LEAVE_MS = 160;
const HOP_MS = 260;
const HOP_GAP_MS = 70;
const FETCH_AFTER_MS = 1200;

/** Nearer to us = drawn later: the back row (further out is further behind), you, then the kids (smaller in front). */
const depth = ({ key, row, order }: CastMember) =>
   row === 'back' ? 20 - order : row === 'you' ? 30 : 140 - Math.round(PEOPLE[key].height);

const onVisibility = (changed: () => void) => {
   document.addEventListener('visibilitychange', changed);
   return () => document.removeEventListener('visibilitychange', changed);
};
const pageHidden = () => document.hidden;

/**
 * `wave` counts the taps on the numbers. `newcomers` have not moved yet. `moving.shown`: the sheet is there and covers the
 * still. `moving.asked`: they tapped this person themselves.
 */
type Stage = {
   answers: string;
   wave: number;
   cast: CastMember[];
   newcomers: PersonKey[];
   moving: { key: PersonKey; shown: boolean; asked?: boolean } | null;
};

/** One movement, laid exactly over the still picture. Invisible until its sheet is on the phone. */
function Movement({
   person,
   shown,
   paused,
   leaving,
   onReady,
   onEnd,
   onFail
}: {
   person: PersonKey;
   shown: boolean;
   paused: boolean;
   leaving: boolean;
   onReady: () => void;
   onEnd: () => void;
   onFail: () => void;
}) {
   const animationPlayState = paused ? 'paused' : 'running';
   const lifts = shown && person === 'kid2' && !leaving;
   return (
      <span
         className={`fs-move${leaving ? ' is-out' : ''}`}
         data-move={shown ? (paused ? 'paused' : 'playing') : 'loading'}
         style={{
            ...moveBox(person),
            opacity: shown ? undefined : 0,
            ...(lifts && { animation: `${LIFT.name} ${MOVE.totalMs}ms`, animationPlayState })
         }}
      >
         <img
            alt=""
            decoding="sync"
            draggable={false}
            onAnimationEnd={onEnd}
            onError={onFail}
            onLoad={onReady}
            src={moveSrc(person)}
            style={shown ? { animation: filmAnimation(MOVE, false), animationPlayState } : undefined}
         />
      </span>
   );
}

/** Either the two numbers of "About you", or who is at home, counted apart. */
type Props = { gender: AboutGender | null } & (
   | { kids: number | null; others: number | null; home?: undefined }
   | { home: Home; kids?: undefined; others?: undefined }
);

/**
 * The family on "About you": you in the middle, and a kid or a relative hops in for each one they tap, so the group
 * grows and shrinks with the numbers. Now and then one of them moves. Decoration only: the number buttons already say everything.
 */
export default function FamilyStage({ gender, kids = null, others = null, home }: Props) {
   const { people, scale } = home ? familyFromHome({ gender, ...home }) : familyOnStage({ gender, kids, others });
   const answers = home ? [gender, home.kids, home.partner, home.parents, home.otherFamily].join('/') : `${gender}/${kids}/${others}`;
   // Until Woman or Man is tapped, the silhouette stands in the middle instead of you.
   const known = gender ? people : people.slice(1);
   const [stage, setStage] = useState<Stage>(() => ({
      answers,
      wave: 0,
      cast: nextCast([], known),
      newcomers: nextNewcomers([], [], known),
      moving: null
   }));
   // Nobody hops in as an empty frame: a picture moves only once it is on the phone.
   const [loaded, setLoaded] = useState<ReadonlySet<PersonKey>>(new Set());

   // A sheet that could not be fetched is not asked for again: that person stands still.
   const [noSheet, setNoSheet] = useState<ReadonlySet<PersonKey>>(new Set());
   // The wave (and the people in it) whose hops are over.
   const [landed, setLanded] = useState('');
   const last = useRef<LastMove | null>(null);
   const still = useFilmStill();
   const hidden = useSyncExternalStore(onVisibility, pageHidden, () => false);

   if (stage.answers !== answers) {
      const newcomers = nextNewcomers(stage.newcomers, stage.cast, known);
      setStage({
         answers,
         wave: stage.wave + 1,
         cast: nextCast(stage.cast, known),
         newcomers,
         // Someone on the way out who is counted again hops in anew, and moves after that.
         moving: stage.moving && newcomers.includes(stage.moving.key) ? null : stage.moving
      });
   } else if (still && stage.moving && !stage.moving.asked) setStage({ ...stage, moving: null });

   const { cast, newcomers, moving, wave } = stage;
   const someoneLeaves = cast.some(({ leaving }) => leaving);
   useEffect(() => {
      if (!someoneLeaves) return undefined;
      const timer = window.setTimeout(
         () =>
            setStage((now) => {
               const stay = now.cast.filter(({ leaving }) => !leaving);
               return { ...now, cast: stay, moving: stay.some(({ key }) => key === now.moving?.key) ? now.moving : null };
            }),
         LEAVE_MS
      );
      return () => window.clearTimeout(timer);
   }, [someoneLeaves, answers]);

   const here = cast.filter(({ key, leaving }) => !leaving && loaded.has(key));
   const hops = `${wave}:${here.map(({ key }) => key).join()}`;
   const lastHop = Math.max(0, ...here.filter(({ key }) => newcomers.includes(key)).map(({ wait }) => wait));
   useEffect(() => {
      const timer = window.setTimeout(() => setLanded(hops), HOP_MS + lastHop * HOP_GAP_MS);
      return () => window.clearTimeout(timer);
      // Only a new hop starts the wait again, not a newcomer who has had their movement (that changes lastHop).
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [hops]);
   const calm = landed === hops && !someoneLeaves && !hidden;

   // One at a time: the next movement is picked when the last one is over and everybody stands.
   const canMove = here
      .filter(({ key }) => !noSheet.has(key))
      .map(({ key }) => key)
      .join();
   useEffect(() => {
      if (!calm || still || moving || !canMove) return undefined;
      const next = nextMove({ people: canMove.split(',') as PersonKey[], newcomers, last: last.current, now: Date.now() });
      if (!next) return undefined;
      const { key, repeat, inMs } = next;
      const timer = window.setTimeout(() => {
         last.current = { key, repeat, endedAt: Date.now() + MOVE.totalMs };
         setStage((now) => ({ ...now, newcomers: now.newcomers.filter((one) => one !== key), moving: { key, shown: false } }));
      }, inMs);
      return () => window.clearTimeout(timer);
   }, [calm, still, moving, canMove, newcomers]);

   // A tap on someone: they do their movement now, whoever's turn it was. Also with motion off or Data Saver on, because
   // this one small movement is what the person just asked for.
   const tapped = (key: PersonKey) => {
      if (noSheet.has(key) || !loaded.has(key)) return;
      setStage((now) => {
         const there = now.cast.some((one) => one.key === key && !one.leaving);
         if (!there || now.moving?.key === key) return now;
         last.current = { key, repeat: true, endedAt: Date.now() + MOVE.totalMs };
         return { ...now, newcomers: now.newcomers.filter((one) => one !== key), moving: { key, shown: false, asked: true } };
      });
   };

   const moveOver = () => {
      if (last.current) last.current.endedAt = Date.now();
      setStage((now) => ({ ...now, moving: null }));
   };

   // The others are fetched a moment after the screen opened, so that a tap shows them at once.
   useEffect(() => {
      if (wantsStill()) return undefined;
      const timer = window.setTimeout(() => {
         Object.values(PEOPLE).forEach(({ src }) => {
            new Image().src = src;
         });
      }, FETCH_AFTER_MS);
      return () => window.clearTimeout(timer);
   }, []);

   const you = people[0];
   const shape = PEOPLE['you-woman'];

   return (
      <div aria-hidden="true" className="fs-hold bg-white dark:bg-dv2-card">
         <div className="fs-stage bg-[#F8F4FC] dark:bg-dv2-card-tint" data-testid="family-stage">
            {still && !moving?.asked ? null : <style>{`${MOVE.css} ${LIFT.css}`}</style>}
            <div className="fs-group" style={{ transform: `scale(${scale})` }}>
               <span
                  className={`fs-spot fs-shape${gender && loaded.has(you.key) ? ' is-off' : ''}`}
                  style={
                     {
                        width: shape.height * shape.ratio,
                        height: shape.height,
                        transform: `translateX(calc(-50% + ${you.x}px))`,
                        '--fs-shape': `url(${shape.src})`
                     } as CSSProperties
                  }
               />
               {cast.map((member) => {
                  const { src, height, ratio } = PEOPLE[member.key];
                  const state = member.leaving ? ' is-out' : loaded.has(member.key) ? ' is-in' : '';
                  const move = moving?.key === member.key ? moving : null;
                  return (
                     <span
                        className={`fs-spot fs-${member.row}`}
                        data-person={member.key}
                        key={member.key}
                        onClick={() => tapped(member.key)}
                        style={{ transform: `translateX(calc(-50% + ${member.x}px))`, zIndex: depth(member) }}
                     >
                        <img
                           alt=""
                           className={`fs-person${state}`}
                           decoding="sync"
                           draggable={false}
                           height={height}
                           onLoad={() => setLoaded((now) => (now.has(member.key) ? now : new Set(now).add(member.key)))}
                           src={src}
                           style={{
                              width: height * ratio,
                              height,
                              animationDelay: member.leaving ? undefined : `${member.wait * HOP_GAP_MS}ms`,
                              visibility: move?.shown ? 'hidden' : undefined
                           }}
                           width={Math.round(height * ratio)}
                        />
                        {move ? (
                           <Movement
                              leaving={member.leaving}
                              onEnd={moveOver}
                              onFail={() => {
                                 setNoSheet((now) => new Set(now).add(member.key));
                                 moveOver();
                              }}
                              onReady={() => setStage((now) => (now.moving ? { ...now, moving: { ...now.moving, shown: true } } : now))}
                              paused={!calm && move.asked !== true}
                              person={member.key}
                              shown={move.shown}
                           />
                        ) : null}
                     </span>
                  );
               })}
            </div>
         </div>
      </div>
   );
}

import { type CSSProperties, useEffect, useState } from 'react';

import { type CastMember, familyOnStage, nextCast, PEOPLE, type PersonKey } from '@/components/aboutYou/familyPeople';
import '@/components/aboutYou/familyStage.css';
import { wantsStill } from '@/components/waiting/filmLoad';

import type { AboutGender } from '@/lib/aboutYou';

const LEAVE_MS = 160;
const FETCH_AFTER_MS = 1200;

/** Nearer to us = drawn later: the back row (further out is further behind), you, then the kids (smaller in front). */
const depth = ({ key, row, order }: CastMember) =>
   row === 'back' ? 20 - order : row === 'you' ? 30 : 140 - Math.round(PEOPLE[key].height);

/**
 * The family on "About you": you in the middle, and a kid or a relative hops in for each one they tap, so the group
 * grows and shrinks with the numbers. Decoration only: the number buttons already say everything.
 */
export default function FamilyStage({ gender, kids, others }: { gender: AboutGender | null; kids: number | null; others: number | null }) {
   const { people, scale } = familyOnStage({ gender, kids, others });
   const answers = `${gender}/${kids}/${others}`;
   // Until Woman or Man is tapped, the silhouette stands in the middle instead of you.
   const known = gender ? people : people.slice(1);
   const [stage, setStage] = useState(() => ({ answers, cast: nextCast([], known) }));
   // Nobody hops in as an empty frame: a picture moves only once it is on the phone.
   const [loaded, setLoaded] = useState<ReadonlySet<PersonKey>>(new Set());

   if (stage.answers !== answers) setStage({ answers, cast: nextCast(stage.cast, known) });

   const { cast } = stage;
   const someoneLeaves = cast.some(({ leaving }) => leaving);
   useEffect(() => {
      if (!someoneLeaves) return undefined;
      const timer = window.setTimeout(() => setStage((now) => ({ ...now, cast: now.cast.filter(({ leaving }) => !leaving) })), LEAVE_MS);
      return () => window.clearTimeout(timer);
   }, [someoneLeaves, answers]);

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
                  return (
                     <span
                        className={`fs-spot fs-${member.row}`}
                        data-person={member.key}
                        key={member.key}
                        style={{ transform: `translateX(calc(-50% + ${member.x}px))`, zIndex: depth(member) }}
                     >
                        <img
                           alt=""
                           className={`fs-person${state}`}
                           draggable={false}
                           height={height}
                           onLoad={() => setLoaded((now) => (now.has(member.key) ? now : new Set(now).add(member.key)))}
                           src={src}
                           style={{ width: height * ratio, height, animationDelay: member.leaving ? undefined : `${member.wait * 70}ms` }}
                           width={Math.round(height * ratio)}
                        />
                     </span>
                  );
               })}
            </div>
         </div>
      </div>
   );
}

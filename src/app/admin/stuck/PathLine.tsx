'use client';

import { Check, Clock, Eye, type LucideIcon } from 'lucide-react';

import '@/app/admin/bento/path.css';
import type { StepKey } from '@/app/admin/stuck/stuckModel';

import { PATH_KEYS, type PathDot, pathLabel, type PathState, type PersonPath } from '../../../../supabase/functions/_shared/personPath';

// The line of dots (George, 2026-12-27): every part of the way to a loan, each its own colour and its name under it.
// Filled with a tick = finished. Red with a "!" = they still have to do it. Clock = being checked. Eye = one of us must look.
// Small and pale = not asked yet. The dot they stand on is bigger, its name is bold and says how long.
// Rules: supabase/functions/_shared/personPath.ts. Look: bento/path.css.

const ICON: Partial<Record<PathState, LucideIcon>> = { done: Check, checking: Clock, person: Eye };
export const STATE_WORDS: Record<PathState, string> = {
   done: 'done',
   missing: 'missing',
   checking: 'being checked',
   person: 'needs one of us',
   later: 'comes later',
   none: 'not needed'
};
export const dotWords = (d: PathDot) => `${d.name}: ${STATE_WORDS[d.state]}${d.words ? `, ${d.words}` : ''}`;

export function PathMark({ dot, here = false }: { dot: { key: PathDot['key'] | 'plain'; state: PathState }; here?: boolean }) {
   const Icon = ICON[dot.state];
   return (
      <span className="bento-path-dot" data-dot={dot.key} data-here={here ? '' : undefined} data-state={dot.state}>
         {Icon ? <Icon aria-hidden strokeWidth={3.2} /> : null}
      </span>
   );
}

type LineProps = {
   path: PersonPath;
   /** "5 days": how long they have stood on their dot. */
   waiting?: string;
   late?: boolean;
   /** Dots that open something: the missing ones, on a page that has their buttons (MissingItems.tsx). */
   opens?: ReadonlySet<PathDot['key']>;
   onDot?: (key: PathDot['key']) => void;
};

/** One person's line. For a screen reader it is one sentence; a mouse gets the words of each dot. */
export function PathLine({ path, waiting = '', late = false, opens, onDot }: LineProps) {
   const here = path.dots.find((d) => d.here);
   const open = path.dots.filter((d) => !d.here && (d.state === 'missing' || d.state === 'person' || d.state === 'checking'));
   return (
      <span className="bento-path" data-testid="path-line">
         <span className="sr-only">
            {path.done} of {path.total} done.
            {here ? ` Stands on ${dotWords(here)}${waiting ? `, for ${waiting}` : ''}.` : ''}
            {open.length ? ` Also open: ${open.map(dotWords).join('; ')}.` : ''}
         </span>
         <span aria-hidden className="bento-path-dots">
            {path.dots.map((d) => {
               const stop = {
                  className: 'bento-path-stop',
                  'data-here': d.here ? '' : undefined,
                  'data-state': d.state,
                  title: dotWords(d)
               };
               const inside = (
                  <>
                     <PathMark dot={d} here={d.here} />
                     <span className="bento-path-name">{d.label}</span>
                     {d.here && waiting ? (
                        <span className="bento-path-wait" data-late={late ? '' : undefined}>
                           {waiting}
                        </span>
                     ) : null}
                  </>
               );
               // A shortcut for a finger or a mouse: the same thing has its own button in words, for the keyboard too.
               return onDot && opens?.has(d.key) ? (
                  <button key={d.key} {...stop} onClick={() => onDot(d.key)} tabIndex={-1} type="button">
                     {inside}
                  </button>
               ) : (
                  <span key={d.key} {...stop}>
                     {inside}
                  </span>
               );
            })}
         </span>
      </span>
   );
}

const KEY: ReadonlyArray<[PathState, string]> = [
   ['done', 'Done'],
   ['missing', 'Missing'],
   ['checking', 'Being checked'],
   ['person', 'Needs one of us'],
   ['later', 'Comes later']
];
/** What the marks mean. */
export function PathKeyLine() {
   return (
      <p className="bento-path-key">
         {KEY.map(([state, words]) => (
            <span key={state}>
               <PathMark dot={{ key: 'plain', state }} />
               {words}
            </span>
         ))}
         <span>The big dot is where they stand, and how long.</span>
      </p>
   );
}

/** The same dots with how many people stand on each. A tap shows only them. */
export function PathCounts({
   steps,
   picked,
   onPick
}: {
   steps: Record<StepKey, number>;
   picked: StepKey | null;
   onPick: (step: StepKey | null) => void;
}) {
   return (
      <div aria-label="Where they stand" className="bento-path bento-path-counts" data-testid="path-counts" role="group">
         <div className="bento-path-dots">
            {PATH_KEYS.map((key) => {
               const n = steps[key];
               return (
                  <button
                     aria-label={`${pathLabel(key)}: ${n} ${n === 1 ? 'person' : 'people'}`}
                     aria-pressed={picked === key}
                     className="bento-path-stop"
                     data-empty={n ? undefined : ''}
                     disabled={!n && picked !== key}
                     key={key}
                     onClick={() => onPick(picked === key ? null : key)}
                     type="button"
                  >
                     <span className="bento-path-dot" data-count="" data-dot={key}>
                        {n}
                     </span>
                     <span className="bento-path-name">{pathLabel(key)}</span>
                  </button>
               );
            })}
         </div>
      </div>
   );
}

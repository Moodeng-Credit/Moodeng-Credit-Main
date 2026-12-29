'use client';

import { Check, Clock, Eye, type LucideIcon, X } from 'lucide-react';

import '@/app/admin/bento/path.css';
import { type Mark, MARK_WORDS, STOP_GROUPS, type StopGroup, type StopKey, stopWords } from '@/app/admin/stuck/pathStops';
import type { StepKey } from '@/app/admin/stuck/stuckModel';

import { PATH_KEYS, pathLabel } from '../../../../supabase/functions/_shared/personPath';

// The line of dots (George, 2026-12-27 and 28): the whole way to a loan in four parts, a dot for every step. The colour and
// the sign say one thing everywhere: green tick = we checked it and it is good, or our yes; plain purple = they did it,
// nobody judged it; red "!" = missing; red cross = it speaks against them; eye = one of us must look; clock = under way.
// A word under each name says the same. What holds them up has a pin; its number is on the button that explains it.
// Rules: pathStops.ts. Look: bento/path.css.

const ICON: Partial<Record<Mark, LucideIcon>> = { good: Check, bad: X, wait: Clock, look: Eye };

export function PathMark({ mark, here = false }: { mark: Mark; here?: boolean }) {
   const Icon = ICON[mark];
   return (
      <span aria-hidden className="bento-path-dot" data-here={here ? '' : undefined} data-mark={mark}>
         {Icon ? <Icon strokeWidth={3.2} /> : null}
      </span>
   );
}

type LineProps = {
   groups: readonly StopGroup[];
   done: number;
   total: number;
   /** "5 days": how long they have stood on their dot. */
   waiting?: string;
   late?: boolean;
   /** Dots that open something: the ones with a button (MissingItems.tsx). */
   opens?: ReadonlySet<StopKey>;
   onDot?: (key: StopKey) => void;
};

/** One person's line. For a screen reader it is a few sentences; a mouse gets the words of each dot. */
export function PathLine({ groups, done, total, waiting = '', late = false, opens, onDot }: LineProps) {
   const stops = groups.flatMap((g) => g.stops);
   const here = stops.find((s) => s.here);
   const open = stops.filter((s) => !s.here && s.pin);
   return (
      <span className="bento-path" data-testid="path-line">
         <span className="sr-only">
            {done} of {total} done.
            {here ? ` Stands on ${stopWords(here)}${waiting ? `, for ${waiting}` : ''}.` : ''}
            {open.length ? ` Also open: ${open.map(stopWords).join('; ')}.` : ''}
         </span>
         <span aria-hidden className="bento-path-groups">
            {groups.map((g) => (
               <span className="bento-path-group" data-group={g.key} key={g.key}>
                  <span className="bento-path-title">{g.label}</span>
                  <span className="bento-path-dots">
                     {g.stops.map((s) => {
                        const stop = {
                           className: 'bento-path-stop',
                           'data-here': s.here ? '' : undefined,
                           'data-key': s.key,
                           'data-mark': s.mark,
                           title: stopWords(s)
                        };
                        const inside = (
                           <>
                              <span className="bento-path-pin" data-on={s.pin ? '' : undefined}>
                                 {s.pin ? <b>{s.pin}</b> : null}
                              </span>
                              <PathMark here={s.here} mark={s.mark} />
                              <span className="bento-path-name">{s.label}</span>
                              {s.word ? <span className="bento-path-word">{s.word}</span> : null}
                              {s.here && waiting ? (
                                 <span className="bento-path-wait" data-late={late ? '' : undefined}>
                                    {waiting}
                                 </span>
                              ) : null}
                           </>
                        );
                        // A shortcut for a finger or a mouse: the same thing has its own button in words, for the keyboard too.
                        return onDot && opens?.has(s.key) ? (
                           <button key={s.key} {...stop} onClick={() => onDot(s.key)} tabIndex={-1} type="button">
                              {inside}
                           </button>
                        ) : (
                           <span key={s.key} {...stop}>
                              {inside}
                           </span>
                        );
                     })}
                  </span>
               </span>
            ))}
         </span>
      </span>
   );
}

/** Where a line will be, as tall as the line itself. No dot is drawn as done or missing before we know. */
export function PathWait() {
   return (
      <span className="bento-path" data-testid="path-wait">
         <span className="sr-only">Their steps are still loading.</span>
         <span aria-hidden className="bento-path-groups">
            {STOP_GROUPS.map((g) => (
               <span className="bento-path-group" data-group={g.key} data-wait="" key={g.key}>
                  <span className="bento-path-title">{g.label}</span>
                  <span className="bento-path-dots">
                     {Array.from({ length: g.dots }, (_, i) => (
                        <span className="bento-path-soon" key={i} />
                     ))}
                  </span>
               </span>
            ))}
         </span>
      </span>
   );
}

const KEY: readonly Mark[] = ['sent', 'good', 'missing', 'bad', 'look', 'wait', 'later'];
/** What the marks mean. */
export function PathKeyLine() {
   return (
      <p className="bento-path-key">
         {KEY.map((mark) => (
            <span key={mark}>
               <PathMark mark={mark} />
               {mark === 'good' ? 'Good, or our yes' : MARK_WORDS[mark]}
            </span>
         ))}
         <span>
            <span aria-hidden className="bento-path-pin" data-on="">
               <b>1</b>
            </span>
            Holds them up
         </span>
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

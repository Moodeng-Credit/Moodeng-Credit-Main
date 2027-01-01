// The street: one painted picture with a winding road, the thirty levels on it, and Moodeng at the next one.
import { useEffect, useRef, useState } from 'react';

import { ASSET } from '@/views/tansan/config';
import { Felt } from '@/views/tansan/Felt';
import { stillUrl } from '@/views/tansan/render/felt';
import type { RushState } from '@/views/tansan/rush/api';
import { allCleared, type Spot, spots } from '@/views/tansan/rush/model';
import { StarPic } from '@/views/tansan/rush/Pic';
import type { RushT } from '@/views/tansan/rush/strings';

/** The six straight stretches of road in street.webp, from the bottom up (% of its height), five levels on each. */
const ROWS = [89.8, 71.5, 55.3, 37.3, 21.5, 7.3];
const COLS = [10, 29, 48, 67, 86];
export const spotAt = (level: number): [number, number] => {
   const row = Math.min(ROWS.length - 1, Math.floor((level - 1) / COLS.length));
   const c = (level - 1) % COLS.length;
   return [COLS[row % 2 ? COLS.length - 1 - c : c], ROWS[row]];
};
const place = (level: number) => {
   const [left, top] = spotAt(level);
   return { left: `${left}%`, top: `${top}%` };
};

const Stop = ({ s, t, onPick }: { s: Spot; t: RushT; onPick: () => void }) => (
   <button
      type="button"
      className="stop"
      style={place(s.level)}
      data-stop={s.level}
      data-k={s.stars ? 'won' : s.open ? 'open' : 'shut'}
      aria-disabled={!s.open}
      aria-label={`${t('level', { n: s.level })}. ${s.open ? t('stars', { n: s.stars }) : t('locked', { n: s.level - 1 })}`}
      onClick={onPick}
   >
      <b>{s.level}</b>
      {s.stars ? (
         <span className="ss">
            {[1, 2, 3].map((i) => (
               <StarPic key={i} on={i <= s.stars} />
            ))}
         </span>
      ) : null}
   </button>
);

export function Street({
   state,
   t,
   rm,
   busy,
   collected,
   came,
   error,
   onPlay,
   onDaily
}: {
   state: RushState;
   t: RushT;
   rm: boolean;
   busy: boolean;
   /** What the stars just paid on opening. */
   collected: number;
   /** The level she was standing at before this visit: she walks on from there. */
   came: number | null;
   error: string | null;
   onPlay: (level: number) => void;
   onDaily: () => void;
}) {
   const here = state.openLevel;
   const [at, setAt] = useState(!rm && came != null ? came : here);
   const [shut, setShut] = useState<number | null>(null);
   const mapRef = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (at === here) return;
      const id = window.setTimeout(() => setAt(here), 350);
      return () => window.clearTimeout(id);
   }, [at, here]);
   // she is what they look for: on a short phone the street opens where she stands
   useEffect(() => {
      const m = mapRef.current;
      if (!m?.getBoundingClientRect || typeof window.scrollTo !== 'function') return;
      const r = m.getBoundingClientRect();
      const y = r.top + window.scrollY + (r.height * spotAt(here)[1]) / 100;
      const room = window.innerHeight - 110;
      window.scrollTo(0, y > room ? y - room + 24 : 0);
   }, [here]);
   const done = allCleared(state);
   const { daily } = state;
   return (
      <div className="ph t-street" data-testid="rush-street">
         <div className="body shead">
            <div className="srow">
               <h1 className="h1">{t('name')}</h1>
               <span className="purse" aria-label={t('toSpend', { n: state.toSpend })} data-purse="">
                  <Felt className="roll" name="roll.webp" />
                  {state.toSpend}
               </span>
            </div>
            {collected > 0 ? (
               <p className="line got" role="status" data-collected="">
                  {t('collected', { n: collected })}
               </p>
            ) : null}
            {done ? (
               <p className="line" data-alldone="">
                  {t('allDone')}
               </p>
            ) : null}
            {daily.open ? (
               <button
                  type="button"
                  className="dailyb"
                  data-daily={daily.done ? 'done' : 'open'}
                  disabled={daily.done || busy}
                  onClick={onDaily}
               >
                  <span className="sun" aria-hidden="true">
                     <svg viewBox="0 0 40 40">
                        <path
                           d="M20 3v5M20 32v5M3 20h5M32 20h5M8 8l3.500 3.500M28.500 28.500L32 32M8 32l3.500-3.500M28.500 11.500L32 8"
                           stroke="#e79a1c"
                           strokeWidth="3.200"
                           strokeLinecap="round"
                        />
                        <circle cx="20" cy="20" r="8.500" fill="#f8c54a" stroke="#e79a1c" strokeWidth="2.400" />
                     </svg>
                  </span>
                  <span className="tx">
                     <b>{t('daily')}</b>
                     <small>{daily.done ? t('dailyDone') : t('dailyL', { n: daily.pay })}</small>
                  </span>
                  <span className="ss">
                     {[1, 2, 3].map((i) => (
                        <StarPic key={i} on={i <= (daily.stars ?? 0)} />
                     ))}
                  </span>
               </button>
            ) : null}
         </div>
         <div className="map" ref={mapRef} style={{ backgroundImage: `url(${ASSET('rush/street.webp')})` }}>
            {spots(state).map((s) => (
               <Stop
                  key={s.level}
                  s={s}
                  t={t}
                  onPick={() => {
                     if (!s.open) {
                        setShut(s.level);
                        return;
                     }
                     setShut(null);
                     if (!busy) onPlay(s.level);
                  }}
               />
            ))}
            {shut ? (
               <span
                  key={shut}
                  className="tip"
                  role="status"
                  style={{ ...place(shut), transform: `translate(-${spotAt(shut)[0]}%,-175%)` }}
               >
                  {t('locked', { n: shut - 1 })}
               </span>
            ) : null}
            {done ? null : (
               <span className="walker" style={place(at)} aria-hidden="true">
                  <Felt name={stillUrl('baker')} />
               </span>
            )}
         </div>
         <div className="sfoot">
            {error ? (
               <p className="notice" role="alert">
                  {error}
               </p>
            ) : null}
            {done && daily.open && !daily.done ? (
               <button type="button" className="go gold" data-act="daily" disabled={busy} onClick={onDaily}>
                  {t('daily')}
               </button>
            ) : (
               <button type="button" className="go gold" data-act="level" disabled={busy} onClick={() => onPlay(here)}>
                  {t('level', { n: here })}
               </button>
            )}
         </div>
      </div>
   );
}

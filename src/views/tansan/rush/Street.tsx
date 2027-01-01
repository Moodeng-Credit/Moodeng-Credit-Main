// The street: one painted picture with a winding road, the thirty levels on it, and Moodeng at the next one.
import { useEffect, useRef, useState } from 'react';

import { PurseButton } from '@/views/pandesal/Purse';
import type { PdlLang } from '@/views/pandesal/strings';
import { ASSET } from '@/views/tansan/config';
import { useTansanCopy } from '@/views/tansan/context';
import { Felt } from '@/views/tansan/Felt';
import type { RushState } from '@/views/tansan/rush/api';
import { allCleared, type Spot, spots } from '@/views/tansan/rush/model';
import { StarPic } from '@/views/tansan/rush/Pic';
import { Jeepney, Walker } from '@/views/tansan/rush/Road';
import { rowOf, spotAt } from '@/views/tansan/rush/route';
import type { RushT } from '@/views/tansan/rush/strings';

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
   lang,
   rm,
   busy,
   collected,
   came,
   error,
   today,
   onHow,
   onPlay,
   onDaily,
   onSpend
}: {
   state: RushState;
   t: RushT;
   lang: PdlLang;
   rm: boolean;
   busy: boolean;
   /** What the stars just paid on opening. */
   collected: number;
   /** The level she was standing at before this visit: she walks on from there. */
   came: number | null;
   error: string | null;
   /** She came for today's rush: the street opens at it instead of where she stands. */
   today: boolean;
   onHow: () => void;
   onPlay: (level: number) => void;
   onDaily: () => void;
   onSpend: (toSpend: number) => void;
}) {
   const here = state.openLevel;
   const { t: tt } = useTansanCopy();
   const [shut, setShut] = useState<number | null>(null);
   const mapRef = useRef<HTMLDivElement>(null);
   const dailyRef = useRef<HTMLButtonElement>(null);
   // she is what they look for: on a short phone the street opens where she stands
   useEffect(() => {
      const m = mapRef.current;
      if (!m?.getBoundingClientRect || typeof window.scrollTo !== 'function') return;
      const d = dailyRef.current;
      if (today && d && !d.disabled) {
         window.scrollTo(0, Math.max(0, d.getBoundingClientRect().top + window.scrollY - 70));
         d.focus({ preventScroll: true });
         return;
      }
      const r = m.getBoundingClientRect();
      const y = r.top + window.scrollY + (r.height * spotAt(here)[1]) / 100;
      const room = window.innerHeight - 110;
      window.scrollTo(0, y > room ? y - room + 24 : 0);
      // (only as the street opens: `today` does not change while it stands)
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [here]);
   const done = allCleared(state);
   const { daily } = state;
   return (
      <div className="ph t-street" data-testid="rush-street">
         <div className="body shead">
            <div className="srow">
               <h1 className="h1">{t('name')}</h1>
               <PurseButton have={state.toSpend} lang={lang} className="purse" onSpend={onSpend}>
                  <Felt className="roll" name="roll.webp" />
                  {state.toSpend}
               </PurseButton>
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
                  ref={dailyRef}
                  className={`dailyb${today ? ' came' : ''}`}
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
            {rm ? null : <Jeepney mapRef={mapRef} row={rowOf(here)} />}
            {done ? null : <Walker key={here} from={came} to={here} rm={rm} mapRef={mapRef} />}
         </div>
         <div className="sfoot">
            {error ? (
               <p className="notice" role="alert">
                  {error}
               </p>
            ) : null}
            <div className="srow2">
               <button type="button" className="quiet" data-act="howto" onClick={onHow}>
                  {tt('howH')}
               </button>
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
      </div>
   );
}

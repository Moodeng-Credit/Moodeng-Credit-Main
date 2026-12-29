import { useEffect, useRef, useState } from 'react';

import '@/components/track/track.css';
import { APPLICATION_FILMS } from '@/components/waiting/applicationFilms';
import { useFilmStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';

import {
   readTrackSeen,
   TRACK_STOPS,
   trackAt,
   trackMove,
   type TrackPlace,
   trackRunMs,
   type TrackSeen,
   type TrackState,
   type TrackStop,
   writeTrackSeen
} from '@/lib/applicationTrack';

/** Short names in their language: a sentence translation is too wide for a stop. */
const NAMES: Record<string, Record<TrackStop, string>> = {
   en: { messenger: 'Messenger', interview: 'Interview', check: 'Our check', call: 'Call', loan: 'Loan' },
   fil: { messenger: 'Messenger', interview: 'Interview', check: 'Check namin', call: 'Call', loan: 'Loan' },
   id: { messenger: 'Messenger', interview: 'Wawancara', check: 'Kami cek', call: 'Telepon', loan: 'Pinjaman' },
   vi: { messenger: 'Messenger', interview: 'Phỏng vấn', check: 'Xem xét', call: 'Cuộc gọi', loan: 'Khoản vay' },
   th: { messenger: 'Messenger', interview: 'สัมภาษณ์', check: 'ตรวจสอบ', call: 'โทรคุย', loan: 'เงินกู้' }
};
const HIPPO_PX = 38;
/** The road runs from the start line (4 %) to the last stop (90 %). */
const roadScale = (stop: TrackPlace) => (trackAt(stop) - 4) / 86;
/** How far into a run to `stop` she is at an earlier dot, roughly (0 to 1). */
const passes = (dot: TrackPlace, stop: TrackPlace) => Math.max(0, Math.min(0.92, 1 - (stop - dot) / 5));
/** A moment to see where she stood before she runs. */
const LOOK_FIRST_MS = 450;
/** On a slow line she does not wait longer than this for her pictures: she is simply there. */
const SHEET_WAIT_MS = 5000;

const loadSheet = (src: string): Promise<boolean> =>
   new Promise((done) => {
      const image = new Image();
      image.onload = () => done(true);
      image.onerror = () => done(false);
      window.setTimeout(() => done(false), SHEET_WAIT_MS);
      image.src = src;
   });

type Phase = 'rest' | 'run' | 'stop';

/**
 * The whole way to a first loan on one line, with Moodeng at the stop where they really are. When they come back and got
 * further, she runs there once from where this phone saw her last. Rules: @/lib/applicationTrack.
 */
export default function ApplicationTrack({
   state,
   userId,
   locale = 'en',
   seen,
   className = ''
}: {
   state: TrackState;
   /** Whose last place is remembered on this phone. null = remember nothing. */
   userId?: string | null;
   locale?: string;
   /** Previews and tests: the place seen last, instead of the one on this phone. */
   seen?: TrackSeen | null;
   className?: string;
}) {
   const still = useFilmStill();
   /** The place on screen last: at first the one this phone remembers. */
   const last = useRef<TrackSeen | null | undefined>(undefined);
   if (last.current === undefined) last.current = seen === undefined ? readTrackSeen(userId) : seen;
   const [at, setAt] = useState<TrackPlace>(() =>
      !still && last.current && trackMove(last.current, state) === 'run' ? last.current.stop : state.stop
   );
   const [phase, setPhase] = useState<Phase>('rest');
   const [runMs, setRunMs] = useState(0);
   const { stop, rest, ours } = state;

   useEffect(() => {
      const from = last.current ?? null;
      last.current = { stop, rest };
      const run = !still && from !== null && trackMove(from, { stop, rest }) === 'run';
      if (!run) {
         writeTrackSeen(userId, { stop, rest });
         setPhase('rest');
         setAt(stop);
         return undefined;
      }
      let gone = false;
      const timers: number[] = [];
      const later = (ms: number, then: () => void) => timers.push(window.setTimeout(() => !gone && then(), ms));
      void loadSheet(APPLICATION_FILMS.trackRun.src).then((loaded) => {
         if (gone) return;
         writeTrackSeen(userId, { stop, rest });
         if (!loaded) {
            setAt(stop);
            return;
         }
         const ms = trackRunMs(from.stop, stop);
         later(LOOK_FIRST_MS, () => {
            setRunMs(ms);
            setPhase('run');
            setAt(stop);
         });
         later(LOOK_FIRST_MS + ms, () => setPhase('stop'));
      });
      return () => {
         gone = true;
         timers.forEach((timer) => window.clearTimeout(timer));
         // Left in the middle of the run: next time from the same place again.
         if (last.current?.stop === stop) last.current = from;
      };
   }, [stop, rest, userId, still]);

   const names = NAMES[locale] ?? NAMES.en;
   const there = at === stop && phase !== 'run';
   // Before the run she stands at the place they remember, ready to go.
   const scene =
      phase === 'run'
         ? APPLICATION_FILMS.trackRun
         : phase === 'stop'
           ? APPLICATION_FILMS.trackStop
           : there && rest === 'wait'
             ? APPLICATION_FILMS.trackWait
             : APPLICATION_FILMS.trackGo;
   const move = phase === 'run' ? `transform ${runMs}ms cubic-bezier(0.35, 0, 0.6, 1)` : 'none';

   return (
      <div
         aria-label={names[TRACK_STOPS[Math.max(0, stop)]]}
         className={`at-track ${className}`}
         data-i18n-skip=""
         data-phase={phase}
         data-rest={rest}
         data-stop={stop}
         data-testid="application-track"
         role="img"
      >
         <span className="at-road">
            <span className="at-behind" style={{ transform: `scaleX(${roadScale(at)})`, transition: move, display: 'block' }} />
         </span>
         <img alt="" className="at-flag" draggable={false} src="/hippos/progress/finish-flag.png" />
         {TRACK_STOPS.map((name, index) => {
            const here = there && index === stop;
            const look = here ? ` here${rest === 'go' ? ' go' : ''}${ours ? ' ours' : ''}` : index <= at ? ' behind' : '';
            // While she runs, a dot takes its colour when she passes it.
            const passed = phase === 'run' ? `background-color 120ms ${Math.round(runMs * passes(index as TrackPlace, stop))}ms` : 'none';
            return (
               <span key={name}>
                  <span className={`at-dot${look}`} style={{ left: `${trackAt(index as TrackPlace)}%`, transition: passed }} />
                  <span
                     className={`at-name${index === stop ? ' here' : ''}${names[name].length > 9 ? ' long' : ''}`}
                     style={{ left: `${trackAt(index as TrackPlace)}%` }}
                  >
                     {names[name]}
                  </span>
               </span>
            );
         })}
         <span className="at-mover" style={{ transform: `translate3d(${trackAt(at)}%, 0, 0)`, transition: move }}>
            <span className="at-hippo">
               <MoodengFilm onEnd={phase === 'stop' ? () => setPhase('rest') : undefined} scene={scene} size={HIPPO_PX} />
            </span>
         </span>
      </div>
   );
}

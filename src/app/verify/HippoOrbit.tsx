import { useFilmStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

const RING = 188;
const RADIUS = 92;
const AROUND = Math.ceil(2 * Math.PI * RADIUS);

/**
 * The round mark of the ID check: a portrait of Moodeng with her ID card at her cheek.
 * mode "orbit": she compares the card with us, puts on the serious photo face, straightens her beret. No result.
 * mode "orbit-success": only once the check has passed. Card up, the ring fills, a green tick.
 */
export function HippoOrbit({ mode }: { mode: 'orbit' | 'orbit-success' }) {
   const still = useFilmStill();
   const success = mode === 'orbit-success';
   return (
      <>
         <style>{`
            @keyframes hippoSuccessPop {
               0%   { transform: scale(0.7); opacity: 0; }
               70%  { transform: scale(1.15); opacity: 1; }
               100% { transform: scale(1); opacity: 1; }
            }
            @keyframes arcFill {
               from { stroke-dashoffset: ${AROUND}; }
               to   { stroke-dashoffset: 0; }
            }
         `}</style>
         <div className="relative flex items-center justify-center" style={{ width: RING, height: RING }}>
            {/* Purple progress arc */}
            <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} className="absolute inset-0" aria-hidden="true">
               <circle cx={RING / 2} cy={RING / 2} r={RADIUS} fill="none" stroke="#f1e9fd" strokeWidth="4" />
               <circle
                  cx={RING / 2}
                  cy={RING / 2}
                  r={RADIUS}
                  fill="none"
                  stroke="#6010d2"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={AROUND}
                  strokeDashoffset={success ? 0 : AROUND}
                  transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                  style={success && !still ? { animation: 'arcFill 0.6s ease-out forwards' } : undefined}
               />
            </svg>

            <div className="size-[176px] overflow-hidden rounded-full">
               <MoodengFilm box={{ width: '100%' }} scene={success ? WAIT_FILMS.idFaceDone : WAIT_FILMS.idFace} />
            </div>

            {success ? (
               <div
                  className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full border-2 border-white bg-md-green-700 dark:border-[#12091f]"
                  style={still ? undefined : { animation: 'hippoSuccessPop 0.5s cubic-bezier(0.34,1.56,0.64,1) forwards' }}
               >
                  <svg viewBox="0 0 10 10" className="size-5" fill="none" aria-hidden="true">
                     <path d="M2 5l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
               </div>
            ) : null}
         </div>
      </>
   );
}

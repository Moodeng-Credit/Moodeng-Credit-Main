import type { Cards2Copy } from '@/components/cards2/copy';
import { Cards2Card, Chalkboard, MoodengPose, PaintedHeader, PurpleButton } from '@/components/cards2/primitives';
import SpinWheelSvg, { type WheelValue } from '@/components/cards2/SpinWheelSvg';

// B3 "Your spin is resting" (cards v2): the night scene, Moodeng asleep with her pillow beside a dim wheel
// with no amounts on it, and the open date on a chalkboard. Same states as today's countdown
// (limitSpinDisplay getSpinWaitState): a date, "opens at 8 AM", "almost ready", or no readable date (then no
// chalkboard, never an empty one). The bonus promise only where today's card makes it (`bonus`).

export type SpinRestingWait = 'countdown' | 'opens8' | 'almost';

const RESTING_FACE: readonly WheelValue[] = Array.from({ length: 8 }, (_, index) => (index % 2 ? 'again' : 0));

export default function SpinRestingCard({
   copy,
   wait,
   label,
   bonus,
   className = '',
   onPlay
}: {
   copy: Cards2Copy;
   wait: SpinRestingWait;
   /** The open date (spinUnlockLabel); null when it couldn't be read. */
   label: string | null;
   /** True = "Earn a bonus for it while you wait" (today's +$1 promise); false = the plain game line. */
   bonus: boolean;
   className?: string;
   onPlay: () => void;
}) {
   const chalk = wait === 'opens8' ? copy.eightAm : wait === 'countdown' ? label : null;
   const title = wait === 'almost' ? copy.restingAlmost : wait === 'countdown' && !label ? copy.restingSoon : copy.resting;
   return (
      <div className={className}>
         <Cards2Card theme="night" on className="wait" aria-label="Limit spin" data-testid="limit-spin-countdown" data-wait={wait}>
            <PaintedHeader bg="bg-night" title={title}>
               <div className="wheel still" aria-hidden="true">
                  <SpinWheelSvg values={RESTING_FACE} againWord="" blank />
                  <span className="zz">
                     Z<i>z</i>
                     <em>z</em>
                  </span>
               </div>
               <MoodengPose pose="h-sleep" alt={copy.sleepAlt} />
               {chalk ? <Chalkboard small={copy.itOpens} big={chalk} /> : null}
            </PaintedHeader>
            <div className="body">
               <p className="line sm">{bonus ? copy.waitBonus : copy.waitPlain}</p>
               <div className="ft">
                  <PurpleButton onClick={onPlay} data-testid="cards2-play-chomp">
                     {copy.playChomp}
                  </PurpleButton>
               </div>
            </div>
         </Cards2Card>
      </div>
   );
}

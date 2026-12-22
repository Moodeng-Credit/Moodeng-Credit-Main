import { type ReactNode, useId } from 'react';

import clsx from 'clsx';

import { DIAL, DIAL_PATH, dialBead, dialDash } from '@/components/limitDial/limitDialMath';

export type LimitDialMeter = { label: string; max: number; now: number; text: string };

/**
 * The limit as one half circle (home, the claim card, a won spin). The line starts left, is filled as far as
 * `fraction`, and its right end is ALWAYS the limit they hold today: no mark, tick or ghost line is drawn after it.
 * The words and the number are the children, set in the middle at the bottom (hidden from a screen reader by the caller
 * where the meter or the picture's name already says them).
 */
export default function LimitDial({
   fraction,
   size = 'regular',
   tone = 'open',
   lightPaper = false,
   pulse = false,
   meter = null,
   label,
   children,
   className
}: {
   /** 0 to 1. Not drawn for `tone="none"`. */
   fraction: number;
   size?: 'regular' | 'small';
   /** open = purple; claim = the same on the claim card's paper; hold = grey (late); none = dotted, no limit yet. */
   tone?: 'open' | 'claim' | 'hold' | 'none';
   /** The card behind it stays light in dark mode (the spin card): keep the light colours. */
   lightPaper?: boolean;
   /** The end dot blinks once (the claim moment's last beat). */
   pulse?: boolean;
   meter?: LimitDialMeter | null;
   /** Read out as a picture's name when it is not a meter. */
   label?: string;
   children?: ReactNode;
   className?: string;
}) {
   const gradientId = `dial-${useId().replace(/:/g, '')}`;
   const f = Math.min(1, Math.max(0, fraction));
   const bead = dialBead(f);
   const empty = tone === 'none';
   return (
      <div
         className={clsx('relative aspect-[280/150] w-full', size === 'small' ? 'max-w-[220px]' : 'max-w-[280px]', className)}
         data-testid="limit-dial"
         data-fraction={empty ? undefined : f.toFixed(3)}
      >
         {/* The role sits on the drawing, not around the words: a meter hides what is inside it, and a button may stand there. */}
         <div
            className="absolute inset-0"
            {...(meter
               ? {
                    role: 'meter',
                    'aria-label': meter.label,
                    'aria-valuemin': 0,
                    'aria-valuemax': meter.max,
                    'aria-valuenow': meter.now,
                    'aria-valuetext': meter.text
                 }
               : label
                 ? { role: 'img', 'aria-label': label }
                 : {})}
         >
            <svg
               viewBox={`0 0 ${DIAL.width} ${DIAL.height}`}
               className="absolute inset-0 block h-full w-full overflow-visible"
               aria-hidden="true"
            >
               <defs>
                  <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="260" y2="0">
                     <stop offset="0" className={clsx('[stop-color:#8f7bff]', !lightPaper && 'dark:[stop-color:#5a48c9]')} />
                     <stop offset="1" className={clsx('[stop-color:#4f36f0]', !lightPaper && 'dark:[stop-color:#9b8bff]')} />
                  </linearGradient>
               </defs>
               <path
                  d={DIAL_PATH}
                  fill="none"
                  strokeLinecap="round"
                  strokeWidth={empty ? 10 : 16}
                  strokeDasharray={empty ? '1 24' : undefined}
                  className={clsx(
                     tone === 'claim' ? 'stroke-[#ddd6f5]' : 'stroke-[#e6e0f3]',
                     !lightPaper && (empty ? 'dark:stroke-[#43385a]' : 'dark:stroke-[#2a2235]')
                  )}
               />
               {empty ? null : (
                  <>
                     <path
                        d={DIAL_PATH}
                        fill="none"
                        strokeLinecap="round"
                        strokeWidth={16}
                        pathLength={100}
                        strokeDasharray={dialDash(f)}
                        // A round-ended dash of length 0 still draws a dot.
                        visibility={f <= 0 ? 'hidden' : undefined}
                        stroke={tone === 'hold' ? undefined : `url(#${gradientId})`}
                        className={tone === 'hold' ? 'stroke-[#b9b2c6] dark:stroke-[#5b5169]' : undefined}
                        data-testid="limit-dial-fill"
                     />
                     <circle
                        cx={bead.x}
                        cy={bead.y}
                        r={3.5}
                        className={clsx(
                           'fill-white [transform-box:fill-box] [transform-origin:center]',
                           !lightPaper && 'dark:fill-dv2-page',
                           pulse && 'limit-dial-pulse'
                        )}
                        data-testid="limit-dial-bead"
                     />
                  </>
               )}
            </svg>
         </div>
         <div className="absolute inset-x-0 bottom-[6.5%] flex flex-col items-center text-center">{children}</div>
      </div>
   );
}

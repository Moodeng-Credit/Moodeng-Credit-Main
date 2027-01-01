// The felt characters in the HTML around the races (picker, how-to, course bar, finish card, podium, board): stills
// for who is there, and the winner's own 16 frames on the podium.
import { type CSSProperties, useEffect, useState } from 'react';

import { ASSET, type RivalId } from '@/views/tansan/config';
import { HEAD_WIDE, headAt, HEADS_URL, SHEETS, type SheetId, sheetUrl, stillUrl } from '@/views/tansan/render/felt';

/** One of the app's felt or painted pictures, decoration only. */
export const Felt = ({ name, className = '', style }: { name: string; className?: string; style?: CSSProperties }) => (
   <img className={`px ${className}`} src={ASSET(name)} alt="" draggable={false} style={style} />
);

/** Frame 1 of a character. */
export const FeltStill = ({ id, className, style }: { id: SheetId; className?: string; style?: CSSProperties }) => <Felt name={stillUrl(id)} className={className} style={style} />;

/** A face: the four of them share one small picture. `tall` in px. */
export function Head({ id, tall, className = '', style }: { id: 'you' | RivalId; tall: number; className?: string; style?: CSSProperties }) {
   return (
      <span
         className={`px head ${className}`}
         aria-hidden="true"
         style={{ width: tall * HEAD_WIDE, height: tall, backgroundImage: `url(${ASSET(HEADS_URL)})`, backgroundPosition: `${(headAt(id) * 100) / 3}% 0`, ...style }}
      />
   );
}

/** A runner's face on the course bar, its middle on the point the bar moves it to. */
export function CourseHead({ id }: { id: 'you' | RivalId }) {
   const tall = id === 'you' ? 32 : 24;
   return <Head id={id} tall={tall} style={{ marginLeft: (-tall * HEAD_WIDE) / 2 }} />;
}

/**
 * A character playing its 16 frames over and over (`secs` a round). Frame 1 stands there until the sheet has arrived;
 * with motion off it stays, and the sheet is never asked for.
 */
export function FeltLoop({ id, tall, secs = 1.3, rm, className = '' }: { id: SheetId; tall: number; secs?: number; rm: boolean; className?: string }) {
   const [here, setHere] = useState(false);
   const src = ASSET(sheetUrl(id));
   useEffect(() => {
      if (rm || typeof Image === 'undefined') return;
      const i = new Image();
      i.onload = () => setHere(true);
      i.src = src;
      return () => {
         i.onload = null;
      };
   }, [rm, src]);
   const { w, h } = SHEETS[id];
   const size = { width: (tall * w) / h, height: tall };
   if (rm || !here) return <FeltStill id={id} className={className} style={size} />;
   return <span className={`px loop ${className}`} aria-hidden="true" style={{ ...size, backgroundImage: `url(${src})`, animationDuration: `${secs / 4}s,${secs}s` }} />;
}

/** Whether a sheet has arrived. It is asked for only while `on`, and a moment later: whatever is on the screen comes first. */
function useSheet(id: SheetId, on: boolean): boolean {
   const [got, setGot] = useState<SheetId | null>(null);
   useEffect(() => {
      if (!on || typeof Image === 'undefined') return;
      const i = new Image();
      i.onload = () => setGot(id);
      const wait = window.setTimeout(() => (i.src = ASSET(sheetUrl(id))), 500);
      return () => {
         window.clearTimeout(wait);
         i.onload = null;
      };
   }, [id, on]);
   return on && got === id;
}
/** Who stands in the chosen stall, playing their frames slowly; the still until they are there. Its height is the style sheet's. */
export function StallLoop({ id, on, still }: { id: SheetId; on: boolean; still: string }) {
   const here = useSheet(id, on);
   const { w, h } = SHEETS[id];
   return here ? (
      <span className={`px p loop lp-${id}`} data-loop={id} style={{ aspectRatio: `${w} / ${h}`, backgroundImage: `url(${ASSET(sheetUrl(id))})` }} />
   ) : (
      <img className="p" src={still} alt="" draggable={false} />
   );
}

/** The hand that shows the gesture. */
export const Hand = () => (
   <span className="finger" aria-hidden="true">
      <svg viewBox="0 0 40 48" width="1em" height="1.2em">
         <path
            d="M15 4.5c2.3 0 4 1.7 4 4V21c.6-.9 1.6-1.4 2.8-1.4 1.6 0 2.9 1 3.3 2.4.6-.5 1.4-.8 2.3-.8 1.7 0 3 1.1 3.4 2.6.5-.3 1.1-.5 1.8-.5 2 0 3.4 1.5 3.4 3.5v7.4c0 6-4.6 10.3-10.9 10.3h-3.3c-4 0-6.8-1.5-9.1-4.7L4.9 28.9c-1-1.5-.7-3.4.7-4.4 1.4-1 3.3-.8 4.5.5l.9 1V8.5c0-2.3 1.7-4 4-4z"
            fill="#fff4e6"
            stroke="#4a35c9"
            strokeWidth="2.6"
            strokeLinejoin="round"
         />
         <path d="M19 21v7M25 22.5v6M30.8 24v5" stroke="#4a35c9" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".55" />
      </svg>
   </span>
);

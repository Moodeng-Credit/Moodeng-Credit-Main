// The interview's one scene (designer handoff): Scene (painted background, cross-fades 600 ms) → Stage
// (Moodeng + one prop: desk, page, page-turn, viewfinder, ring, sign) → DialogueBox → Body → sticky Footer
// (the one purple button). Two views of the same scene: "desk" (she sits behind her desk: receive and read)
// and "talk" (she slides left, the desk slides away, the dialogue leads). The scene never reloads between
// cards: InterviewFlow keeps one <Scene> mounted and changes its props.
import { type ReactNode, useEffect, useRef, useState } from 'react';

import DialogueBox, { type DialogueHandle, reducedMotion } from '@/app/screen/intake/interviewCards/DialogueBox';
import '@/app/screen/intake/interviewCards/iv.css';
import { type Bg, bgUrl, hipUrl } from '@/app/screen/intake/interviewCards/look';
import type { TurnLine } from '@/lib/intake/typewriter';

export type SceneProps = {
   name: string;
   bg: Bg;
   hip: string;
   view: 'desk' | 'talk';
   desk?: boolean;
   /** The viewfinder (a soft colour blur, never a face): live while recording. */
   vf?: 'live' | 'still' | null;
   /** The gold "Recording" pill on the viewfinder. */
   vfLabel?: string | null;
   /** The live camera / the clip to play back (otherwise the soft colour blur). */
   vfNode?: ReactNode;
   kick?: string;
   lines: TurnLine[];
   big?: boolean;
   /** Changes when she should hop (after an answer). */
   hop?: number;
   onSaid?: () => void;
   onBack?: (() => void) | null;
   backLabel?: string;
   prop?: ReactNode;
   children?: ReactNode;
   footer?: ReactNode;
   card?: string;
   /** The "Your approval chances" meter (statement step, proof required): it takes the empty top bar's place. */
   meter?: ReactNode;
   /** Her short reply between two questions: nothing is under it, and the room of the last answers stays. */
   quiet?: boolean;
};

export default function Scene({
   name,
   bg,
   hip,
   view,
   desk,
   vf,
   vfLabel,
   vfNode,
   kick,
   lines,
   big,
   hop = 0,
   onSaid,
   onBack,
   backLabel,
   prop,
   children,
   footer,
   card,
   meter,
   quiet = false
}: SceneProps) {
   const dlg = useRef<DialogueHandle>(null);
   // Two background layers, so a new place cross-fades over the old one.
   const [bgs, setBgs] = useState<[Bg, Bg | null, number]>([bg, null, 0]);
   useEffect(() => {
      setBgs(([a, b, on]) => {
         const cur = on === 0 ? a : b;
         if (cur === bg) return [a, b, on];
         return on === 0 ? [a, bg, 1] : [bg, b, 0];
      });
   }, [bg]);
   const [pose, setPose] = useState({ hip, n: 0 });
   useEffect(() => setPose((p) => (p.hip === hip ? p : { hip, n: p.n + 1 })), [hip]);
   const [hopping, setHopping] = useState(false);
   useEffect(() => {
      if (!hop) return undefined;
      setHopping(true);
      const t = window.setTimeout(() => setHopping(false), 520);
      return () => window.clearTimeout(t);
   }, [hop]);

   const root = useRef<HTMLDivElement>(null);
   // The height of the last answers, for while there are none (`quiet`): without it the picture above grew and fell back.
   const low = useRef<HTMLDivElement>(null);
   const room = useRef(0);
   useEffect(() => {
      if (!low.current || quiet || typeof ResizeObserver !== 'function') return undefined;
      const watch = new ResizeObserver(([entry]) => {
         room.current = Math.round(entry.contentRect.height);
      });
      watch.observe(low.current);
      return () => watch.disconnect();
   }, [quiet]);
   // Her words were all there when the finger came down: this tap is for them, not for finishing the line.
   const wasSaid = useRef(false);
   /** A tap on her words, or on words and pictures between the buttons: the thing to do comes into view and moves. `go` = and does it, when it is a picker. */
   const pointAtNext = (go: boolean) => {
      const low = root.current?.querySelector('.low');
      const next =
         low?.querySelector<HTMLElement>('[data-main]:not(:disabled), .opt') ??
         low?.querySelector<HTMLElement>('input:not([type=file]), textarea, button:not(:disabled)');
      if (!next) return;
      next.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      next.classList.remove('rise', 'nudge');
      void next.offsetWidth;
      next.classList.add('nudge');
      window.setTimeout(() => next.classList.remove('nudge'), 900);
      // Her line asks for a paper: the tap does what the button under it does. Never for anything that sends or goes on.
      if (go && next.dataset.picks === '1') next.click();
   };

   return (
      <div
         className="ivx"
         data-card={card}
         data-testid="interview-scene"
         onClick={(e) => {
            if (!wasSaid.current) return;
            const on = e.target as HTMLElement;
            if (on.closest('.dlg')) pointAtNext(true);
            else if (on.closest('.low') && !on.closest('button, a, input, textarea, label, select, video, [role=button]'))
               pointAtNext(false);
         }}
         onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('.nav')) return;
            wasSaid.current = root.current?.querySelector('.dlg')?.getAttribute('data-s') === 'done';
            dlg.current?.tap();
         }}
         ref={root}
      >
         <div className="scene" data-desk={desk ? '1' : undefined} data-vf={vf ? '1' : undefined} data-view={view}>
            <div className={`bg${bgs[2] === 0 ? ' on' : ''}`} style={{ backgroundImage: `url(${bgUrl(bgs[0])})` }} />
            {bgs[1] ? <div className={`bg${bgs[2] === 1 ? ' on' : ''}`} style={{ backgroundImage: `url(${bgUrl(bgs[1])})` }} /> : null}
            <div className="nav">
               <button aria-label={backLabel} className="back" hidden={!onBack} onClick={() => onBack?.()} type="button">
                  <svg
                     aria-hidden="true"
                     fill="none"
                     stroke="currentColor"
                     strokeLinecap="round"
                     strokeLinejoin="round"
                     strokeWidth="2.4"
                     viewBox="0 0 24 24"
                  >
                     <path d="M15 5l-7 7 7 7" />
                  </svg>
               </button>
               {meter ?? <div className="bar" />}
            </div>
            <div className="stage">
               <img alt="" className={`hip ${hopping ? 'hop' : 'pop'}`} decoding="async" key={pose.n} src={hipUrl(pose.hip)} />
               <div className="prop">
                  {desk ? <div className="desk" /> : null}
                  {vf ? (
                     <div className={`vf${vf === 'live' ? ' live' : ''}${vfNode ? ' withcam' : ''}`}>
                        {vfNode}
                        {vfLabel ? (
                           <span className="pill">
                              <i />
                              {vfLabel}
                           </span>
                        ) : null}
                     </div>
                  ) : null}
                  {prop}
               </div>
            </div>
            <DialogueBox big={big} kick={kick} lines={lines} name={name} onSaid={onSaid} ref={dlg} />
         </div>
         {/* The cards draw their own Body and sticky Footer (cards.tsx). */}
         <div className="low" ref={low} style={quiet && room.current ? { minHeight: room.current } : undefined}>
            {children}
            {footer}
         </div>
      </div>
   );
}

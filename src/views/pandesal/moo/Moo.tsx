// Moodeng herself in her room: one button, one window through which the sheet of what she wears is seen, a frame at a time. What she does is the player's (player.ts). Nothing is measured and nothing is laid out while she moves: frames are
// places of the sheet behind the window, hops are transforms in % of her own box. She stops when nobody can see her.
import { type CSSProperties, type MutableRefObject, useEffect, useRef, useState } from 'react';

import { middle } from '@/views/pandesal/moo/fly';
import { F, type Frame, H_TO_W, HOME, pxToW, type Spot, STAND, type Step } from '@/views/pandesal/moo/model';
import '@/views/pandesal/moo/moo.css';
import { MooPlayer } from '@/views/pandesal/moo/player';
import { MOO_FOOT, MOO_SHEETS } from '@/views/pandesal/moo/sheets';
import { useDialogUp } from '@/views/pandesal/moo/useDialogUp';
import { ht, type PdlLang } from '@/views/pandesal/strings';
import type { RoomId, WardrobeId } from '@/views/pandesal/types';
import { tone } from '@/views/tansan/sound';

export const MOO_SHEET = (id: WardrobeId | null) => `/pandesal/moo/${id ?? 'default'}.webp`;

export type MooHandle = {
   /** She eats; resolves when she is full. */
   feed: () => Promise<void>;
   cheer: () => void;
   /** Where her mouth is on the screen. */
   mouth: () => { x: number; y: number } | null;
};

const framePos = (f: Frame) => `translate(${-25 * (f % 4)}%,${-25 * (f >> 2)}%)`;
/** Sitting, standing, turned: between two of these the change is softened by a small squash. */
const shape = (s: Step) =>
   `${s.f === F.sit || s.f === F.asleep ? 'low' : s.f === F.pour || s.f === F.yawn ? s.f : 'up'}${s.flip ? '-' : ''}`;

const HOP: Keyframe[] = [
   { transform: 'scale(1.05,.93)', easing: 'ease-out' },
   { transform: 'translateY(-1%) scale(.97,1.04)', offset: 0.16, easing: 'cubic-bezier(.2,.7,.5,1)' },
   { transform: 'translateY(-10%) scale(1)', offset: 0.5, easing: 'cubic-bezier(.5,0,.8,.4)' },
   { transform: 'translateY(0) scale(.99,1.02)', offset: 0.84, easing: 'ease-out' },
   { transform: 'translateY(0) scale(1.05,.94)' }
];
const LAND: Keyframe[] = [{ transform: 'scale(1.05,.94)' }, { transform: 'scale(.99,1.015)', offset: 0.55 }, { transform: 'none' }];
const SOFT: Keyframe[] = [{ transform: 'scale(1.045,.94)' }, { transform: 'scale(.99,1.012)', offset: 0.6 }, { transform: 'none' }];
const JUMP: Keyframe[] = [
   { transform: 'scale(1.04,.95)', easing: 'ease-out' },
   { transform: 'translateY(-7%)', offset: 0.4, easing: 'ease-in' },
   { transform: 'scale(1.04,.95)', offset: 0.78, easing: 'ease-out' },
   { transform: 'none' }
];

export default function Moo({
   lang,
   outfit,
   hungry,
   seated,
   asleepBefore,
   owned,
   still,
   handle,
   onReady
}: {
   lang: PdlLang;
   outfit: WardrobeId | null;
   hungry: boolean;
   /** How she was on the still she takes over from, so that she does not jump up. */
   seated: boolean;
   asleepBefore: boolean;
   owned: readonly RoomId[];
   still: boolean;
   handle: MutableRefObject<MooHandle | null>;
   onReady: () => void;
}) {
   const sheet = MOO_SHEETS[outfit ?? 'default'];
   const k = pxToW(sheet);
   const box = { w: sheet.w * k, h: (sheet.h * STAND) / sheet.stand };
   const root = useRef<HTMLButtonElement>(null);
   const jump = useRef<HTMLSpanElement>(null);
   const pic = useRef<HTMLElement>(null);
   const sheetImg = useRef<HTMLImageElement>(null);
   const player = useRef<MooPlayer | null>(null);
   const anims = useRef<() => Animation[]>(() => []);
   const [loaded, setLoaded] = useState(false);
   const [asleep, setAsleep] = useState(false);
   const dialog = useDialogUp();
   const [seen, setSeen] = useState(true);
   const ready = useRef(onReady);
   ready.current = onReady;
   const now = { hungry, owned, sheet };
   const state = useRef(now);
   state.current = now;

   // The sheet is shown once it is read and decoded. It never comes = the still stays.
   useEffect(() => {
      const img = sheetImg.current;
      if (!img) return;
      let gone = false;
      const go = () => !gone && setLoaded(true);
      const read = () => (typeof img.decode === 'function' ? void img.decode().then(go, go) : go());
      if (img.complete && img.naturalWidth) read();
      else img.addEventListener('load', read, { once: true });
      return () => {
         gone = true;
         img.removeEventListener('load', read);
      };
   }, []);

   useEffect(() => {
      const el = root.current;
      const j = jump.current;
      const p = pic.current;
      const img = sheetImg.current;
      if (!loaded || !el || !j || !p || !img) return;
      const at = (s: Spot) => `translate(${(((s.x - HOME.x) / box.w) * 100).toFixed(2)}%,${((-(s.y - HOME.y) / box.h) * 100).toFixed(2)}%)`;
      const can = el.closest('[data-room]')?.querySelector<HTMLElement>('[data-piece=wateringcan]') ?? null;
      const moves = !still && typeof el.animate === 'function';
      let was: Step | null = null;
      let running: Animation[] = [];
      const run = (x: Element, frames: Keyframe[], o: KeyframeAnimationOptions) => running.push(x.animate(frames, o));
      const show = (s: Step, from: Spot) => {
         img.style.transform = framePos(s.f);
         p.style.transform = s.flip ? 'scaleX(-1)' : '';
         el.dataset.frame = String(s.f);
         el.toggleAttribute('data-front', Boolean((s.go ?? from).front));
         el.removeAttribute('data-drops');
         if (can) can.style.visibility = s.can ? 'hidden' : '';
         running.forEach((a) => a.cancel());
         running = [];
         el.style.transform = at(s.go ?? from);
         if (moves) {
            if (s.go) {
               run(el, [{ transform: at(from) }, { transform: at(s.go) }], { duration: s.ms, easing: 'cubic-bezier(.35,.1,.65,.9)' });
               run(j, HOP, { duration: s.ms });
            } else if (s.jump) run(j, JUMP, { duration: Math.min(s.ms, 520) });
            else if (was?.go) run(j, LAND, { duration: 200, easing: 'ease-out' });
            else if (was && shape(was) !== shape(s)) run(j, SOFT, { duration: 190, easing: 'ease-out' });
            if (s.drops) {
               void el.offsetWidth; // the drops fall again
               el.setAttribute('data-drops', '');
            }
         }
         was = s;
      };
      const one = new MooPlayer(state.current, {
         show,
         onAsleep: setAsleep,
         still,
         first: asleepBefore
            ? [
                 { f: F.asleep, ms: 1400 },
                 { f: F.yawn, ms: 1400 }
              ]
            : seated
              ? [{ f: F.sit, ms: 900 }]
              : []
      });
      player.current = one;
      anims.current = () => running;
      const me: MooHandle = {
         feed: () => one.feed(),
         cheer: () => one.cheer(),
         mouth: () => {
            const r = el.closest('[data-room]')?.getBoundingClientRect();
            return r
               ? { ...middle(r), x: r.left + (r.width * HOME.x) / 100, y: r.bottom - (r.height * (HOME.y + STAND * 0.56)) / 100 }
               : null;
         }
      };
      one.resume();
      el.setAttribute('data-in', '');
      // once the still under her is gone, she can be asked for something
      const t = window.setTimeout(
         () => {
            handle.current = me;
            ready.current();
         },
         still ? 0 : 170
      );
      return () => {
         window.clearTimeout(t);
         one.stop();
         running.forEach((a) => a.cancel());
         if (can) can.style.visibility = '';
         player.current = null;
         handle.current = null;
      };
      // (one player for one sheet: what changes while she is there goes through set())
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [loaded, still]);

   const mine = owned.join();
   useEffect(() => {
      player.current?.set(state.current);
   }, [hungry, mine, loaded]);

   // Nobody sees her: she stands still, and nothing runs.
   const [shown, setShown] = useState(() => !document.hidden);
   useEffect(() => {
      const look = () => setShown(!document.hidden);
      document.addEventListener('visibilitychange', look);
      const el = root.current?.closest('[data-room]');
      const eye =
         el && typeof IntersectionObserver === 'function'
            ? new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.05 })
            : null;
      if (el) eye?.observe(el);
      return () => {
         document.removeEventListener('visibilitychange', look);
         eye?.disconnect();
      };
   }, []);
   const active = shown && seen && !dialog;
   useEffect(() => {
      const one = player.current;
      if (!one) return;
      if (active) {
         one.resume();
         anims.current().forEach((a) => a.playState === 'paused' && a.play());
      } else {
         one.pause();
         anims.current().forEach((a) => a.playState === 'running' && a.pause());
      }
   }, [active, loaded]);

   const tap = () => {
      if (player.current?.tap() === 'giggle') tone('pop');
   };
   const drop = { left: `${((sheet.ax + sheet.spout[0]) / sheet.w) * 100}%`, bottom: `${((sheet.spout[1] + MOO_FOOT) / sheet.h) * 100}%` };
   return (
      <button
         ref={root}
         type="button"
         className="moo"
         aria-label={ht(lang, asleep ? 'mooAsleep' : 'mooTap')}
         data-moo={outfit ?? 'default'}
         data-asleep={asleep ? '' : undefined}
         data-paused={active ? undefined : ''}
         data-still={still ? '' : undefined}
         onClick={tap}
         style={
            {
               '--ax': `${(sheet.ax / sheet.w) * 100}%`,
               left: `${HOME.x - sheet.ax * k}%`,
               bottom: `${HOME.y - (MOO_FOOT * k) / H_TO_W}%`,
               width: `${box.w}%`,
               height: `${box.h}%`
            } as CSSProperties
         }
      >
         <span
            className="moo-s"
            style={{ left: `${((sheet.ax - 62) / sheet.w) * 100}%`, width: `${(124 / sheet.w) * 100}%`, bottom: '-1%', height: '6%' }}
         />
         <span ref={jump} className="moo-j">
            <span className="moo-b">
               <i ref={pic} className="moo-p">
                  <img ref={sheetImg} src={MOO_SHEET(outfit)} alt="" draggable={false} />
               </i>
            </span>
         </span>
         {[0, 1, 2].map((i) => (
            <i key={i} className="moo-d" style={{ ...drop, '--dx': `${-15 - i * 4}px` } as CSSProperties} />
         ))}
      </button>
   );
}

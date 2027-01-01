// The moving picture on Morning Rush's how-to card, in the game's own frames: a customer comes with a bread in the bubble, a finger taps
// that bread, it flies over, and they go home happy. Nothing is played here. With motion off: the customer, the bread and the finger.
import { useEffect, useRef } from 'react';

import { ASSET } from '@/views/tansan/config';
import { Hand } from '@/views/tansan/Hand';
import { BreadPic, GuestPic } from '@/views/tansan/rush/Pic';
import { GUEST, guestSheet } from '@/views/tansan/rush/poses';
import { useArrived } from '@/views/tansan/rush/useArrived';

const WHO = 'pio';
const TALL = 84;
const K = TALL / 171;
/** Seconds: at the counter, the tap, the bread in their hands, off they go, gone, round. */
const AT = { here: 0.8, tap: 2, got: 2.34, go: 3.7, gone: 4.5, round: 5 };
const smooth = (u: number) => {
   const v = Math.min(1, Math.max(0, u));
   return v * v * (3 - 2 * v);
};
/** The frame of g-pio.webp (poses.ts) at this moment. */
function frameAt(t: number): number {
   if (t < AT.here) return Math.floor(t * 8.5) % 2;
   if (t < AT.here + 0.33) return 15;
   if (t < AT.got) return t % 2 < 1.5 ? 0 : 1;
   const u = t - AT.got;
   return u < 0.12 ? 8 : u < 0.32 ? 9 : u < 0.55 ? 10 : t < AT.go ? 11 : 12;
}

export function HowPic({ rm }: { rm: boolean }) {
   const sheet = useArrived(guestSheet(WHO)) && !rm;
   const guest = useRef<HTMLSpanElement>(null);
   const cell = useRef<HTMLElement>(null);
   const bubble = useRef<HTMLSpanElement>(null);
   const tray = useRef<HTMLSpanElement>(null);
   const flying = useRef<HTMLSpanElement>(null);
   const hand = useRef<HTMLSpanElement>(null);
   useEffect(() => {
      if (rm) return;
      let raf = 0;
      let last = 0;
      let t = 0;
      const frame = (now: number) => {
         raf = requestAnimationFrame(frame);
         t = (t + (last ? Math.min(0.05, (now - last) / 1000) : 0)) % AT.round;
         last = now;
         const [g, b, r, f, h] = [guest.current, bubble.current, tray.current, flying.current, hand.current];
         if (!g || !b || !r || !f || !h) return;
         const out = (1 - smooth(t / AT.here)) * -170 + smooth((t - AT.go) / (AT.gone - AT.go)) * -170;
         const u = t - AT.got;
         const hop = u > 0.5 && t < AT.go ? -7 * Math.abs(Math.sin((u - 0.5) * 5)) : 0;
         g.style.transform = `translate(${out.toFixed(1)}px,${hop.toFixed(1)}px)`;
         const n = frameAt(t);
         if (cell.current) cell.current.style.transform = `translate(${-25 * (n % 4)}%,${-25 * Math.floor(n / 4)}%)`;
         b.style.transform = `scale(${t < AT.got ? smooth((t - AT.here) / 0.18).toFixed(2) : Math.max(0, 1 - u / 0.14).toFixed(2)})`;
         const fly = Math.min(1, Math.max(0, (t - AT.tap) / (AT.got - AT.tap)));
         const away = fly > 0 && fly < 1;
         f.style.opacity = away ? '1' : '0';
         if (away) {
            // from the tray into the bubble
            const a = r.getBoundingClientRect();
            const z = b.parentElement!.getBoundingClientRect();
            const box = f.parentElement!.getBoundingClientRect();
            const x = a.left + a.width * 0.5 + (z.left + z.width / 2 - a.left - a.width * 0.5) * fly - box.left;
            const y = a.top + a.height * 0.3 + (z.top + 17 - a.top - a.height * 0.3) * fly - Math.sin(fly * Math.PI) * 22 - box.top;
            f.style.transform = `translate(${(x - 20).toFixed(1)}px,${(y - 20).toFixed(1)}px) scale(${(1 - 0.3 * fly).toFixed(2)}) rotate(${Math.round(fly * 200)}deg)`;
         }
         const down = t >= AT.tap - 0.04 && t < AT.tap + 0.2;
         h.style.opacity = Math.min(1, Math.max(0, Math.min((t - 1.25) / 0.2, (2.75 - t) / 0.2))).toFixed(2);
         h.style.transform = down ? 'translateY(0) scale(.92)' : 'translateY(-9px)';
      };
      raf = requestAnimationFrame(frame);
      return () => cancelAnimationFrame(raf);
   }, [rm]);
   const { w, h, ax } = GUEST[WHO];
   return (
      <>
         <span className="nguest" ref={guest} style={rm ? undefined : { transform: 'translateX(-170px)' }}>
            <span className="nbub" ref={bubble} style={{ transformOrigin: '50% 100%' }}>
               <BreadPic b="pandesal" />
            </span>
            {sheet ? (
               <span className="gw" style={{ width: 155 * K, height: TALL }}>
                  <span className="gf play" style={{ width: w * K, height: h * K, left: (77 - ax) * K }}>
                     <i ref={cell} style={{ backgroundImage: `url(${ASSET(guestSheet(WHO))})` }} />
                  </span>
               </span>
            ) : (
               <GuestPic who={WHO} tall={TALL} />
            )}
         </span>
         <span className="pan demo tapped" ref={tray}>
            <BreadPic b="pandesal" style={{ left: '31%', top: '-2%' }} />
            <span ref={hand} className="taps">
               <Hand />
            </span>
         </span>
         {rm ? null : (
            <span className="bfly" ref={flying} style={{ opacity: 0 }}>
               <BreadPic b="pandesal" />
            </span>
         )}
      </>
   );
}

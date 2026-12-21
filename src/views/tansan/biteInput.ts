// Big Bite's pointer handling between GameLayer and the sim. A chili knocks her over for BITE_TUMBLE s of
// sim time; meanwhile her aims are held back here, on the client only: the sim (and so its trace and the
// server's per-second check) simply sees no input then, the same as a player who did not touch. The last x of
// each finger is kept and handed over on the first frame after she is up, so a held finger is never dead.
// Under reduced motion the hold is the same, so both ways play alike.

import { BITE_TUMBLE } from '@/views/tansan/render/games';
import type { BiteSim } from '@/views/tansan/sims/bite';

export function biteInput(s: BiteSim) {
   let until = -99;
   const fresh = new Map<number, number>();
   const dragged = new Map<number, number>();
   const locked = () => s.core.R.t < until;
   const release = () => {
      if (locked() || (!fresh.size && !dragged.size)) return;
      fresh.forEach((x, id) => s.down(id, x));
      dragged.forEach((x, id) => s.move(id, x));
      fresh.clear();
      dragged.clear();
   };
   return {
      locked,
      down: (id: number, x: number) => {
         if (locked()) fresh.set(id, x);
         else s.down(id, x);
      },
      move: (id: number, x: number) => {
         if (locked()) {
            if (fresh.has(id)) fresh.set(id, x);
            else dragged.set(id, x);
            return;
         }
         dragged.delete(id);
         if (fresh.delete(id)) s.down(id, x);
         else s.move(id, x);
      },
      up: (id: number) => {
         fresh.delete(id);
         dragged.delete(id);
         s.up(id);
      },
      /** The sim's cues, drained once a frame (GameLayer plays them); a chili starts the hold. */
      cues: () => {
         const c = s.drainCues();
         if (c.includes('chili')) until = s.S.gulp + BITE_TUMBLE;
         release();
         return c;
      }
   };
}

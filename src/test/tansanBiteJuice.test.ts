// Big Bite game feel is picture-only: the sim's trace for a seeded round must stay byte-identical to the one
// staging produced before the renderer work (the server checks it), drawing every frame must not touch it,
// and the renderer must run a whole round (gulps, a chili tumble, a lost round) with and without reduced
// motion, balanced and finite, with fixed-size particle pools.

import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { biteInput } from '@/views/tansan/biteInput';
import { DT } from '@/views/tansan/config';
import { BITE_TUMBLE, biteRenderer } from '@/views/tansan/render/games';
import { createBite } from '@/views/tansan/sims/bite';
import { biteTrace } from '@/views/tansan/trace';

import { botTick, GOLDEN_RIVALS, playRound, roundFingerprint } from '@/test/tansanBiteGolden';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Fingerprints taken on origin/staging (a21330f78) before the game-feel work. */
const GOLDEN = [
   { o: { seed: 21 }, score: 31, sha: 'd692c6c3a751fd2e8773d307a1120fcb57fb14341c55ea7fa228e1a1e72501c2' },
   { o: { seed: 7, chili: true }, score: 25, sha: '0b1a523a16c24a706058615fe34cb4888aee68ed286d8c96e142d6bca2410f30' },
   { o: { seed: 33, chili: true, quitAt: 12 }, score: 11, sha: 'fac81d6748d3a76aa1a310fedb326941d3a958d4cd91750bec9f2cf6f9c00d4a' }
];

/** A 2D context that records what matters and checks every number it is given. */
function recorder() {
   const st = { save: 0, restore: 0, bigTurns: 0, bad: [] as string[], calls: 0 };
   const target: Record<string, unknown> = {
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      measureText: () => ({ width: 10 }),
      save: () => st.save++,
      restore: () => st.restore++,
      rotate: (a: number) => {
         if (Math.abs(a) > 1) st.bigTurns++;
      }
   };
   const ctx = new Proxy(target, {
      get(t, k: string) {
         if (k in t && typeof t[k] !== 'function') return t[k];
         const f = t[k] as ((...a: unknown[]) => unknown) | undefined;
         return (...args: unknown[]) => {
            st.calls++;
            for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) st.bad.push(`${k}(${args.join(',')})`);
            return f?.(...args);
         };
      },
      set(t, k: string, v) {
         t[k] = v;
         return true;
      }
   }) as unknown as CanvasRenderingContext2D;
   return { ctx, st };
}

class ReadyImage {
   complete = true;
   naturalWidth = 235;
   naturalHeight = 340;
   decoding = '';
   src = '';
   addEventListener() {}
}

describe('Big Bite: the sim and its trace are unchanged', () => {
   for (const g of GOLDEN) {
      it(`seed ${g.o.seed}${g.o.chili ? ' + chili' : ''}${g.o.quitAt ? ' (lost)' : ''}: byte-identical to staging`, () => {
         const b = playRound(g.o);
         expect(b.core.R.score).toBe(g.score);
         expect(sha(roundFingerprint(b))).toBe(g.sha);
      });
   }
});

describe('Big Bite renderer', () => {
   const rec = recorder();
   beforeAll(() => {
      vi.stubGlobal('Image', ReadyImage);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => rec.ctx) as never);
   });
   afterAll(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
   });

   for (const rm of [false, true]) {
      it(`draws whole rounds (gulps, chili, lost) without touching the trace${rm ? ' (reduced motion)' : ''}`, () => {
         for (const g of GOLDEN) {
            const { ctx, st } = recorder();
            let r: ReturnType<typeof biteRenderer> | null = null;
            let maxLive = 0;
            let n = 0;
            const b = playRound(g.o, (sim) => {
               r ??= biteRenderer(sim, rm);
               if (n++ % 2) return;
               const s0 = st.save;
               const r0 = st.restore;
               r.draw(ctx, 320, 568, 0);
               expect(st.save - s0).toBe(st.restore - r0);
               maxLive = Math.max(maxLive, r.live());
            });
            // a few more frames after the end (the photo finish keeps drawing)
            for (let i = 0; i < 5; i++) r!.draw(ctx, 320, 568, 0);
            expect(st.bad).toEqual([]);
            expect(st.save).toBe(st.restore);
            expect(maxLive).toBeLessThanOrEqual(36);
            if (!rm) expect(maxLive).toBeGreaterThan(0);
            else expect(maxLive).toBe(0);
            // the chili tumble and the lost-round fall turn her ~90°; reduced motion never does
            const tumbles = (g.o.chili && b.S.chili > 0) || b.core.R.out;
            if (rm || !tumbles) expect(st.bigTurns).toBe(0);
            else expect(st.bigTurns).toBeGreaterThan(0);
            expect(sha(roundFingerprint(b))).toBe(g.sha);
         }
      });
   }
});

describe('Big Bite: a chili holds her aims for BITE_TUMBLE (client only)', () => {
   it('drops aims during the tumble, hands a held finger over after, and the trace stays valid', () => {
      const b = createBite(GOLDEN_RIVALS, { seed: 7 });
      const inp = biteInput(b);
      const st = { ateChili: false, n: 0 };
      // the bot, but through the client's input layer
      const via = { ...b, down: inp.down, up: inp.up };
      let chiliAt = -1;
      let pendingSent = false;
      let n = 0;
      while (!b.core.R.done && n < 60 / DT) {
         botTick(via as typeof b, { seed: 7, chili: true }, st);
         b.step(DT);
         if (inp.cues().includes('chili') && chiliAt < 0) {
            chiliAt = b.S.gulp;
            expect(inp.locked()).toBe(true);
            // a finger that lands mid-tumble waits; it is delivered on the first frame she is up
            inp.down(9, 300);
            pendingSent = true;
         }
         n++;
      }
      expect(chiliAt).toBeGreaterThan(0);
      expect(pendingSent).toBe(true);
      const R = b.core.R;
      const t0 = Math.round((chiliAt + 2.4) / DT);
      const t1 = Math.round((chiliAt + BITE_TUMBLE + 2.4) / DT);
      const during = R.trace.filter((e) => e.k === 'aim' && e.tick > t0 + 1 && e.tick < t1 - 1);
      expect(during).toEqual([]);
      const after = R.trace.find((e) => e.k === 'aim' && e.tick >= t1 - 1);
      expect(after).toBeDefined();
      expect(biteTrace({ swallowed: b.S.swallowed, landed: b.S.landedPerSec }, R.score)).not.toBeNull();
   });

   it('passes everything straight through when no chili is eaten', () => {
      const plain = playRound({ seed: 21 });
      const b = createBite(GOLDEN_RIVALS, { seed: 21 });
      const inp = biteInput(b);
      const st = { ateChili: false, n: 0 };
      const via = { ...b, down: inp.down, up: inp.up };
      let n = 0;
      while (!b.core.R.done && n < 60 / DT) {
         botTick(via as typeof b, { seed: 21 }, st);
         b.step(DT);
         inp.cues();
         n++;
      }
      expect(roundFingerprint(b)).toBe(roundFingerprint(plain));
   });
});

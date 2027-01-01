// The races' felt look (2027-01-01): every sheet is what the code cuts it as, a race stays light to download, motion
// off never asks for the moving frames, and drawing a whole race never touches the sim.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { DT } from '@/views/tansan/config';
import { createBoard, KNOT, PAWS, repaint, SHEETS, type SheetId, sheetUrl, stamp, stillUrl, watchCanvas } from '@/views/tansan/render/felt';
import { munchRenderer, openRace, type Renderer, tugRenderer } from '@/views/tansan/render/games';
import { createMunch } from '@/views/tansan/sims/munch';
import { paceFromSeed } from '@/views/tansan/sims/race';
import { createTug } from '@/views/tansan/sims/tug';

const file = (name: string) => join(process.cwd(), 'public/tansan', name);

/** Width and height of a webp, from its own header. */
function size(name: string): [number, number] {
   const b = readFileSync(file(name));
   const kind = b.toString('latin1', 12, 16);
   if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
   if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
   throw new Error(`${name}: ${kind}`);
}

const asked: string[] = [];
class FakeImage {
   complete = true;
   naturalWidth = 400;
   naturalHeight = 400;
   decoding = '';
   #src = '';
   get src() {
      return this.#src;
   }
   set src(v: string) {
      this.#src = v;
      asked.push(v.replace('/tansan/', ''));
   }
   addEventListener() {}
}
const ctx = new Proxy(
   { createLinearGradient: () => ({ addColorStop: () => {} }), measureText: () => ({ width: 10 }) } as Record<string, unknown>,
   { get: (t, k: string) => (k in t ? t[k] : () => {}), set: () => true }
) as unknown as CanvasRenderingContext2D;

describe('the sheets', () => {
   const ids = Object.keys(SHEETS) as SheetId[];
   it('are four by four cells of the size the code cuts, and the still is one cell', () => {
      for (const id of ids) {
         const { w, h, ax, ay } = SHEETS[id];
         expect(size(sheetUrl(id)), id).toEqual([w * 4, h * 4]);
         if (!('still' in SHEETS[id])) expect(size(stillUrl(id)), id).toEqual([w, h]);
         expect(ax > 0 && ax < w && ay > 0 && ay <= h, id).toBe(true);
      }
   });
   it('have a place for the rope in each of the 16 frames', () => {
      expect(PAWS).toHaveLength(16);
      expect(KNOT).toHaveLength(16);
   });
});

describe('what a race loads', () => {
   beforeAll(() => vi.stubGlobal('Image', FakeImage));
   afterAll(() => {
      vi.unstubAllGlobals();
   });
   it('motion off: the stills only; motion on: at most 250 KB of the new pictures', () => {
      for (const g of ['munch', 'bite', 'tug'] as const) {
         asked.length = 0;
         openRace(g, true);
         const moving = (Object.keys(SHEETS) as SheetId[]).map(sheetUrl);
         expect(asked.filter((a) => moving.includes(a))).toEqual([]);
      }
      // one image per file for the whole visit, so the two lists of a race are counted together
      const of: Record<string, string[]> = {
         munch: ['felt/bg-grove.webp', ...(['munch', 'pio', 'kiko', 'tala'] as const).flatMap((id) => [sheetUrl(id), stillUrl(id)])],
         bite: ['felt/bg-market.webp', 'felt/heads.webp', sheetUrl('bite'), stillUrl('bite')],
         tug: ['felt/bg-river.webp', 'felt/heads.webp', ...(['tug', 'shark'] as const).flatMap((id) => [sheetUrl(id), stillUrl(id)])]
      };
      for (const [g, names] of Object.entries(of)) {
         const kb = names.reduce((n, name) => n + statSync(file(name)).size, 0) / 1000;
         expect(kb, g).toBeLessThanOrEqual(250);
      }
   });
});

describe('drawing never touches the race', () => {
   beforeAll(() => {
      vi.stubGlobal('Image', FakeImage);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
   });
   afterAll(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
   });
   const rivals = paceFromSeed(5, [{ id: 'pio', pace: 5.4 }, { id: 'kiko', pace: 7.1 }, { id: 'tala', pace: 9.6 }], 10);
   const words = { go: '', time: '', oops: '', you: '' };
   const munch = (rm: boolean | null, gap: number) => {
      const s = createMunch(rivals);
      const r: Renderer | null = rm === null ? null : munchRenderer(s, rm, words);
      for (let n = 0; !s.core.R.done; n++) {
         if (n % gap === 0) s.tap();
         s.step(DT);
         if (n % 2) r?.draw(ctx, 320, 600, 0);
      }
      return JSON.stringify([s.core.R.score, s.core.R.perSec, s.core.R.trace]);
   };
   const tug = (rm: boolean | null, gap: number) => {
      const s = createTug(rivals, { tapMode: true });
      const r: Renderer | null = rm === null ? null : tugRenderer(s, rm);
      for (let n = 0; !s.core.R.done; n++) {
         if (n % gap === 0) s.act();
         s.step(DT);
         if (n % 2) r?.draw(ctx, 320, 600, 0);
      }
      return JSON.stringify([s.core.R.score, s.core.R.perSec, s.core.R.trace, s.S.shark]);
   };
   it('Bamboo Munch and Tug of War: the same score and trace drawn, drawn without motion, and not drawn', () => {
      for (const gap of [11, 17, 60]) {
         expect(munch(false, gap)).toBe(munch(null, gap));
         expect(munch(true, gap)).toBe(munch(null, gap));
         expect(tug(false, gap)).toBe(tug(null, gap));
         expect(tug(true, gap)).toBe(tug(null, gap));
      }
   });
});

describe('a canvas the phone emptied', () => {
   it('is painted whole again when the page is shown again, comes back from history, or gets its memory back', () => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
      try {
         const cv = document.createElement('canvas');
         const stop = watchCanvas(cv);
         const board = createBoard();
         let painted = 0;
         let drawn = 0;
         const thing = stamp(10, 10, () => drawn++);
         const frame = () => {
            board.begin({ ...ctx, canvas: { width: 640, height: 960 }, save() {}, setTransform() {}, drawImage() {}, restore() {} } as never, 320, 480, 0, 0, 'k', () => painted++);
            thing(board);
            board.end();
         };
         frame();
         frame();
         expect([painted, drawn]).toEqual([1, 1]);
         document.dispatchEvent(new Event('visibilitychange'));
         frame();
         frame();
         expect([painted, drawn]).toEqual([2, 2]);
         window.dispatchEvent(new Event('pageshow'));
         frame();
         cv.dispatchEvent(new Event('contextrestored'));
         frame();
         expect([painted, drawn]).toEqual([4, 4]);
         stop();
         window.dispatchEvent(new Event('pageshow'));
         frame();
         expect(painted).toBe(4);
         repaint();
         frame();
         expect(painted).toBe(5);
      } finally {
         HTMLCanvasElement.prototype.getContext = real;
      }
   });
});

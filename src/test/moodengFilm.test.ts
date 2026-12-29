import { createElement } from 'react';

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FILMS } from '@/components/waiting/films';
import type { FilmName } from '@/components/waiting/films';
import { filmTimeline, frameTransform } from '@/components/waiting/filmTimeline';
import type { FilmScene } from '@/components/waiting/filmTimeline';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { SEND_FILM_NAMES, sendFilmName } from '@/components/waiting/sendFilm';

const scene = (over: Partial<FilmScene> = {}): FilmScene => ({
   name: 'test',
   src: '/sheet.webp',
   first: '/first.webp',
   still: '/still.webp',
   w: 100,
   h: 200,
   cols: 2,
   rows: 2,
   steps: [0, 1, [2, 300], 3],
   fps: 10,
   loop: true,
   ...over
});

const motionOff = (off: boolean) =>
   vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
   );

afterEach(() => vi.unstubAllGlobals());

describe('filmTimeline', () => {
   it('moves the sheet by whole frames', () => {
      expect(frameTransform({ cols: 2, rows: 2 }, 0)).toBe('translate3d(0%, 0%, 0)');
      expect(frameTransform({ cols: 2, rows: 2 }, 3)).toBe('translate3d(-50%, -50%, 0)');
      expect(frameTransform({ cols: 4, rows: 3 }, 6)).toBe('translate3d(-50%, -33.333%, 0)');
   });

   it('gives every step its time, and a held frame stays longer', () => {
      const timeline = filmTimeline(scene());
      // 100 + 100 + 300 + 100
      expect(timeline.totalMs).toBe(600);
      expect(timeline.css).toContain('@keyframes moodeng-film-test');
      expect(timeline.css).toContain('0% { transform: translate3d(0%, 0%, 0); }');
      expect(timeline.css).toContain('16.667% { transform: translate3d(-50%, 0%, 0); }');
      expect(timeline.css).toContain('33.333% { transform: translate3d(0%, -50%, 0); }');
      expect(timeline.css).toContain('83.333% { transform: translate3d(-50%, -50%, 0); }');
   });

   it('rests on the last frame', () => {
      const timeline = filmTimeline(scene({ steps: [0, 1, 2], loop: false }));
      expect(timeline.lastFrame).toBe(2);
      expect(timeline.css).toContain('100% { transform: translate3d(0%, -50%, 0); }');
   });
});

describe('the films', () => {
   const names = Object.keys(FILMS) as FilmName[];

   it.each(names)('%s: every frame is in the sheet, and its pictures are in the app', (name) => {
      const film = FILMS[name];
      for (const step of film.steps) {
         const frame = typeof step === 'number' ? step : step[0];
         expect(frame).toBeGreaterThanOrEqual(0);
         expect(frame).toBeLessThan(film.cols * film.rows);
      }
      for (const file of [film.src, film.first, film.still]) expect(existsSync(resolve('public', `.${file}`)), file).toBe(true);
      expect(film.name).toMatch(/^[a-z-]+$/);
      // 8 to 14 pictures a second where it moves.
      expect(film.fps).toBeGreaterThanOrEqual(8);
      expect(film.fps).toBeLessThanOrEqual(14);
   });

   it('loops what waits, and plays once what tells that something happened', () => {
      expect(names.filter((name) => FILMS[name].loop).sort()).toEqual(['catch', 'coin', 'pay', 'wait', 'watch']);
      expect(names.filter((name) => !FILMS[name].loop).sort()).toEqual(['caught', 'cheer', 'pack', 'paid', 'throw']);
   });
});

describe('cash-out: the happy film plays only on success', () => {
   const steps = [0, 1, 2];
   const flags = [false, true];

   it('never cheers while the send is still running', () => {
      for (const activeStep of steps)
         for (const slow of flags)
            for (const thrown of flags) expect(sendFilmName({ phase: 'progress', activeStep, slow, thrown })).not.toBe('cheer');
   });

   it('cheers once the app knows it went through, whatever the timers say', () => {
      for (const activeStep of steps)
         for (const slow of flags)
            for (const thrown of flags) expect(sendFilmName({ phase: 'success', activeStep, slow, thrown })).toBe('cheer');
   });

   it('tells the sending story in order', () => {
      expect(sendFilmName({ phase: 'progress', activeStep: 0, slow: false, thrown: false })).toBe('pack');
      expect(sendFilmName({ phase: 'progress', activeStep: 1, slow: false, thrown: false })).toBe('throw');
      expect(sendFilmName({ phase: 'progress', activeStep: 1, slow: false, thrown: true })).toBe('watch');
      // The throw film did not load in time: the hippo still moves on.
      expect(sendFilmName({ phase: 'progress', activeStep: 2, slow: false, thrown: false })).toBe('watch');
      expect(sendFilmName({ phase: 'progress', activeStep: 2, slow: true, thrown: true })).toBe('wait');
   });

   it('fetches the films of the whole send ahead (pack and throw share one sheet)', () => {
      expect([...SEND_FILM_NAMES].sort()).toEqual(['cheer', 'pack', 'wait', 'watch']);
      expect(FILMS.throw.src).toBe(FILMS.pack.src);
   });
});

describe('MoodengFilm', () => {
   it('has its final size at once and shows the first frame while the sheet loads', () => {
      motionOff(false);
      const html = renderToStaticMarkup(createElement(MoodengFilm, { scene: scene(), size: 150 }));
      // 150 px for a 300 px hippo: half size.
      expect(html).toContain('width:50px;height:100px');
      expect(html).toContain('data-film-state="loading"');
      expect(html).toContain('src="/first.webp"');
      expect(html).toContain('src="/sheet.webp"');
      expect(html).toContain('@keyframes moodeng-film-test');
   });

   it('shows one still picture, and no sheet, when motion is turned off', () => {
      motionOff(true);
      const html = renderToStaticMarkup(createElement(MoodengFilm, { scene: scene(), size: 150 }));
      expect(html).toContain('data-film-state="still"');
      expect(html).toContain('src="/still.webp"');
      expect(html).not.toContain('/sheet.webp');
      expect(html).not.toContain('@keyframes');
      expect(html).toContain('width:50px;height:100px');
   });
});

describe('repay: the films follow what the app really knows', () => {
   const source = readFileSync(resolve('src/views/repay/Repay.tsx'), 'utf8');

   it('drops coins into the money box only while a payment is really under way', () => {
      expect(source).toContain(
         "const payIsMoving = isProcessing && (Boolean(pendingTxHash) || activePaymentMethod === 'openfort' || previewPaying);"
      );
      const uses = source
         .split('\n')
         .flatMap((line, index, lines) => (line.includes('FILMS.pay}') ? [lines.slice(index - 2, index).join(' ')] : []));
      expect(uses).toHaveLength(2);
      for (const before of uses) expect(before).toContain('payIsMoving ?');
   });

   it('shows the full money box only on the paid screen, and the coin in the pouch only beside "arrived"', () => {
      // Two looks of the same "You're paid!" screen.
      const paid = source.split('FILMS.paid}').slice(1);
      expect(paid).toHaveLength(2);
      for (const after of paid) expect(after.slice(0, 400)).toContain('You’re paid!');
      expect(source.split('FILMS.caught}')).toHaveLength(2);
      expect(source.split('FILMS.caught}')[1].slice(0, 400)).toContain('USDC arrived');
   });
});

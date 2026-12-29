import { createElement } from 'react';

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FILMS } from '@/components/waiting/films';
import type { FilmName } from '@/components/waiting/films';
import { FilmSparkles } from '@/components/waiting/FilmSparkles';
import { filmAnimation, filmStartOf, filmTimeline, frameTransform } from '@/components/waiting/filmTimeline';
import type { FilmScene } from '@/components/waiting/filmTimeline';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { isFlying, SEND_FILM_NAMES, SEND_LATER_FILM_NAMES, sendFilmName } from '@/components/waiting/sendFilm';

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

   it('tells when a frame first shows', () => {
      expect(filmStartOf(scene(), 0)).toBe(0);
      expect(filmStartOf(scene(), 2)).toBe(200);
      expect(filmStartOf(scene(), 3)).toBe(500);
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
      for (const step of [...film.steps, ...(film.tail ?? [])]) {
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
      expect(names.filter((name) => FILMS[name].loop).sort()).toEqual(['catch', 'coin', 'fly', 'pay', 'snack', 'watch']);
      expect(names.filter((name) => !FILMS[name].loop).sort()).toEqual(['board', 'caught', 'landed', 'pack', 'paid', 'thanks']);
   });
});

describe('cash-out: the happy film plays only on success', () => {
   const flags = [false, true];

   it('never shows the landing while the send is still running', () => {
      for (const activeStep of [0, 1, 2])
         for (const slow of flags)
            for (const boarded of flags) expect(sendFilmName({ phase: 'progress', activeStep, slow, boarded })).not.toBe('landed');
   });

   it('lands once the app knows it went through, whatever the timers say', () => {
      for (const activeStep of [0, 1, 2])
         for (const slow of flags)
            for (const boarded of flags) expect(sendFilmName({ phase: 'success', activeStep, slow, boarded })).toBe('landed');
   });

   it('follows the steps of the send: pack, hop on, fly, popcorn when slow', () => {
      expect(sendFilmName({ phase: 'progress', activeStep: 0, slow: false, boarded: false })).toBe('pack');
      expect(sendFilmName({ phase: 'progress', activeStep: 1, slow: false, boarded: false })).toBe('board');
      expect(sendFilmName({ phase: 'progress', activeStep: 1, slow: false, boarded: true })).toBe('fly');
      // The hop-on film did not load in time: the hippo still moves on.
      expect(sendFilmName({ phase: 'progress', activeStep: 2, slow: false, boarded: false })).toBe('fly');
      expect(sendFilmName({ phase: 'progress', activeStep: 2, slow: true, boarded: true })).toBe('snack');
      expect(isFlying('fly') && isFlying('snack')).toBe(true);
      expect(isFlying('pack') || isFlying('board') || isFlying('landed')).toBe(false);
   });

   it('fetches the first films ahead and the later ones only once the plane flies', () => {
      expect([...SEND_FILM_NAMES]).toEqual(['pack', 'board', 'fly']);
      expect([...SEND_LATER_FILM_NAMES].sort()).toEqual(['landed', 'snack']);
   });

   it('keeps the hippo and the plane on their spot from film to film (one frame for the flight)', () => {
      for (const name of ['pack', 'board', 'fly', 'snack'] as const) expect([FILMS[name].w, FILMS[name].h]).toEqual([336, 332]);
   });

   it('starts the sparkles of the calm loop only when the film has played', () => {
      const html = renderToStaticMarkup(createElement(FilmSparkles, { scene: FILMS.paid, children: null }));
      const delays = [...html.matchAll(/animation-delay:(\d+)ms/g)].map((match) => Number(match[1]));
      expect(delays).toHaveLength(3);
      for (const delay of delays) expect(delay).toBeGreaterThanOrEqual(filmTimeline(FILMS.paid).totalMs);
   });

   it('plays the happy films once and then a calm loop', () => {
      for (const name of ['landed', 'paid'] as const) {
         const timeline = filmTimeline(FILMS[name]);
         expect(timeline.tail?.name).toBe(`moodeng-film-${name}-tail`);
         expect(timeline.css).toContain(`@keyframes moodeng-film-${name}-tail`);
         const animation = filmAnimation(timeline, false);
         expect(animation).toContain(`${timeline.name} ${timeline.totalMs}ms step-end 1 forwards`);
         // The calm loop starts when the film has ended.
         expect(animation).toContain(`${timeline.tail?.name} ${timeline.tail?.totalMs}ms step-end ${timeline.totalMs}ms infinite`);
      }
      expect(filmTimeline(FILMS.fly).tail).toBeUndefined();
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

   it('waits on its first frame until it may play', () => {
      motionOff(false);
      const html = renderToStaticMarkup(createElement(MoodengFilm, { scene: scene(), play: false }));
      expect(html).toContain('data-film-state="loading"');
      expect(html).not.toContain('animation:');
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
      const paid = source.split('<MoodengFilm scene={FILMS.paid}').slice(1);
      expect(paid).toHaveLength(2);
      for (const after of paid) expect(after.slice(0, 400)).toContain('You’re paid!');
      expect(source.split('FILMS.caught}')).toHaveLength(2);
      expect(source.split('FILMS.caught}')[1].slice(0, 400)).toContain('USDC arrived');
   });
});

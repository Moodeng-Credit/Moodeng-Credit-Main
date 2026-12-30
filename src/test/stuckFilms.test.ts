import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NextStepCard from '@/components/NextStepCard';
import { filmAnimation, filmTimeline } from '@/components/waiting/filmTimeline';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';
import { windowSky } from '@/components/waiting/windowSky';

import WaitingCard from '@/app/screen/WaitingCard';
import { checkProgress } from '@/lib/checkProgress';
import type { InfoNeeded } from '@/lib/infoNeeded';
import { nextStepCard, nextStepJustSent } from '@/lib/nextStepModel';
import { NEXT_STEP_SAMPLE_IDS, NEXT_STEP_SAMPLE_NOW, NEXT_STEP_SAMPLES, type NextStepSampleId } from '@/lib/nextStepSamples';
import type { RequestCard, RequestCardKey } from '@/lib/requestStatus';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';
import SuccessModal from '@/views/dashboard/components/SuccessModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const motionOff = (off: boolean) =>
   vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
   );
const filmsIn = (html: string) => [...html.matchAll(/data-film="([a-z-]+)"/g)].map((match) => match[1]);
const nothing = () => undefined;

beforeEach(() => {
   motionOff(false);
   localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('the long wait after the interview', () => {
   const NOTHING: InfoNeeded = { amount: null, token: null, items: [], locked: null, lockedLink: null };
   const waiting = (id: NextStepSampleId | 'off', info: InfoNeeded = NOTHING) =>
      renderToStaticMarkup(
         h(WaitingCard, {
            className: '',
            language: 'en',
            preview: info,
            previewNext: id === 'off' ? { on: false } : NEXT_STEP_SAMPLES[id]
         })
      );
   const home = (id: NextStepSampleId) => {
      const card = nextStepCard(NEXT_STEP_SAMPLES[id], { now: NEXT_STEP_SAMPLE_NOW });
      return card ? renderToStaticMarkup(h(NextStepCard, { card, language: 'en' })) : '';
   };
   /** Each step as "name:state", from the row on the screen. */
   const row = (html: string) => {
      const box = document.createElement('div');
      box.innerHTML = html;
      return [...box.querySelectorAll('[data-testid="check-steps"] li')].map(
         (li) => `${li.querySelector('.rs-label')?.textContent}:${li.className.split(' ')[1]}`
      );
   };
   const READING = ['Sent:done', 'Reading:now', 'Deciding:todo'];
   const DECIDING = ['Sent:done', 'Reading:done', 'Deciding:now'];

   it('shows her reading while the server says we read, and the closed folder while we decide', () => {
      expect(filmsIn(waiting('reading'))).toEqual(['bench-read']);
      expect(row(waiting('reading'))).toEqual(READING);
      for (const id of ['reading_no_time', 'reading_slow'] as const) {
         expect(filmsIn(waiting(id))).toEqual(['bench-decide']);
         expect(row(waiting(id))).toEqual(DECIDING);
      }
   });

   it('after the call: the closed folder, and no steps (they are about the interview)', () => {
      expect(filmsIn(waiting('call_done'))).toEqual(['bench-decide']);
      expect(row(waiting('call_done'))).toEqual([]);
   });

   it('an answer nobody has read yet is never shown as read', () => {
      expect(filmsIn(waiting('answers_in'))).toEqual(['bench-read']);
      expect(row(waiting('answers_in'))).toEqual([]);
      expect(row(home('answers_in'))).toEqual([]);
   });

   it('every other state (their turn, rejected, closed, nothing known) looks as it always did', () => {
      const ours = ['reading', 'reading_no_time', 'reading_slow', 'answers_in', 'call_done'];
      const others = [...NEXT_STEP_SAMPLE_IDS.filter((id) => !ours.includes(id)), 'off' as const];
      expect(others).toContain('closed_applied');
      for (const id of others) {
         const html = waiting(id);
         expect(filmsIn(html), id).toEqual([]);
         expect(html, id).not.toContain('bench-scene');
         expect(row(html), id).toEqual([]);
         expect(html, id).toMatch(/\/hippos\/connect\/(hello|missed|waiting)\.webp/);
         if (id !== 'off') expect(row(home(id)), id).toEqual([]);
      }
   });

   it('our own open question comes first, whatever the server says', () => {
      const asked = waiting('reading', { ...NOTHING, token: 'tok', items: [{ label: 'Who pays you?', hint: null, kind: 'question' }] });
      expect(filmsIn(asked)).toEqual([]);
      expect(row(asked)).toEqual([]);
      expect(asked).toContain('hello.webp');
   });

   it('before the server has answered: the picture it always had in the same room, no film and no step', () => {
      const html = renderToStaticMarkup(h(WaitingCard, { className: '', language: 'en', preview: NOTHING }));
      expect(html).toContain('bench-scene');
      expect(html).toContain('/hippos/connect/waiting.webp');
      expect(filmsIn(html)).toEqual([]);
      expect(row(html)).toEqual([]);
      expect(checkProgress(null)).toBeNull();
      expect(checkProgress({ ...nextStepJustSent(), stage: 'papers' })).toBeNull();
   });

   it('the card on home has the steps and no picture', () => {
      expect(row(home('reading'))).toEqual(READING);
      expect(row(home('reading_slow'))).toEqual(DECIDING);
      expect(filmsIn(home('reading'))).toEqual([]);
   });

   it('the card leaves the steps out where the screen already shows how far they are', () => {
      const card = nextStepCard(NEXT_STEP_SAMPLES.reading, { now: NEXT_STEP_SAMPLE_NOW });
      if (!card) throw new Error('no card');
      const html = renderToStaticMarkup(h(NextStepCard, { card, language: 'en', checkSteps: false }));
      expect(row(html)).toEqual([]);
      expect(html).toContain('data-testid="next-step-card"');
   });

   it('is one still picture with motion off', () => {
      motionOff(true);
      expect(waiting('reading')).toContain('bench-read-still.webp');
      expect(waiting('reading')).not.toContain('film/bench.webp');
   });

   it('the window has the sky of their own hour, the light always inside it', () => {
      const parts = Array.from({ length: 24 }, (_, hour) => windowSky(hour));
      expect(parts.map((sky) => sky.part).join(' ')).toBe(
         [
            ...Array(5).fill('night'),
            ...Array(2).fill('dawn'),
            ...Array(10).fill('day'),
            ...Array(2).fill('dusk'),
            ...Array(5).fill('night')
         ].join(' ')
      );
      for (const { light } of parts) {
         expect(light.along).toBeGreaterThanOrEqual(0);
         expect(light.along).toBeLessThanOrEqual(1);
         expect(light.top).toBeGreaterThanOrEqual(0);
         expect(light.top).toBeLessThanOrEqual(78);
      }
   });

   it('a loop can begin somewhere else in the film', () => {
      const line = filmTimeline(WAIT_FILMS.benchRead);
      expect(filmAnimation(line, true)).toBe(`moodeng-film-bench-read ${line.totalMs}ms step-end infinite`);
      expect(filmAnimation(line, true, 4000)).toBe(`moodeng-film-bench-read ${line.totalMs}ms step-end -4000ms infinite`);
   });
});

describe('the loan request as a board', () => {
   const cardOf = (key: RequestCardKey): RequestCard => ({
      key,
      now: key === 'on_board' ? 3 : 1,
      items: key === 'needs_you' ? [{ kind: 'video' }] : []
   });
   let host: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      host = document.createElement('div');
      root = createRoot(host);
   });
   afterEach(() => act(() => root.unmount()));
   const show = async (key: RequestCardKey, requestId?: string, popup = false) =>
      act(async () =>
         root.render(
            h(
               MemoryRouter,
               null,
               h(RequestStatusCard, { card: cardOf(key), language: 'en', onAction: nothing, requestId, key: 'card' }),
               h(SuccessModal, { clickOutsideRef: undefined, isOpen: popup, onClose: nothing, status: cardOf(key), key: 'popup' })
            )
         )
      );
   /** The sheet is there: the film starts. */
   const play = async () => {
      const sheet = () => host.querySelector('img[src="/hippos/film/pinboard.webp"]')!;
      await act(async () => sheet().dispatchEvent(new Event('load')));
      const start = new Event('animationstart', { bubbles: true });
      Object.assign(start, { animationName: `moodeng-film-${host.querySelector('[data-film]')?.getAttribute('data-film')}` });
      await act(async () => sheet().dispatchEvent(start));
   };
   const films = () => filmsIn(host.innerHTML);
   const again = async () => {
      act(() => root.unmount());
      root = createRoot(host);
   };

   it('is under the cloth while we check it, and has no picture when the next move is theirs', async () => {
      for (const key of ['checking', 'team', 'amount'] as const) {
         await show(key, 'loan-1');
         expect(films(), key).toEqual(['pinboard-cover']);
      }
      for (const key of ['needs_you', 'ready', 'call', 'missed_call'] as const) {
         await show(key, 'loan-1');
         expect(films(), key).toEqual([]);
      }
   });

   it('the cloth comes off once for each request on this phone', async () => {
      await show('team', 'loan-1');
      await show('on_board', 'loan-1');
      expect(films()).toEqual(['pinboard-unveil']);
      // Not seen before the film has started.
      await again();
      await show('on_board', 'loan-1');
      expect(films()).toEqual(['pinboard-unveil']);
      await play();
      expect(films()).toEqual(['pinboard-unveil']);
      await again();
      await show('on_board', 'loan-1');
      expect(films()).toEqual(['pinboard-open']);
      await again();
      await show('on_board', 'loan-2');
      expect(films()).toEqual(['pinboard-unveil']);
   });

   it('from the cloth to the open board she never disappears, and the new film starts with its own first pose', async () => {
      await show('team', 'loan-7');
      await play();
      const sheet = () => host.querySelector('img[src="/hippos/film/pinboard.webp"]');
      const before = sheet();
      await show('on_board', 'loan-7');
      expect(films()).toEqual(['pinboard-unveil']);
      // The sheet is loaded already: it plays at once, without the first picture in between.
      expect(host.querySelector('[data-film]')?.getAttribute('data-film-state')).toBe('playing');
      // A new element: on the old one Chrome shows the old pose until the second step.
      expect(sheet()).not.toBe(before);
   });

   it('without the id of the request, or without storage: the open board at once', async () => {
      await show('on_board');
      expect(films()).toEqual(['pinboard-open']);
      await again();
      vi.stubGlobal('localStorage', {
         getItem: () => {
            throw new Error('blocked');
         }
      });
      await show('on_board', 'loan-3');
      expect(films()).toEqual(['pinboard-open']);
   });

   it('waits under the cloth while "Request sent" covers it, and while it is off the screen', async () => {
      await show('on_board', 'loan-4', true);
      expect(films()).toEqual(['pinboard-cover']);
      await play();
      await show('on_board', 'loan-4');
      expect(films()).toEqual(['pinboard-unveil']);

      await again();
      let seen: (entries: { isIntersecting: boolean }[]) => void = nothing;
      vi.stubGlobal(
         'IntersectionObserver',
         class {
            constructor(tell: typeof seen) {
               seen = tell;
            }
            observe = nothing;
            disconnect = nothing;
         }
      );
      await show('on_board', 'loan-5');
      expect(films()).toEqual(['pinboard-cover']);
      await act(async () => seen([{ isIntersecting: true }]));
      expect(films()).toEqual(['pinboard-unveil']);
   });

   it('with motion off: the open board as one still, and nothing is used up', async () => {
      motionOff(true);
      await show('on_board', 'loan-6');
      expect(host.innerHTML).toContain('pinboard-open-first.webp');
      expect(host.innerHTML).not.toContain('film/pinboard.webp');
      expect(localStorage.length).toBe(0);
   });

   it('the popup after Send: the cloth while we check, and as it always was in every other state', () => {
      const popup = (status: RequestCard | null) =>
         renderToStaticMarkup(
            h(MemoryRouter, null, h(SuccessModal, { clickOutsideRef: undefined, isOpen: true, onClose: nothing, status }))
         );
      for (const key of ['checking', 'team', 'amount'] as const) {
         expect(filmsIn(popup(cardOf(key))), key).toEqual(['pinboard-cover']);
         expect(popup(cardOf(key)), key).not.toContain('person-checks.webp');
      }
      for (const key of ['needs_you', 'call', 'missed_call'] as const) {
         expect(filmsIn(popup(cardOf(key))), key).toEqual([]);
         expect(popup(cardOf(key)), key).toContain('person-checks.webp');
      }
      expect(filmsIn(popup(cardOf('on_board')) + popup(null))).toEqual([]);
   });

   it('nothing of the request shows while it is under the cloth', () => {
      const covered = [...WAIT_FILMS.boardCover.steps].map((step) => (typeof step === 'number' ? step : step[0]));
      expect(Math.max(...covered)).toBeLessThanOrEqual(4);
      expect(WAIT_FILMS.boardUnveil.loop).toBe(false);
      expect(WAIT_FILMS.boardUnveil.tail).toEqual(WAIT_FILMS.boardOpen.steps);
   });
});

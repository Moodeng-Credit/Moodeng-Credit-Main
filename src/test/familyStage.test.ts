// The family stage on "About you": who stands where, who comes and goes, and the pictures themselves.
import { act, createElement } from 'react';

import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type LastMove, LIFT, MOVE, moveBox, moveSrc, nextMove, nextNewcomers } from '@/components/aboutYou/familyMoves';
import {
   familyFromHome,
   familyOnStage,
   type Home,
   nextCast,
   PEOPLE,
   type PersonKey,
   PLACEHOLDER,
   STAGE_ROOM
} from '@/components/aboutYou/familyPeople';
import FamilyStage from '@/components/aboutYou/FamilyStage';

import type { AboutGender } from '@/lib/aboutYou';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const keys = (gender: AboutGender | null, kids: number | null, others: number | null) =>
   familyOnStage({ gender, kids, others }).people.map(({ key }) => key);
const edges = (people: { key: PersonKey; x: number }[]) => {
   const half = (key: PersonKey) => (PEOPLE[key].height * PEOPLE[key].ratio) / 2;
   return [Math.min(...people.map(({ key, x }) => x - half(key))), Math.max(...people.map(({ key, x }) => x + half(key)))];
};

describe('familyOnStage', () => {
   it('starts with one figure in the middle, then the one they picked', () => {
      expect(familyOnStage({ gender: null, kids: null, others: null }).people).toEqual([{ key: 'you-woman', x: 0, row: 'you', order: 0 }]);
      expect(keys('female', 0, 0)).toEqual(['you-woman']);
      expect(keys('male', 0, 0)).toEqual(['you-man']);
   });

   it('adds the same people in the same order, at most five of each', () => {
      expect(keys('female', 2, 1)).toEqual(['you-woman', 'kid1', 'kid2', 'lola']);
      const all = ['you-man', 'kid1', 'kid2', 'kid3', 'kid4', 'kid5', 'lola', 'lolo', 'ate', 'kuya', 'tita'];
      expect(keys('male', 5, 5)).toEqual(all);
      expect(keys('male', 9, 9)).toEqual(all);
   });

   it('puts each one on their own side of you', () => {
      const { people } = familyOnStage({ gender: 'female', kids: 5, others: 5 });
      const fromYou = Object.fromEntries(people.map(({ key, x }) => [key, x - people[0].x]));
      expect(fromYou).toMatchObject({ kid1: -28, kid2: 28, kid3: -64, kid4: 64, kid5: 0 });
      expect(fromYou).toMatchObject({ lola: 56, lolo: -56, ate: 100, kuya: -100, tita: 142 });
   });

   it('keeps every group in the middle and inside the narrowest stage', () => {
      for (const gender of ['female', 'male'] as const)
         for (let kids = 0; kids <= 5; kids++)
            for (let others = 0; others <= 5; others++) {
               const { people, scale } = familyOnStage({ gender, kids, others });
               const [left, right] = edges(people);
               expect(Math.abs(left + right), `${gender} ${kids} ${others}`).toBeLessThanOrEqual(2);
               expect((right - left) * scale).toBeLessThanOrEqual(STAGE_ROOM + 2);
            }
   });
});

describe('familyFromHome', () => {
   const home = (kids: number, partner = 0, parents = 0, otherFamily = 0): Home => ({ kids, partner, parents, otherFamily });
   const who = (gender: AboutGender | null, at: Home) => familyFromHome({ gender, ...at }).people.map(({ key }) => key);

   it('starts with you alone, also before anything is tapped', () => {
      const none = { kids: null, partner: null, parents: null, otherFamily: null };
      expect(familyFromHome({ gender: null, ...none })).toEqual({ people: [{ key: 'you-woman', x: 0, row: 'you', order: 0 }], scale: 1 });
      expect(who('male', home(0))).toEqual(['you-man']);
   });

   it('gives you the other figure as a partner, right beside you in the back row; without a gender nobody', () => {
      expect(who('female', home(0, 1))).toEqual(['you-woman', 'you-man']);
      expect(who('male', home(0, 1))).toEqual(['you-man', 'you-woman']);
      expect(who(null, home(1, 1, 1))).toEqual(['you-woman', 'lola', 'kid1']);
      const { people } = familyFromHome({ gender: 'female', ...home(5, 1, 2, 3) });
      expect(people[1].row).toBe('back');
      const nearest = Math.min(...people.filter(({ row }) => row === 'back').map(({ x }) => Math.abs(x - people[0].x)));
      expect(Math.abs(people[1].x - people[0].x)).toBe(nearest);
   });

   it('lets them in as partner, parents, other family, kids, and stops at the caps', () => {
      const all = ['you-woman', 'you-man', 'lola', 'lolo', 'ate', 'kuya', 'tita', 'kid1', 'kid2', 'kid3', 'kid4', 'kid5'];
      expect(who('female', home(5, 1, 2, 3))).toEqual(all);
      expect(who('female', home(9, 4, 9, 9))).toEqual(all);
   });

   it('stands everybody where "About you" does when there is no partner', () => {
      const place = ({ people }: ReturnType<typeof familyOnStage>) => Object.fromEntries(people.map(({ key, x }) => [key, x]));
      expect(place(familyFromHome({ gender: 'male', ...home(5, 0, 2, 3) }))).toEqual(
         place(familyOnStage({ gender: 'male', kids: 5, others: 5 }))
      );
   });

   it('keeps every group in the middle, inside the narrowest stage, nobody on the same spot or changing sides', () => {
      for (const gender of ['female', 'male', null] as const)
         for (let kids = 0; kids <= 5; kids++)
            for (let partner = 0; partner <= 1; partner++)
               for (let parents = 0; parents <= 2; parents++)
                  for (let other = 0; other <= 3; other++) {
                     const { people, scale } = familyFromHome({ gender, ...home(kids, partner, parents, other) });
                     const name = [gender, kids, partner, parents, other].join(' ');
                     const [left, right] = edges(people);
                     expect(Math.abs(left + right), name).toBeLessThanOrEqual(2);
                     expect((right - left) * scale, name).toBeLessThanOrEqual(STAGE_ROOM + 2);
                     const back = people.filter(({ row }) => row === 'back');
                     expect(new Set(back.map(({ x }) => x)).size, name).toBe(back.length);
                     for (const { key, x } of back) expect(x > people[0].x, `${name} ${key}`).toBe(['lola', 'ate', 'tita'].includes(key));
                  }
   });
});

describe('nextCast', () => {
   const on = (kids: number, others = 0) => familyOnStage({ gender: 'female', kids, others }).people;
   it('lets only the newcomers wait for each other', () => {
      const one = nextCast([], on(1));
      expect(nextCast(one, on(3, 1)).map(({ key, wait }) => [key, wait])).toEqual([
         ['you-woman', 0],
         ['kid1', 1],
         ['kid2', 0],
         ['kid3', 1],
         ['lola', 2]
      ]);
   });
   it('sends off who is no longer counted, once, and takes them back when counted again', () => {
      const fewer = nextCast(nextCast([], on(2)), on(1));
      expect(fewer.filter(({ leaving }) => leaving).map(({ key }) => key)).toEqual(['kid2']);
      const again = nextCast(fewer, on(2));
      expect(again.map(({ key, leaving }) => [key, leaving])).toEqual([
         ['you-woman', false],
         ['kid1', false],
         ['kid2', false]
      ]);
   });
});

describe('the movements', () => {
   it('show 12 frames, with a rest on the two in the middle', () => {
      expect(MOVE.totalMs).toBe(10 * 100 + 2 * 320);
      expect(MOVE.lastFrame).toBe(11);
      expect(MOVE.css.match(/translate3d/g)).toHaveLength(13);
      expect(LIFT.css).toContain('24.39%'); // frame 4 starts at 400 ms
      expect(LIFT.css).toContain('75.61%'); // frame 7 is over at 1240 ms
   });

   it.each(Object.keys(PEOPLE) as PersonKey[])('%s: the film lies over the still, within the soft edge of the sheet', (key) => {
      const box = moveBox(key);
      const { height, ratio } = PEOPLE[key];
      expect(box.bottom).toBeLessThanOrEqual(0);
      expect(box.bottom).toBeGreaterThan(-1);
      expect(box.height / height).toBeGreaterThanOrEqual(1);
      expect(box.height / height).toBeLessThan(1.03);
      // The aunt's frames are 3 px narrower than her still (her handbag sits closer), so her box starts 1.3 px in.
      expect(box.left).toBeLessThan(1.5);
      expect(box.left + box.width).toBeGreaterThan(height * ratio - 2);
   });

   const moved = (key: PersonKey, repeat: boolean): LastMove => ({ key, repeat, endedAt: 1000 });
   it('gives newcomers their turn first, in the order they came in', () => {
      const people: PersonKey[] = ['you-woman', 'kid1', 'lola'];
      expect(nextMove({ people, newcomers: ['lola', 'kid1'], last: null, now: 0 })).toEqual({ key: 'lola', repeat: false, inMs: 400 });
      // Whose picture is not there yet is passed over.
      expect(nextMove({ people, newcomers: ['kid2', 'kid1'], last: null, now: 0 })?.key).toBe('kid1');
      expect(nextMove({ people: [], newcomers: ['kid2'], last: null, now: 0 })).toBeNull();
   });

   it('then goes round: 5 s after the last newcomer, 7 s from start to start', () => {
      const people: PersonKey[] = ['you-woman', 'kid1', 'lola'];
      const next = (last: LastMove, now = 1000) => nextMove({ people, newcomers: [], last, now });
      expect(next(moved('lola', false))).toEqual({ key: 'you-woman', repeat: true, inMs: 5000 });
      expect(next(moved('you-woman', true))).toEqual({ key: 'kid1', repeat: true, inMs: 7000 - MOVE.totalMs });
      expect(next(moved('kid1', false), 3000)?.inMs).toBe(3000);
      expect(next(moved('kid1', false), 60_000)?.inMs).toBe(400);
      expect(next(moved('kid4', true))?.key).toBe('you-woman');
      expect(nextMove({ people: ['kid1'], newcomers: [], last: moved('kid1', true), now: 1000 })?.key).toBe('kid1');
   });

   it('keeps who waits in line, and puts who comes back at the end', () => {
      const before = [
         { key: 'you-woman', leaving: false },
         { key: 'kid1', leaving: true },
         { key: 'lola', leaving: false }
      ] as const;
      const people = [{ key: 'you-woman' }, { key: 'kid1' }, { key: 'lola' }] as const;
      expect(nextNewcomers(['kid1', 'lola'], before, people)).toEqual(['lola', 'kid1']);
   });
});

describe('FamilyStage', () => {
   let host: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      vi.useFakeTimers();
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
      vi.unstubAllGlobals();
   });
   const show = (gender: AboutGender | null, kids: number | null, others: number | null) =>
      act(() => root.render(createElement(FamilyStage, { gender, kids, others })));
   const there = () => [...host.querySelectorAll<HTMLElement>('[data-person]')].map((el) => el.dataset.person);

   it('is hidden from screen readers and has no words', () => {
      show('female', 5, 5);
      expect(host.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
      const drawn = host.cloneNode(true) as HTMLElement;
      drawn.querySelector('style')?.remove(); // the keyframes
      expect(drawn.textContent).toBe('');
   });

   it('grows and shrinks with the numbers, also before Woman or Man', () => {
      show(null, null, null);
      expect(there()).toEqual([]);
      show(null, 1, null);
      expect(there()).toEqual(['kid1']);
      show('male', 1, 1);
      expect(there()).toEqual(['you-man', 'kid1', 'lola']);
      show('male', 0, 1);
      expect(host.querySelector('[data-person="kid1"] img')?.className).toContain('is-out');
      act(() => vi.advanceTimersByTime(200));
      expect(there()).toEqual(['you-man', 'lola']);
   });

   it('takes who is at home instead of the two numbers', () => {
      const at = (gender: AboutGender | null, home: Home) => act(() => root.render(createElement(FamilyStage, { gender, home })));
      at('female', { kids: 1, partner: null, parents: null, otherFamily: null });
      expect(there()).toEqual(['you-woman', 'kid1']);
      at('female', { kids: 1, partner: 1, parents: 1, otherFamily: 1 });
      expect(there()).toEqual(['you-woman', 'you-man', 'lola', 'ate', 'kid1']);
      at('female', { kids: 1, partner: 0, parents: 1, otherFamily: 1 });
      act(() => vi.advanceTimersByTime(200));
      expect(there()).toEqual(['you-woman', 'lola', 'ate', 'kid1']);
      at(null, { kids: 1, partner: 1, parents: 0, otherFamily: 0 });
      act(() => vi.advanceTimersByTime(200));
      expect(there()).toEqual(['kid1']);
   });

   it('keeps the silhouette until the picture of you is there', () => {
      show('male', null, null);
      expect(host.querySelector('.fs-shape')?.className).not.toContain('is-off');
      act(() => {
         host.querySelector('[data-person="you-man"] img')?.dispatchEvent(new Event('load'));
      });
      expect(host.querySelector('.fs-shape')?.className).toContain('is-off');
      expect(host.querySelector('[data-person="you-man"] img')?.className).toContain('is-in');
   });

   /** In small steps: a timer that is set by the one before it must see the screen in between. */
   const wait = (ms: number) => {
      for (let left = ms; left > 0; left -= 10) act(() => vi.advanceTimersByTime(Math.min(10, left)));
   };
   const fire = (el: Element | null | undefined, event: Event) => act(() => void el?.dispatchEvent(event));
   const still = (key: PersonKey) => host.querySelector<HTMLElement>(`[data-person="${key}"] .fs-person`);
   const film = () => host.querySelector<HTMLElement>('[data-move]');
   const sheet = () => film()?.querySelector('img');
   const mover = () => film()?.closest<HTMLElement>('[data-person]')?.dataset.person;
   const loadStills = () => {
      for (const img of host.querySelectorAll('.fs-person')) fire(img, new Event('load'));
   };
   /** Plays the movement that is on now, to its end. */
   const playOut = () => {
      fire(sheet(), new Event('load'));
      wait(MOVE.totalMs);
      fire(sheet(), new Event('animationend', { bubbles: true }));
   };

   it('lets newcomers move one after the other, then one person every 7 s', () => {
      show('female', 1, 1);
      loadStills();
      wait(260 + 2 * 70 + 390);
      expect(film()).toBeNull();
      wait(20);
      expect(host.querySelectorAll('[data-move]')).toHaveLength(1);
      expect(mover()).toBe('you-woman');
      expect(sheet()?.getAttribute('src')).toBe(moveSrc('you-woman'));
      // The still stays until the sheet is there, and is back when the film is over.
      expect(still('you-woman')?.style.visibility).toBe('');
      fire(sheet(), new Event('load'));
      expect(film()?.dataset.move).toBe('playing');
      expect(still('you-woman')?.style.visibility).toBe('hidden');
      playOut();
      expect(film()).toBeNull();
      expect(still('you-woman')?.style.visibility).toBe('');
      for (const key of ['kid1', 'lola']) {
         wait(410);
         expect(mover()).toBe(key);
         playOut();
      }
      wait(4990);
      expect(film()).toBeNull();
      wait(20);
      expect(mover()).toBe('you-woman');
      playOut();
      wait(7000 - MOVE.totalMs - 20);
      expect(film()).toBeNull();
      wait(30);
      expect(mover()).toBe('kid1');
   });

   it('rests while someone hops in, and lets a mover leave', () => {
      show('female', 1, 0);
      loadStills();
      wait(800);
      playOut();
      wait(410);
      expect(mover()).toBe('kid1');
      fire(sheet(), new Event('load'));
      show('female', 2, 0);
      loadStills();
      expect(film()?.dataset.move).toBe('paused');
      wait(270);
      expect(film()?.dataset.move).toBe('playing');
      show('female', 0, 0);
      expect(film()?.className).toContain('is-out');
      wait(170);
      expect(film()).toBeNull();
      expect(there()).toEqual(['you-woman']);
      // Life goes on for who stayed.
      wait(8000);
      expect(mover()).toBe('you-woman');
   });

   it('lets the new "you" move after a swap', () => {
      show('female', 0, 0);
      loadStills();
      wait(700);
      playOut();
      show('male', 0, 0);
      loadStills();
      wait(700);
      expect(mover()).toBe('you-man');
   });

   it('does not ask again for a sheet that failed', () => {
      show('female', 0, 0);
      loadStills();
      wait(700);
      fire(sheet(), new Event('error'));
      expect(film()).toBeNull();
      expect(still('you-woman')?.style.visibility).toBe('');
      wait(30_000);
      expect(film()).toBeNull();
   });

   it('does not move on a hidden page', () => {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      show('female', 1, 1);
      loadStills();
      wait(30_000);
      expect(film()).toBeNull();
      hidden.mockReturnValue(false);
      fire(document.documentElement, new Event('visibilitychange', { bubbles: true }));
      wait(410);
      expect(mover()).toBe('you-woman');
      hidden.mockRestore();
   });

   it('never moves or fetches a sheet when motion is off or data is saved', () => {
      vi.stubGlobal('navigator', { connection: { saveData: true } });
      show('female', 2, 2);
      loadStills();
      wait(30_000);
      expect(film()).toBeNull();
      expect(host.innerHTML).not.toContain('/moves/');
   });

   const tap = (key: PersonKey) => fire(host.querySelector(`[data-person="${key}"]`), new MouseEvent('click', { bubbles: true }));

   it('lets a tap on someone start their movement at once, whoever was moving', () => {
      show('female', 1, 1);
      loadStills();
      wait(260 + 2 * 70 + 410);
      expect(mover()).toBe('you-woman');
      tap('lola');
      expect(host.querySelectorAll('[data-move]')).toHaveLength(1);
      expect(mover()).toBe('lola');
      // A second tap on the one who is moving changes nothing.
      fire(sheet(), new Event('load'));
      tap('lola');
      expect(film()?.dataset.move).toBe('playing');
      playOut();
      expect(film()).toBeNull();
      // Grandmother has had her turn: the kid, who has not moved yet, is next.
      wait(410);
      expect(mover()).toBe('kid1');
   });

   it('moves the one they tapped also when motion is off or data is saved', () => {
      vi.stubGlobal('navigator', { connection: { saveData: true } });
      show('female', 1, 0);
      loadStills();
      wait(5000);
      expect(film()).toBeNull();
      tap('kid1');
      expect(mover()).toBe('kid1');
      fire(sheet(), new Event('load'));
      expect(film()?.dataset.move).toBe('playing');
      playOut();
      expect(film()).toBeNull();
      wait(30_000);
      expect(film()).toBeNull();
   });

   it('fetches the others 1.2 s after opening, but not on a phone that saves data', () => {
      const fetched: string[] = [];
      vi.stubGlobal(
         'Image',
         class {
            set src(value: string) {
               fetched.push(value);
            }
         }
      );
      show(null, null, null);
      act(() => vi.advanceTimersByTime(1100));
      expect(fetched).toEqual([]);
      act(() => vi.advanceTimersByTime(200));
      expect(fetched).toContain(PEOPLE.kid1.src);
      expect(fetched.join()).not.toContain('/moves/');

      fetched.length = 0;
      act(() => root.unmount());
      root = createRoot(host);
      vi.stubGlobal('navigator', { connection: { saveData: true } });
      show(null, null, null);
      act(() => vi.advanceTimersByTime(3000));
      expect(fetched).toEqual([]);
   });
});

describe('the pictures', () => {
   const file = (key: string) => resolve(process.cwd(), `public/hippos/about-you/people/${key}.webp`);
   it.each([...Object.keys(PEOPLE), 'you-woman-bust', 'you-man-bust'])('%s is small', (key) => {
      const limit = key.endsWith('-bust') ? 8 : key.startsWith('kid') ? 5 : 9;
      expect(statSync(file(key)).size).toBeLessThanOrEqual(limit * 1024);
   });

   it.each(Object.keys(PEOPLE) as PersonKey[])('the movement of %s is small', (key) => {
      const { size } = statSync(resolve(process.cwd(), `public${moveSrc(key)}`));
      expect(size).toBeLessThanOrEqual((key.startsWith('kid') ? 20 : 30) * 1024);
   });

   it('every stand-in is on the list', () => {
      const standIns = [...Object.keys(PEOPLE), 'you-woman-bust', 'you-man-bust'].filter((key) =>
         readFileSync(file(key)).includes('ABOUT-YOU-PLACEHOLDER')
      );
      expect([...PLACEHOLDER]).toEqual(standIns);
   });

   // WAITING FOR THE REAL DRAWINGS: `it.fails` passes only while stand-ins are left. Once the drawings are in
   // (node scripts/about-you-people.mjs), this goes red: change `it(` to `it(`, and it guards them from then on.
   it('no stand-ins are left', () => {
      expect(PLACEHOLDER).toEqual([]);
   });
});

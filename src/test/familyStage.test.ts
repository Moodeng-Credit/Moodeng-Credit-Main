// The family stage on "About you": who stands where, who comes and goes, and the pictures themselves.
import { act, createElement } from 'react';

import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { familyOnStage, nextCast, PEOPLE, type PersonKey, PLACEHOLDER, STAGE_ROOM } from '@/components/aboutYou/familyPeople';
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
      expect(host.textContent).toBe('');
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

   it('keeps the silhouette until the picture of you is there', () => {
      show('male', null, null);
      expect(host.querySelector('.fs-shape')?.className).not.toContain('is-off');
      act(() => {
         host.querySelector('[data-person="you-man"] img')?.dispatchEvent(new Event('load'));
      });
      expect(host.querySelector('.fs-shape')?.className).toContain('is-off');
      expect(host.querySelector('[data-person="you-man"] img')?.className).toContain('is-in');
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

// The month a card asks days of, as its picture (@/lib/monthPicture): which month, where it shows, what is there without a file.
// Made-up dates.
import { act, createElement as h } from 'react';

import { existsSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import FaultCard from '@/components/papersGuide/FaultCard';

import { MONTH_PICTURES, monthOfDays, monthPicture, pictureMonth } from '@/lib/monthPicture';
import { type FaultPaper, faultPicture, heldMonth, paperFault } from '@/lib/paperFaults';
import type { Paper } from '@/lib/papersStep';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import { MONTH_STATES } from '@/views/dashboard-v2/monthStates';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';

const NOW = new Date('2026-12-31T04:00:00Z');
const days = (...list: Array<[string, string]>) => monthOfDays(list.map(([from, to]) => ({ from, to })));
const card = (paper: Paper, now = NOW) => {
   const held = heldMonth(paper);
   return held && paperFault(held, 'en', now);
};

describe('which month', () => {
   it('one month; two months = the one with most days; a tie = the first', () => {
      expect(days(['2026-12-24', '2026-12-31'])).toBe(12);
      expect(days(['2026-11-30', '2026-12-20'])).toBe(12);
      expect(days(['2026-11-10', '2026-12-05'])).toBe(11);
      expect(days(['2026-11-29', '2026-12-02'])).toBe(11);
      expect(days(['2026-12-30', '2027-01-02'])).toBe(12);
      expect(days(['2026-12-31', '2027-01-20'])).toBe(1);
      expect(days(['2026-02-01', '2026-02-28'], ['2026-03-01', '2026-03-31'])).toBe(3);
   });
   it('days on both sides of what we hold are added up; no days = no month', () => {
      expect(days(['2026-11-24', '2026-11-28'], ['2026-12-20', '2026-12-22'])).toBe(11);
      expect(days(['2026-11-29', '2026-11-30'], ['2026-12-20', '2026-12-22'])).toBe(12);
      expect(days()).toBeNull();
      expect(days(['2026-12-20', '2026-12-01'])).toBeNull();
   });
});

describe('on the card', () => {
   it('every month: its own picture, or today’s picture while there is none', () => {
      for (const { today, month, paper } of Object.values(MONTH_STATES)) {
         const c = card(paper, new Date(`${today}T04:00:00Z`));
         const own = MONTH_PICTURES.has(month);
         expect(c?.month, today).toBe(own ? month : undefined);
         expect(c && faultPicture(c), today).toBe(own ? monthPicture(month) : '/papers-faults/short_history-dates.webp');
      }
   });
   it('days before the ones we hold', () => {
      const paper: Paper = {
         ...HELD_STATES['first-22'],
         window: { from: '2026-11-20', to: '2026-12-19', seen: [{ from: '2026-12-02', to: '2026-12-19' }] }
      };
      const c = card(paper, new Date('2026-12-19T04:00:00Z'));
      expect(c?.send).toContain('Nov');
      expect(c?.month).toBe(MONTH_PICTURES.has(11) ? 11 : undefined);
   });
   it('too few days only: a gap, one screen, another fault and another paper keep their own', () => {
      expect(card(HELD_STATES['first-22'])?.month).toBe(12);
      expect(card(HELD_STATES['late-3'])?.month).toBe(12);
      expect(card(HELD_STATES['two-stretches'])).toMatchObject({ variant: 'gap' });
      const month = (paper: FaultPaper) => paperFault(paper, 'en', NOW)?.month;
      expect(card(HELD_STATES['two-stretches'])?.month).toBeUndefined();
      for (const [key, { paper, variant }] of Object.entries(FAULT_STATES))
         if (!(key.startsWith('short_history') && (variant === 'dates' || variant === 'so_far'))) expect(month(paper), key).toBeUndefined();
      expect(month(FAULT_STATES['short_history-dates'].paper)).toBe(12);
   });
   it('a month without a file: today’s picture', () => {
      const dec = [{ from: '2026-12-24', to: '2026-12-31' }];
      expect(pictureMonth(dec, new Set([1, 11]))).toBeNull();
      expect(pictureMonth(dec, new Set([12]))).toBe(12);
      expect(pictureMonth([])).toBeNull();
      expect(faultPicture({ code: 'short_history', picture: 'dates' })).toBe('/papers-faults/short_history-dates.webp');
   });
   it('nothing to ask: no card, so today’s row', () => {
      const all = { from: '2026-12-02', to: '2026-12-31' };
      expect(card({ ...HELD_STATES['first-22'], window: { ...all, seen: [all] } })).toBeNull();
   });
   it('a screen reader hears the month; the other pictures stay silent', async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      const alt = async (paper: FaultPaper, lang: 'en' | 'fil') => {
         const host = document.createElement('div');
         const root = createRoot(host);
         await act(async () => root.render(h(FaultCard, { fault: paperFault(paper, lang, NOW)!, skipTranslate: false })));
         const said = host.querySelector('img')?.getAttribute('alt');
         await act(async () => root.unmount());
         return said;
      };
      expect(await alt(FAULT_STATES['short_history-dates'].paper, 'en')).toBe('December is missing days');
      expect(await alt(FAULT_STATES['short_history-dates'].paper, 'fil')).toBe('May kulang na araw sa Disyembre');
      expect(await alt(FAULT_STATES['short_history-gap'].paper, 'en')).toBe('');
   });
   it('the files: each listed month is there, 15 KB at most', () => {
      for (const month of MONTH_PICTURES) {
         expect(existsSync(`public${monthPicture(month)}`), String(month)).toBe(true);
         expect(statSync(`public${monthPicture(month)}`).size, String(month)).toBeLessThanOrEqual(15_000);
      }
   });
});

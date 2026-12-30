// The "too few days" card: its words per variant (paperFault), what they fall back to without `saw`, and the GCash guide it
// opens (@/lib/papersHowTo). Made-up dates. "Today" is 30 Dec 2026 in the Philippines.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appGuide, hasAppGuide, stepWithDays } from '@/lib/papersHowTo';
import { type Paper, paperApp, paperFault, parseMyPapers, SAW_APPS, type SawApp, shortHistoryDays } from '@/lib/papersStep';
import { HOWTO } from '@/lib/statement/howto';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

const NOW = new Date('2026-12-30T04:00:00Z');
type Row = Parameters<typeof paperFault>[0];
const row = (extra: Partial<Paper> = {}): Row => ({ id: 'papers_history', code: 'short_history', days: null, hint: '', ...extra });
const words = (extra: Partial<Paper>, lang: 'en' | 'fil' = 'en') => {
   const f = paperFault(row(extra), lang, NOW);
   return f && [f.variant, f.title, f.send, f.more];
};
const GAP = {
   from: '2026-10-30',
   days: 53,
   window: {
      from: '2026-10-30',
      to: '2026-12-30',
      seen: [
         { from: '2026-10-30', to: '2026-12-10' },
         { from: '2026-12-20', to: '2026-12-30' }
      ]
   }
};

describe('paperFault: the one fact and the one thing to send', () => {
   it('the six variants', () => {
      expect(words({ days: 12, saw: { provider: 'gcash', from: '2026-12-03', to: '2026-12-14' } })).toEqual([
         'dates',
         'We have 3 Dec to 14 Dec',
         'Send 15 Dec to today too. Same GCash.',
         true
      ]);
      expect(words({ ...GAP, saw: { provider: 'gcash' } })).toEqual([
         'gap',
         'Some days are missing',
         'Send 11 Dec to 19 Dec too. Same GCash.',
         true
      ]);
      expect(words({ days: 34, from: '2026-11-01' })).toEqual(['so_far', 'We see 34 days so far', 'Send from 1 Nov to today.', false]);
      expect(words({ days: 3, saw: { shape: 'one_screen' } })).toEqual([
         'one_screen',
         'This is one screen',
         'Scroll down and screenshot every screen, or send the PDF.',
         false
      ]);
      expect(words({ from: '2026-11-01' })).toEqual([
         'no_dates',
         'The dates we need aren’t on this',
         'Send it from 1 Nov to today.',
         false
      ]);
      expect(words({ days: 12 })).toEqual(['plain', 'This shows 12 days', 'Send the last 30 days, or all of last month.', false]);
   });

   it('the same six in Filipino', () => {
      expect(words({ days: 12, saw: { provider: 'gcash', from: '2026-12-03', to: '2026-12-14' } }, 'fil')?.slice(1, 3)).toEqual([
         'Meron na kaming 3 Dec hanggang 14 Dec',
         'I-send din ang 15 Dec hanggang ngayon. Sa parehong GCash.'
      ]);
      expect(words(GAP, 'fil')?.slice(1, 3)).toEqual(['May kulang na mga araw', 'I-send din ang 11 Dec hanggang 19 Dec.']);
      for (const extra of [
         { days: 34, from: '2026-11-01' },
         { days: 3, saw: { shape: 'one_screen' as const } },
         { from: '2026-11-01' },
         { days: 12 }
      ]) {
         const [en, fil] = [words(extra), words(extra, 'fil')];
         expect(fil?.[0]).toBe(en?.[0]);
         expect(fil?.[1]).not.toBe(en?.[1]);
         expect(fil?.[2]).not.toBe(en?.[2]);
      }
   });

   it('never guesses: no dates, half the dates, dates turned around or outside the last 30 days = the plain words', () => {
      const plain = ['plain', 'This shows 12 days', 'Send the last 30 days, or all of last month.', false];
      expect(words({ days: 12, saw: {} })).toEqual(plain);
      expect(words({ days: 12, saw: { from: '2026-12-03' } })).toEqual(plain);
      expect(words({ days: 12, saw: { from: '2026-12-14', to: '2026-12-03' } })).toEqual(plain);
      expect(words({ days: 12, saw: { from: '2026-09-03', to: '2026-09-14' } })).toEqual(plain);
      expect(words({})).toEqual(['plain', 'This is too short', 'Send the last 30 days, or all of last month.', false]);
      expect(words({ days: 1 })?.[1]).toBe('This shows 1 day');
   });

   it('the days asked for are the ones missing, also when they are the older ones', () => {
      expect(words({ days: 12, saw: { from: '2026-12-19', to: '2026-12-30' } })?.[2]).toBe('Send 1 Dec to 18 Dec too.');
      // Two months, only the newest one here: no day is missing in the middle.
      const newest = { from: '2026-10-30', to: '2026-12-30', seen: [{ from: '2026-12-01', to: '2026-12-30' }] };
      expect(words({ days: 30, from: '2026-10-30', window: newest })).toEqual([
         'so_far',
         'We see 30 days so far',
         'Send 30 Oct to 30 Nov too.',
         true
      ]);
   });

   it('names the app only when we know it', () => {
      expect(paperApp({ hint: 'From the same Maya as last time, from 30 Oct to today' })).toBe('maya');
      expect(paperApp({ hint: 'The last 30 days' })).toBeNull();
      for (const id of Object.keys(SAW_APPS) as SawApp[]) expect(HOWTO[id].name).toBe(SAW_APPS[id]);
   });

   it('other papers and other faults keep their line; the server’s answer does not carry `saw` yet', () => {
      expect(paperFault({ ...row({ days: 12 }), code: 'old_history' }, 'en', NOW)).toBeNull();
      expect(paperFault({ ...row({ days: 12 }), id: 'papers_payslips' }, 'en', NOW)).toBeNull();
      const parsed = parseMyPapers({
         on: true,
         papers: [
            { id: 'papers_history', state: 'not_enough', code: 'short_history', days: 12, saw: { from: '2026-12-03', to: '2026-12-14' } }
         ]
      });
      expect(parsed?.on && parsed.papers[0]).not.toHaveProperty('saw');
   });
});

describe('the GCash guide', () => {
   const days = (extra: Partial<Paper>) => shortHistoryDays(row(extra), NOW);

   it('opens at the dates, filled in, in at most four steps of the table', () => {
      const g = appGuide('gcash', 'dates', days({ saw: { from: '2026-12-03', to: '2026-12-14' } }), 'en');
      expect(g?.name).toBe('GCash');
      expect(g?.steps).toHaveLength(4);
      expect(g?.steps.filter((s) => s.fix)).toEqual([
         { pic: 'range', first: 'Check your email address', text: 'Pick 15 Dec to today', fix: true }
      ]);
      expect(g?.steps[0].text).toBe('Open GCash. Tap Transactions or Activity. Scroll down. Tap “Request transaction history”');
      expect(g?.steps[3].note).toContain('Spam');
   });

   it('one screen of a long list opens the screenshots way', () => {
      const g = appGuide('gcash', 'one_screen', days({}), 'en');
      expect(g?.steps.map((s) => s.text)).toEqual([
         'Open GCash. Tap Transactions',
         'Tap Load More until you see 1 Dec',
         'Screenshot every page from 1 Dec to today'
      ]);
      expect(g?.steps[1].fix).toBe(true);
   });

   it('Filipino gets the dates too: no "30 araw" is left', () => {
      for (const variant of ['dates', 'one_screen'] as const) {
         const text = JSON.stringify(appGuide('gcash', variant, days({ from: '2026-10-30' }), 'fil')?.steps);
         expect(text).toContain('30 Oct');
         expect(text).not.toContain('30 araw');
      }
      expect(stepWithDays('I-tap ang Submit Request', days({}).ranges[0], '2026-12-30', 'fil')).toBe('I-tap ang Submit Request');
   });

   it('no guide for an app without one', () => {
      expect(hasAppGuide('maya')).toBe(false);
      expect(hasAppGuide(null)).toBe(false);
      expect(appGuide('maya', 'dates', days({}), 'en')).toBeNull();
   });
});

describe('the card in the papers step', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (state: string) =>
      act(async () => root.render(h(MemoryRouter, { initialEntries: [`/papers-step-preview?state=${state}`] }, h(PapersStepPreview))));
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
   beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
   });

   it('one button, straight to the files; the link swaps the card for the guide and back', async () => {
      await show('short-dates');
      expect(at('paper-fault')?.textContent?.replaceAll('\u00a0', ' ')).toContain('We have 3 Dec to 14 Dec');
      const clicks = vi.spyOn(at('paper-input-papers_history') as HTMLInputElement, 'click').mockImplementation(() => undefined);
      await act(async () => at('paper-fault-send')?.click());
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-testid=guide-sheet]')).toBeNull();
      expect(at('paper-how')?.textContent).toBe('How to get it from GCash');
      await act(async () => at('paper-how')?.click());
      expect(at('app-guide-fix')?.textContent?.replaceAll('\u00a0', ' ')).toContain('Pick 15 Dec to today');
      expect(at('paper-fault')).toBeNull();
      expect(at('paper-fault-send')).toBeNull();
      await act(async () => at('app-guide-send')?.click());
      expect(clicks).toHaveBeenCalledTimes(2);
      await act(async () => at('app-guide-back')?.click());
      expect(at('paper-fault')).not.toBeNull();
   });

   it('app not known: the link opens the example sheet', async () => {
      await show('short-plain');
      expect(at('paper-how')?.textContent).toBe('How to get it');
      await act(async () => at('paper-how')?.click());
      expect(document.querySelector('[data-testid=guide-sheet]')).not.toBeNull();
   });

   it('another fault keeps the row as it is today', async () => {
      await show('half');
      expect(at('paper-fault')).toBeNull();
      expect(at('paper-fix')?.textContent).toContain('GCash or bank history');
   });
});

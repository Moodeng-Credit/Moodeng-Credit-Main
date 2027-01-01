// One month of history asked, the row says plain "missing", and we hold some of its days: the form names only the days that are
// missing, in the card of a history that is too short (heldMonth in @/lib/paperFaults). Made-up dates; "today" is 31 Dec 2026.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { faultPicture, heldMonth, heldMonthLine, paperApp, paperFault } from '@/lib/paperFaults';
import { openGuide } from '@/lib/papersHowTo';
import { missingDaysLine, type Paper, parseMyPapers } from '@/lib/papersStep';
import { type DayRange, missingDays, MONTH_SPARE } from '@/lib/twoMonths';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

const NOW = new Date('2026-12-31T04:00:00Z');
const ROW = HELD_STATES['first-22'];
const card = (paper: Paper, lang: 'en' | 'fil' = 'en') => {
   const held = heldMonth(paper);
   return held && paperFault(held, lang, NOW);
};
const say = (paper: Paper, lang: 'en' | 'fil' = 'en') => {
   const c = card(paper, lang);
   return c && `${c.title} | ${c.send} | ${c.picture} | ${c.action}`;
};

describe('the days we hold, the days to send', () => {
   it.each([
      // The six shapes on live.
      ['first-22', 'Your history shows 2 Dec to 23 Dec | Send 24 Dec to today too. | dates | add'],
      ['first-8', 'Your history shows 2 Dec to 9 Dec | Send 10 Dec to today too. | dates | add'],
      ['first-11', 'Your history shows 2 Dec to 12 Dec | Send 13 Dec to today too. | dates | add'],
      ['middle-4', 'Your history shows 4 days so far | Send 2 Dec to today. | so_far | add'],
      ['late-3', 'Your history shows 3 days so far | Send 2 Dec to today. | so_far | add'],
      ['late-2', 'Your history shows 2 days so far | Send 2 Dec to today. | so_far | add'],
      // Others that can come.
      ['last-22', 'Your history shows 10 Dec to 31 Dec | Send 2 Dec to 9 Dec too. | dates | add'],
      ['middle-10', 'Your history shows 8 Dec to 17 Dec | Send 2 Dec to 7 Dec and 18 Dec to today too. | dates | add'],
      ['two-stretches', 'Your history is missing some days | Send 11 Dec to 17 Dec too. | gap | add'],
      ['four-holes', 'Your history is missing some days | Send 9 Dec to today too. | gap | add'],
      // The server names the app the days came from; a few days only are asked all over again, from any account.
      ['gcash-first-22', 'Your history shows 2 Dec to 23 Dec | Send 24 Dec to today too. Same GCash. | dates | add'],
      ['gotyme-two-stretches', 'Your history is missing some days | Send 11 Dec to 17 Dec too. Same GoTyme. | gap | add'],
      [
         'unionbank-middle-10',
         'Your history shows 8 Dec to 17 Dec | Send 2 Dec to 7 Dec and 18 Dec to today too. Same UnionBank. | dates | add'
      ],
      ['gcash-late-3', 'Your history shows 3 days so far | Send 2 Dec to today. | so_far | add'],
      // Their list stops before today: the month ends there, and "today" is not said.
      ['quiet-since-23', 'Your history shows 2 Dec to 23 Dec | Send 24 Nov to 1 Dec too. Same GCash. | dates | add'],
      ['quiet-three-weeks', 'Your history shows 20 Nov to 10 Dec | Send 11 Nov to 19 Nov too. Same GCash. | dates | add'],
      ['quiet-few', 'Your history shows 3 days so far | Send 26 Nov to 25 Dec. | so_far | add']
   ])('%s', (name, words) => {
      expect(say(HELD_STATES[name])).toBe(words);
      const [en, fil] = [card(HELD_STATES[name]), card(HELD_STATES[name], 'fil')];
      expect([fil?.variant, fil?.action]).toEqual([en?.variant, en?.action]);
      expect(fil?.title).not.toBe(en?.title);
      expect(fil?.send).toMatch(/hanggang/);
      expect(fil?.send).not.toMatch(/ to | and /);
   });

   it('names the app only when the row does', () => {
      const same = { ...ROW, hint: 'From the same GCash as last time: all of the last 30 days, with the dates showing' };
      expect(say(same)).toContain('Send 24 Dec to today too. Same GCash.');
      expect(say({ ...HELD_STATES['late-3'], hint: same.hint })).toContain('Send 2 Dec to today. Same GCash.');
   });

   it('the app in Filipino, and right after a send too', () => {
      expect(card(HELD_STATES['gcash-first-22'], 'fil')?.send).toBe('I-send din ang 24 Dec hanggang ngayon. Sa parehong GCash.');
      expect(card(HELD_STATES['gcash-late-3'], 'fil')?.send).not.toContain('parehong');
      const fresh = { ...HELD_STATES['gcash-first-22'], state: 'not_enough', code: 'short_history' } as Paper;
      expect(paperFault(fresh, 'en', NOW)?.send).toContain('Same GCash.');
      // A blurry photo says nothing about where the days before came from.
      expect(paperApp({ ...fresh, code: 'unreadable' })).toBeNull();
   });

   it('the server’s window: an app we know is kept, anything else is dropped', () => {
      const appOf = (app: unknown) => {
         const parsed = parseMyPapers({ on: true, papers: [{ ...ROW, window: { ...ROW.window, app } }] });
         return parsed?.on ? parsed.papers[0].window : null;
      };
      expect(appOf('maribank')).toEqual({ ...ROW.window, app: 'maribank' });
      for (const bad of [undefined, null, '', 'GCash', 'bank samplebank PHP', 'toString', 1, ['gcash'], { app: 'gcash' }])
         expect(appOf(bad), String(bad)).toEqual(ROW.window);
   });

   it('what is asked is always enough: at most four days stay out', () => {
      const month = { from: '2026-12-02', to: '2026-12-31' };
      const asks = (...seen: DayRange[]) => missingDays({ ...month, seen }, MONTH_SPARE);
      const day = (a: number, b: number) => ({
         from: `2026-12-${String(a).padStart(2, '0')}`,
         to: `2026-12-${String(b).padStart(2, '0')}`
      });
      // Four days are let go, in one hole or two (George, 2027-01-02). Five are not, and a third hole is not.
      expect(asks(day(2, 8), day(13, 31))).toEqual([]);
      expect(asks(day(2, 9), day(12, 20), day(23, 31))).toEqual([]);
      expect(asks(day(2, 8), day(14, 31))).toEqual([day(9, 13)]);
      expect(asks(day(2, 5), day(8, 12), day(15, 17), day(20, 31))).toEqual([day(18, 19)]);
      expect(asks(day(2, 5), day(8, 12), day(15, 20))).toEqual([day(21, 31)]);
      // Two months: every small hole, as before.
      expect(missingDays({ ...month, seen: [day(2, 5), day(8, 12), day(15, 20)] })).toEqual([day(21, 31)]);
      // "1 Dec" instead of "30 Nov" costs a day too.
      const late = { from: '2026-11-30', to: '2026-12-29' };
      expect(missingDays({ ...late, seen: [day(10, 29)] }, MONTH_SPARE)).toEqual([day(1, 9)]);
      expect(missingDays({ ...late, seen: [day(10, 15), day(18, 29)] }, MONTH_SPARE)).toEqual([day(1, 9)]);
      // Any month with holes: what stays out is four days or less.
      const n = (r: DayRange) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 + 1;
      for (let i = 1; i < 2 ** 10; i++) {
         const seen = Array.from({ length: 10 }, (_, k) => k)
            .filter((k) => i & (1 << k))
            .map((k) => day(2 + k * 3, 2 + k * 3 + (i % 3)));
         const asked = asks(...seen);
         const covered = seen.reduce((t, r) => t + n(r), 0) + asked.reduce((t, r) => t + n(r), 0);
         expect(covered, String(i)).toBeGreaterThanOrEqual(26);
      }
   });

   it('no card: nothing held, nothing left to ask, a file not read yet, another state or paper, two months', () => {
      const asked = { from: '2026-12-02', to: '2026-12-31' };
      const none: Array<Partial<Paper>> = [
         { window: undefined },
         { window: { ...asked, seen: [] } },
         { window: { ...asked, seen: [{ from: '2026-10-01', to: '2026-10-20' }] } },
         { window: { ...asked, seen: [asked] } },
         // One or two quiet days at the end are not asked for.
         { window: { ...asked, seen: [{ from: '2026-12-02', to: '2026-12-29' }] } },
         { received: { at: '2026-12-31T03:00:00+00:00' } },
         { state: 'waiting_team' },
         { state: 'reading' },
         { state: 'done' },
         { id: 'papers_pay_lands' },
         { from: '2026-10-31' },
         { label: 'Two months of GCash or bank history' }
      ];
      for (const extra of none) expect(heldMonth({ ...ROW, ...extra }), JSON.stringify(extra)).toBeNull();
   });

   it('as the server sends it', () => {
      const parsed = parseMyPapers({ on: true, papers: [{ ...ROW, done: false }] });
      expect(parsed && parsed.on && say(parsed.papers[0])).toContain('Send 24 Dec to today too.');
   });

   it('the same days say the same right after a send; there a few days keep the words they had', () => {
      const fresh = (paper: Paper) =>
         paperFault({ ...paper, state: 'not_enough', code: 'short_history', saw: { kind: 'history' } } as Paper, 'en', NOW);
      for (const name of ['first-22', 'first-8', 'first-11', 'last-22', 'middle-10', 'two-stretches', 'four-holes'])
         expect(fresh(HELD_STATES[name]), name).toEqual(card(HELD_STATES[name]));
      expect(fresh(HELD_STATES['late-3'])?.title).toBe('Your history shows 23 Dec to 25 Dec');
      expect(fresh(HELD_STATES['late-3'])?.send).toBe('Send 2 Dec to 22 Dec and 26 Dec to today too.');
      // A row with a fault is never taken over.
      expect(heldMonth({ ...ROW, state: 'not_enough', code: 'unreadable' })).toBeNull();
   });

   it('the guide opens on the same days', () => {
      const guide = (name: string) => {
         const held = heldMonth(HELD_STATES[name])!;
         return JSON.stringify(openGuide(held, paperFault(held, 'en', NOW)!, 'en', { app: 'gcash' }, NOW)?.guide?.steps);
      };
      expect(guide('first-22')).toContain('Pick 24 Dec to today');
      expect(guide('late-3')).toContain('Pick 2 Dec to today');
      // The app is known: its guide at once, whatever they told us before. A few days only: which app is still theirs to say.
      const opens = (name: string, picks = {}) => {
         const held = heldMonth(HELD_STATES[name])!;
         return openGuide(held, paperFault(held, 'en', NOW)!, 'en', picks, NOW);
      };
      expect(opens('first-22')).toEqual({ pick: 'app' });
      const gcash = opens('gcash-first-22', { app: 'maya' });
      expect([gcash?.asked, JSON.stringify(gcash?.guide)]).toEqual([null, expect.stringContaining('GCash')]);
      expect(JSON.stringify(gcash?.guide?.steps)).toContain('Pick 24 Dec to today');
      expect(JSON.stringify(opens('gotyme-two-stretches')?.guide)).toContain('GoTyme');
      expect(opens('gcash-late-3')).toEqual({ pick: 'app' });
      expect(JSON.stringify(opens('quiet-since-23')?.guide?.steps)).toContain('Pick 24 Nov to 1 Dec');
   });

   it('Indonesian, Thai and Vietnamese get the line two months have', () => {
      const line = (name: string, lang: 'id' | 'th' | 'vi') => heldMonthLine(heldMonth(HELD_STATES[name])!, lang, NOW);
      expect(line('first-22', 'id')).toBe('Sekarang tambahkan 24 Des sampai hari ini.');
      expect(line('late-3', 'id')).toBe('Sekarang tambahkan 2 Des sampai hari ini.');
      expect(line('gcash-first-22', 'id')).toBe('Sekarang tambahkan 24 Des sampai hari ini, dari GCash yang sama.');
      expect(line('quiet-since-23', 'id')).toBe('Sekarang tambahkan 24 Nov sampai 1 Des, dari GCash yang sama.');
      expect(line('gcash-late-3', 'id')).toBe('Sekarang tambahkan 2 Des sampai hari ini.');
      expect(line('first-22', 'th')).toContain('24 ธ.ค.');
      expect(line('first-22', 'vi')).toContain('hôm nay');
   });
});

describe('on the loan form', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (state: string, lang = 'en') => {
      const path = `/papers-step-preview?state=${state}&lang=${lang}`;
      return act(async () => root.render(h(MemoryRouter, { initialEntries: [path], key: path }, h(PapersStepPreview))));
   };
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
   const said = (id: string) => at(id)?.textContent?.replaceAll('\u00a0', ' ').replaceAll('\u2060', '');
   beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      window.localStorage.clear();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
   });

   it('every shape, both languages: the card, its picture, "Add the missing days", the pictures of a short history', async () => {
      for (const name of Object.keys(HELD_STATES))
         for (const lang of ['en', 'fil'] as const) {
            await show(`history-held-${name}`, lang);
            const c = card(HELD_STATES[name], lang);
            expect(said('paper-fault'), name).toContain(c?.title);
            expect(said('paper-fault'), name).toContain(c?.send);
            expect(at('paper-fault')?.querySelector('img')?.getAttribute('src')).toBe(c && faultPicture(c));
            expect(at('guide-strip')?.innerHTML, name).toContain('history-one-screen');
         }
      await show('history-held-first-22');
      expect(said('paper-fault-send')).toBe('Add the missing days');
      expect(said('paper-how')).toBe('How to get it');
      await show('history-held-gcash-first-22');
      expect(said('paper-how')).toBe('How to get it from GCash');
      await act(async () => at('paper-how')?.click());
      expect(said('app-guide')).toContain('Pick 24 Dec to today');
      await show('history-held-gcash-late-3');
      expect(said('paper-how')).toBe('How to get it');
      const clicks = vi.spyOn(at('paper-input-papers_history') as HTMLInputElement, 'click').mockImplementation(() => undefined);
      await act(async () => at('paper-fault-send')?.click());
      expect(clicks).toHaveBeenCalledTimes(1);
   });

   it('nothing held: today’s row; two months: the line and the bar it had', async () => {
      await show('missing');
      expect(at('paper-fault')).toBeNull();
      expect(said('paper-hint')).toBe('Best: a PDF of the last 30 days or all of last month. Or screenshots with the dates.');
      await show('twostatement');
      expect(at('paper-fault')).toBeNull();
      expect(said('paper-hint')).toBe('Loans over $20 need two months.Now add 1 Oct to 31 Oct.');
      expect(at('two-months-bar')).not.toBeNull();
      const two = {
         id: 'papers_history' as const,
         label: 'Two months of GCash or bank history',
         hint: '',
         from: '2026-10-31',
         window: { from: '2026-10-31', to: '2026-12-31', seen: [{ from: '2026-12-01', to: '2026-12-31' }] }
      };
      expect(missingDaysLine(two, 'en')).toBe('Now add 1 Nov to 30 Nov.');
   });
});

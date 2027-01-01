// The PDF of a history first, screenshots second: the route a guide opens on, the way to the other one, the line "Easier: get the
// PDF from …" and when it may show, the empty row's words, and /guide/history. Made-up papers; "today" is 31 Dec 2026.
import { act, createElement as h } from 'react';

import posthog from 'posthog-js';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GUIDE_COPY, guideRoutes } from '@/app/screen/HistoryGuidePage';
import { type FaultPaper, heldMonth, paperFault } from '@/lib/paperFaults';
import { GUIDE_APPS, hasPdf, openGuide } from '@/lib/papersHowTo';
import type { SawApp } from '@/lib/papersStep';
import { easierPdf, PDF_COPY, pdfHint, readSentAs, saveSentAs, sentAs } from '@/lib/pdfFirst';
import { PROVIDER_IDS } from '@/lib/statement/howto';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

const NOW = new Date('2026-12-31T04:00:00Z');
const PDF_APPS: SawApp[] = ['gcash', 'bpi', 'unionbank', 'gotyme', 'cimb', 'maribank', 'metrobank'];
const NO_PDF: SawApp[] = ['maya', 'bdo', 'landbank', 'securitybank'];
/** Held 3 to 14 Dec, from this app. */
const short = (provider?: SawApp, extra: Partial<FaultPaper> = {}): FaultPaper => ({
   ...FAULT_STATES['short_history-dates'].paper,
   saw: { ...(provider ? { provider } : {}), from: '2026-12-03', to: '2026-12-14', adds_up: true },
   ...extra
});
const open = (paper: FaultPaper, way?: 'pdf' | 'shots' | 'easier') =>
   openGuide(paper, paperFault(paper, 'en', NOW)!, 'en', {}, NOW, way)?.guide;
const line = (paper: FaultPaper, as: 'photos' | 'pdf' | null = 'photos') => easierPdf(paper, paperFault(paper, 'en', NOW)!, as, NOW);

describe('which way a guide opens on', () => {
   it('the apps with a PDF a person can make on a phone, and those without', () => {
      const asked = { id: 'papers_history' } as const;
      expect(GUIDE_APPS.filter((app) => hasPdf(app, asked, NOW)).sort()).toEqual([...PDF_APPS].sort());
      expect(NO_PDF.every((app) => hasPdf(app, asked, NOW) === null)).toBe(true);
      expect(hasPdf('other', asked, NOW)).toBeNull();
      // Whole-month files: two for two months, none where the pay must show up to today.
      expect(hasPdf('maribank', { id: 'papers_history', from: '2026-10-31' }, NOW)).toBe('two');
      expect(hasPdf('gcash', { id: 'papers_history', from: '2026-10-31' }, NOW)).toBe('one');
      expect(hasPdf('maribank', { id: 'papers_pay_lands', from: '2026-11-30' }, NOW)).toBeNull();
   });

   it('the PDF first, screenshots a tap away, and back', () => {
      for (const app of ['gcash', 'bpi', 'unionbank', 'gotyme', 'metrobank'] as const) {
         expect(open(short(app)), app).toMatchObject({ way: 'pdf', other: 'shots', oneFile: true });
         expect(open(short(app), 'shots'), app).toMatchObject({ way: 'shots', other: 'pdf' });
      }
      for (const app of NO_PDF) {
         expect(open(short(app)), app).toMatchObject({ way: 'shots' });
         expect(open(short(app)), app).not.toHaveProperty('other');
         expect(open(short(app), 'pdf')?.way, app).toBe('shots');
      }
   });

   it('whole-month files: screenshots for a few days of this month, the full last month when they want the PDF', () => {
      expect(open(short('maribank'))).toMatchObject({ way: 'shots', other: 'pdf' });
      const pdf = open(short('maribank'), 'pdf');
      expect(pdf?.way).toBe('pdf');
      expect(JSON.stringify(pdf?.steps)).toContain('Pick November');
      expect(JSON.stringify(pdf?.steps)).toContain('Last month’s full one is enough');
   });

   it('a mistake in the screenshots opens the PDF at its first step; a file they could not open never does', () => {
      const at = (state: string, way?: 'shots') => {
         const paper = { ...FAULT_STATES[state].paper, saw: { ...FAULT_STATES[state].paper.saw, provider: 'gcash' as const } };
         const guide = open(paper, way);
         return [guide?.way, guide?.steps.findIndex((s) => s.fix), guide?.other];
      };
      for (const state of ['short_history-one_screen', 'wrong_paper-home_screen', 'cut_off-top', 'unreadable-glare'])
         expect(at(state), state).toEqual(['pdf', 0, 'shots']);
      expect(at('short_history-one_screen', 'shots')).toEqual(['shots', 1, 'pdf']);
      for (const state of ['locked_pdf-give_up', 'unreadable-file']) expect(at(state)[0], state).toBe('shots');
      expect(at('locked_pdf-give_up')[2]).toBeUndefined();
   });

   it('the last step: how to save it, and where the password is', () => {
      const gcash = open(short('gcash'))?.steps.at(-1);
      expect(gcash?.save).toBe(true);
      expect(gcash?.lines?.[0]).toContain('delacruz1234');
      const metro = open(short('metrobank'))?.steps;
      expect(metro?.find((x) => x.fix)?.lines).toEqual(['If it asks for dates: 15 Dec to today']);
      expect(metro?.at(-1)?.lines).toEqual([expect.stringContaining('123401Jun2001')]);
      expect(open(short('gotyme'))?.steps.find((s) => s.save)?.pic).toBe('mail');
      expect(open(short('gcash'), 'shots')?.steps.some((s) => s.save || s.lines)).toBe(false);
   });
});

describe('"Easier: get the PDF from …"', () => {
   it('after photos, on too few days, for an app that makes one file', () => {
      expect(line(short('gcash'))).toBe('gcash');
      expect(line(short('maribank'))).toBe('maribank');
      for (const state of ['short_history-gap', 'short_history-so_far']) expect(line(FAULT_STATES[state].paper), state).toBe('gcash');
      expect(PDF_COPY.en.easier('gcash')).toBe('Easier: get the PDF from GCash. One file, no gaps.');
   });

   it('never after a PDF, when we do not know how it came, which app, or when there is no such file', () => {
      expect(line(short('gcash'), 'pdf')).toBeNull();
      expect(line(short('gcash'), null)).toBeNull();
      expect(line(short())).toBeNull();
      for (const app of NO_PDF) expect(line(short(app)), app).toBeNull();
      // Two months from an app with one file a month.
      expect(line(short('maribank', { from: '2026-10-31' }))).toBeNull();
      for (const state of ['short_history-one_screen', 'short_history-no_dates', 'old_history-ends', 'cut_off-plain', 'no_money-plain'])
         expect(line({ ...FAULT_STATES[state].paper, saw: { ...FAULT_STATES[state].paper.saw, provider: 'gcash' } }), state).toBeNull();
      // Days from before: no send to speak of, so its `doc` is empty and we do not know.
      expect(readSentAs('me', heldMonth(HELD_STATES['gcash-first-22'])?.doc ?? null)).toBeNull();
   });

   it('how it was sent: kept for that send only', () => {
      window.localStorage.clear();
      expect(sentAs([{ name: 'a.jpg', type: 'image/jpeg' }])).toBe('photos');
      expect(
         sentAs([
            { name: 'a.jpg', type: 'image/jpeg' },
            { name: 'b.PDF', type: '' }
         ])
      ).toBe('pdf');
      saveSentAs('me', 'send-1', 'photos');
      expect(readSentAs('me', 'send-1')).toBe('photos');
      expect(readSentAs('me', 'send-2')).toBeNull();
      expect(readSentAs('you', 'send-1')).toBeNull();
      saveSentAs('me', 'send-2', 'pdf');
      expect([readSentAs('me', 'send-1'), readSentAs('me', 'send-2')]).toEqual([null, 'pdf']);
      saveSentAs(null, 'send-3', 'pdf');
      expect(readSentAs(null, 'send-3')).toBeNull();
   });
});

describe('before anything is sent', () => {
   it('the PDF is named first; other hints stay', () => {
      const one = 'The last 30 days, or last month’s full statement, with the dates showing';
      expect(pdfHint(one, 'en')).toMatch(/^Best: a PDF/);
      expect(pdfHint(one, 'fil')).toMatch(/PDF.*screenshots/);
      const same = (app: string) => `From the same ${app} as last time: all of the last 30 days, with the dates showing`;
      expect(pdfHint(same('GCash'), 'en')).toMatch(/^From the same GCash as last time\. Best: a PDF/);
      expect(pdfHint(same('Maya'), 'en')).toBeNull();
      expect(pdfHint('From 23 Oct to today, or the last two months’ full statements', 'en')).toBeNull();
   });

   it('/guide/history: a PDF we are sure of is on top', () => {
      for (const id of PROVIDER_IDS) {
         const routes = guideRoutes(id);
         if (routes.some((r) => r.verified && r.output !== 'screenshots')) expect(routes[0].output, id).not.toBe('screenshots');
      }
      expect(guideRoutes('gcash').map((r) => r.id)).toEqual(['pdf', 'shots']);
      expect(GUIDE_COPY.best.en).toBe('Best: one file for the whole month. Nothing gets skipped.');
   });
});

describe('on the loan form', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (query: string) => {
      const path = `/papers-step-preview?${query}`;
      return act(async () => root.render(h(MemoryRouter, { initialEntries: [path], key: path }, h(PapersStepPreview))));
   };
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
   const tap = (id: string) => act(async () => at(id)?.click());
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
      vi.restoreAllMocks();
      vi.useRealTimers();
   });

   it('after photos: the line takes the place of the link and opens the PDF at step 1; the ways swap; the taps are counted', async () => {
      const capture = vi.spyOn(posthog, 'capture').mockImplementation(() => undefined as never);
      const events = () =>
         capture.mock.calls.filter(([name]) => /easier|guide_way|guide_open/.test(String(name))).map(([name, props]) => [name, props?.way]);
      await show('state=short_history-dates&as=photos');
      expect(at('paper-easier-pdf')?.textContent).toBe('Easier: get the PDF from GCash. One file, no gaps.');
      expect(at('paper-how')).toBeNull();
      await tap('paper-easier-pdf');
      expect(at('app-guide-fix')?.textContent).toContain('Open GCash');
      expect(at('app-guide')?.textContent?.replaceAll('\u00a0', ' ')).toContain('Pick 15 Dec to today');
      expect(at('app-guide-best')?.textContent).toBe('Best: one file. Nothing gets skipped.');
      await tap('app-guide-way');
      expect(at('app-guide-best')).toBeNull();
      expect(at('app-guide')?.textContent).toContain('Screenshot every page');
      await tap('app-guide-way');
      expect(at('app-guide-best')).not.toBeNull();
      expect(events()).toEqual([
         ['paper_easier_pdf', undefined],
         ['paper_guide_open', 'pdf'],
         ['paper_guide_way', 'shots'],
         ['paper_guide_open', 'shots'],
         ['paper_guide_way', 'pdf'],
         ['paper_guide_open', 'pdf']
      ]);
   });

   it('after a PDF, or not known: the link as it was', async () => {
      for (const query of ['state=short_history-dates&as=pdf', 'state=short_history-dates']) {
         await show(query);
         expect(at('paper-easier-pdf'), query).toBeNull();
         expect(at('paper-how')?.textContent, query).toBe('How to get it from GCash');
      }
   });
});

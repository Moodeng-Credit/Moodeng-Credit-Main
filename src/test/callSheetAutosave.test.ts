// What the host types on the call sheet must be saved: when they type during a save, and when they close at once.
// Made-up people.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import type { PaperOpen } from '@/app/admin/user/files/paperRoom';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({ save: vi.fn(), load: vi.fn(), paperOpen: null as ((open: PaperOpen | null) => void) | null }));
vi.mock('@/app/admin/adminSupabase', () => ({
   recheckAdminCallForm: vi.fn(),
   rejectAdminUser: vi.fn(),
   sendAdminCallFacebookSteps: vi.fn()
}));
vi.mock('@/app/admin/callSheetData', () => ({
   EXCHANGES: [],
   INFLUENCERS: [],
   influencerFor: () => null,
   linkReferral: vi.fn(),
   loadBotAnswers: async () => [],
   loadCallSheet: api.load,
   loadCallTranscript: async () => null,
   loadLoanCap: async () => null,
   prefillAnswers: () => ({}),
   removeLoanCap: vi.fn(),
   saveCallScreening: api.save,
   saveLoanCap: vi.fn()
}));
vi.mock('@/app/admin/sharedLoads', () => ({ sharedDossier: async () => null }));
vi.mock('@/app/admin/CallFaces', () => ({ useCallFaces: () => ({}), FaceStrip: () => null }));
const nothing = vi.hoisted(() => () => ({ default: () => null }));
vi.mock('@/app/admin/CallBrief', nothing);
vi.mock('@/app/admin/CallFollowupsPanel', nothing);
vi.mock('@/app/admin/CallSentBack', nothing);
vi.mock('@/app/admin/IndonesiaContactCard', nothing);
vi.mock('@/app/admin/InterviewVideosBlock', nothing);
vi.mock('@/app/admin/ProofHistory', nothing);
vi.mock('@/app/admin/ProofRequestComposer', nothing);
vi.mock('@/app/admin/scorecard/BorrowerScorecard', () => ({
   default: ({ onPaperOpen }: { onPaperOpen: (open: PaperOpen | null) => void }) => {
      api.paperOpen = onPaperOpen;
      return null;
   }
}));
vi.mock('@/app/admin/SocialHandlesLine', nothing);
vi.mock('@/app/admin/TeamNotes', nothing);
vi.mock('@/app/admin/TruthFunnel', nothing);
vi.mock('@/app/admin/user/files/FilesSection', nothing);
vi.mock('@/app/admin/VideoAnswersBlock', nothing);

const { default: CallSheet } = await import('@/app/admin/CallSheet');

const row: AdminCallApprovalRow = {
   userId: 'maria',
   name: 'Maria Santos',
   username: null,
   loanAccessStatus: 'none',
   callStartsAt: '2026-03-02T10:00:00Z',
   host: 'emma',
   joinUrl: null,
   attendance: null,
   outcome: null,
   outcomeAt: null,
   request: null
};
const profile = { displayName: 'Maria Santos', loans: [], gapReasons: [], referralCode: null };
const screening = { id: 's1', callStartsAt: null, answers: {}, notes: '', redFlags: '', score: null, updatedAt: null, updatedBy: null };

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const mount = () =>
   act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(CallSheet, { row, onClose })));
   });
const type = (text: string) =>
   act(async () => {
      const box = host.querySelector('textarea[aria-label="Notes"]') as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
   });
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = (label: string) =>
   act(async () => {
      Array.from(host.querySelectorAll('button'))
         .find((b) => b.textContent === label)
         ?.click();
   });
const savedNotes = () => api.save.mock.calls.map(([input]) => (input as { notes: string }).notes);
const saved = { id: 's1', updatedAt: '2026-03-02T10:10:00Z' };

beforeEach(() => {
   vi.useFakeTimers();
   for (const fn of [api.save, api.load, onClose]) fn.mockReset();
   api.load.mockResolvedValue({ profile, screening });
   api.save.mockResolvedValue(saved);
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   vi.restoreAllMocks();
});

describe('the call sheet saves what was typed', () => {
   it('saves words typed while a slow save was under way', async () => {
      let finish: (v: unknown) => void = () => undefined;
      api.save.mockImplementationOnce(() => new Promise((done) => (finish = done)));
      await mount();
      await type('Sells bread');
      await wait(1300);
      await type('Sells bread with her sister');
      await wait(3000);
      expect(savedNotes()).toEqual(['Sells bread']);
      await act(async () => finish(saved));
      expect(savedNotes()).toEqual(['Sells bread', 'Sells bread with her sister']);
      expect((host.querySelector('textarea[aria-label="Notes"]') as HTMLTextAreaElement).value).toBe('Sells bread with her sister');
   });

   it('saves the last words before it closes', async () => {
      await mount();
      await type('Pays on the 15th');
      await press('Close');
      expect(savedNotes()).toEqual(['Pays on the 15th']);
      expect(onClose).toHaveBeenCalledTimes(1);
   });

   it('saves the last words when the sheet is swapped for another person', async () => {
      await mount();
      await type('Pays on the 15th');
      await act(async () => root.render(null));
      expect(savedNotes()).toEqual(['Pays on the 15th']);
   });

   it('asks before leaving when the last words did not save', async () => {
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      api.save.mockRejectedValue(new Error('No connection'));
      await mount();
      await type('Pays on the 15th');
      await press('Close');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
   });

   it('closes without saving when nothing was typed, and never saves a sheet that did not load', async () => {
      api.load.mockRejectedValue(new Error('timeout'));
      await mount();
      await press('Done');
      await press('Close');
      expect(api.save).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
   });
});

it('papers lie over the left side and leave the form where it is; only the wide window takes more room', async () => {
   await mount();
   const wide = () => host.querySelector('aside')?.parentElement?.className.includes('54rem');
   const under = () => host.querySelector('[data-part-scroller]')?.classList.contains('invisible');
   const close = vi.fn();
   expect([wide(), under()]).toEqual([false, false]);
   await act(async () => api.paperOpen?.({ wide: false, row: null, close }));
   expect([wide(), under()]).toEqual([false, true]);
   await act(async () => api.paperOpen?.({ wide: true, row: null, close }));
   expect(wide()).toBe(true);
   await act(async () => api.paperOpen?.(null));
   expect([wide(), under()]).toEqual([false, false]);
});

it('Escape closes the papers first, the sheet only after that', async () => {
   await mount();
   const close = vi.fn(() => api.paperOpen?.(null));
   await act(async () => api.paperOpen?.({ wide: false, row: null, close }));
   const escape = () => act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
   await escape();
   expect(close).toHaveBeenCalledTimes(1);
   expect(onClose).not.toHaveBeenCalled();
   await escape();
   expect(onClose).toHaveBeenCalledTimes(1);
});

it('the bar lies above what scrolls on the left side, and only parts that draw something are on it', async () => {
   await mount();
   await wait(50);
   const aside = host.querySelector('aside[aria-label="About them"]');
   expect([...(aside?.children ?? [])].map((e) => e.tagName)).toEqual(['NAV', 'DIV']);
   expect(aside?.className).not.toContain('overflow-y-auto');
   expect(aside?.children[1].firstElementChild?.className).toContain('lg:overflow-y-auto');
   expect([...(aside?.querySelectorAll('[data-chip]') ?? [])].map((e) => e.textContent)).toEqual(['Files', 'Filled in']);
   expect([...(aside?.querySelectorAll('[data-part]') ?? [])].map((e) => (e as HTMLElement).dataset.part)).toEqual([
      'brief',
      'notes',
      'sent',
      'files',
      'videos',
      'checks',
      'filled'
   ]);
});

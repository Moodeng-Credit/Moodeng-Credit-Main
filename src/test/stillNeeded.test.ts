// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { askLine, onlyMissing, paperOfItem, parseStillNeeded, rangesText, warningFor } from '@/app/admin/proof/stillNeeded';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';

// The link form says what is on file, what is missing and what we asked today. Made-up people, papers and days.
const api = vi.hoisted(() => ({ agentProofPicks: vi.fn(), createProofRequest: vi.fn(), latestOpenProofLink: vi.fn() }));
vi.mock('@/app/admin/adminSupabase', () => api);
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock('@/app/admin/stillOwes', () => ({ loadStillOwes: () => Promise.resolve(null) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paper = (over: Record<string, unknown> = {}) => ({
   id: 'papers_history',
   label: 'Two months of GCash or bank history',
   done: false,
   state: 'not_enough',
   have: [{ from: '2026-03-10', to: '2026-03-28' }],
   missing: [
      { from: '2026-02-08', to: '2026-03-09' },
      { from: '2026-03-29', to: '2026-04-07' }
   ],
   asked: 4,
   last_asked_at: '2026-04-08T13:32:00Z',
   ...over
});
const payslips = paper({ id: 'papers_payslips', label: 'Payslips for the whole month', done: true, have: [], missing: [], asked: 1 });
const raw = (papers: unknown[] = [paper(), payslips]) => ({
   papers,
   asks: [{ at: '2026-04-08T13:32:00Z', by: 'team', paper: 'papers_history', words: 'GCash or Maya history', ref: 'r1' }],
   asked_24h: 6,
   open_links: 2
});
const parsed = (papers?: unknown[]) => {
   const needed = parseStillNeeded(raw(papers));
   if (!needed) throw new Error('not parsed');
   return needed;
};

describe('reading the answer', () => {
   it('another shape is nothing at all', () => {
      for (const junk of [null, undefined, 'x', 3, [], {}, { papers: 'no' }, { papers: null }]) expect(parseStillNeeded(junk)).toBeNull();
   });
   it('broken rows are left out, the good ones stay', () => {
      const needed = parseStillNeeded({
         papers: [null, 5, { id: 'x' }, paper({ have: 'no', missing: [{ from: 'soon', to: 1 }, null], asked: 'many' })],
         asks: [null, { at: 'never', by: 'team' }, { at: '2026-04-08T13:32:00Z', by: 'robot' }, { at: '2026-04-08T13:32:00Z', by: 'ai' }],
         asked_24h: -2
      });
      expect(needed?.papers).toEqual([
         { id: 'papers_history', label: 'Two months of GCash or bank history', done: false, have: [], missing: [], asked: 0 }
      ]);
      expect(needed?.asks).toEqual([{ at: '2026-04-08T13:32:00Z', by: 'ai', words: '' }]);
      expect(needed).toMatchObject({ asked24h: 0, openLinks: 0 });
   });
});

describe('the words', () => {
   it('days', () => {
      const r = (from: string, to: string) => ({ from, to });
      expect(rangesText([])).toBe('');
      expect(rangesText([r('2026-03-05', '2026-03-05')])).toBe('Mar 5');
      expect(rangesText([r('2026-03-10', '2026-03-28'), r('2026-04-01', '2026-04-04')])).toBe('Mar 10 to Mar 28 and Apr 1 to Apr 4');
      expect(
         rangesText([
            r('2026-03-10', '2026-03-12'),
            r('2026-02-08', '2026-02-09'),
            r('2026-04-01', '2026-04-04'),
            r('2026-03-20', '2026-03-21')
         ])
      ).toBe('4 separate stretches between Feb 8 and Apr 4');
   });
   it('one ask, in Manila time and on one line', () => {
      expect(askLine({ at: '2026-04-08T13:32:00Z', by: 'ai', words: 'Please send\n your history' })).toBe(
         '9:32 pm · AI · Please send your history'
      );
      expect(askLine({ at: '2026-04-08T13:32:00Z', by: 'team', words: 'a'.repeat(200) })).toBe(`9:32 pm · Team · ${'a'.repeat(79)}…`);
   });
});

describe('the warnings', () => {
   it('only for what is clearly the same paper', () => {
      expect(['wallet', 'work', 'address'].map(paperOfItem)).toEqual(['papers_history', 'papers_payslips', 'papers_electric']);
      expect(['visa', 'business', 'remittance', 'school', 'q_job', 'p_abc123'].map(paperOfItem)).toEqual(Array(6).fill(null));
   });
   it('we have it, asked once or twice, asked three times', () => {
      expect(warningFor(['work', 'visa', 'address'], parsed())).toEqual({ work: { level: 'have', text: 'We already have this.' } });
      const at = (asked: number) => warningFor(['wallet'], parsed([paper({ asked })])).wallet;
      expect(at(0)).toBeUndefined();
      expect(at(1)).toEqual({ level: 'asked', text: 'Asked 1 time today already. Ask only for what is still missing.' });
      expect(at(2)?.text).toContain('Asked 2 times today already');
      expect(at(3)).toEqual({ level: 'stop', text: 'Asked 3 times today. Decide with what we have, or call them.' });
      expect(warningFor(['wallet'], null)).toEqual({});
   });
});

describe('ask only for what is missing', () => {
   it('the form’s own item with the exact days; what we have and what has no item are left out', () => {
      expect(onlyMissing(parsed([paper(), payslips, paper({ id: 'papers_gscore', label: 'GScore' })]))).toEqual([
         {
            id: 'wallet',
            kind: 'proof',
            label: 'GCash or Maya history',
            hint: 'Feb 8 to Mar 9 and Mar 29 to Apr 7. We already have the other days.'
         }
      ]);
   });
   it('no days known: the paper itself', () =>
      expect(onlyMissing(parsed([paper({ ...payslips, done: false })]))[0]).toMatchObject({
         id: 'work',
         hint: 'Payslips for the whole month'
      }));
});

describe('the form', () => {
   let root: Root;
   let host: HTMLElement;
   beforeEach(async () => {
      host = document.body.appendChild(document.createElement('div'));
      root = createRoot(host);
      vi.resetAllMocks();
      api.latestOpenProofLink.mockResolvedValue(null);
      api.createProofRequest.mockResolvedValue({ id: 'r1', token: 'made-up-token' });
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
      vi.restoreAllMocks();
   });
   const open = () => act(async () => root.render(createElement(ProofRequestComposer, { userId: 'u1', name: 'Ana', onClose: () => {} })));
   const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
   const press = (name: string) => {
      const found = button(name);
      if (!found) throw new Error(`no button "${name}"`);
      return act(async () => found.click());
   };

   it('asked four times: only the missing days, and one more tap', async () => {
      rpc.mockResolvedValue({ data: raw(), error: null });
      await open();
      expect(host.textContent).toContain('They already have 2 links waiting');
      await press('Proof you work at your company');
      expect(host.textContent).toContain('We already have this.');
      await press('Ask only for what is missing');
      expect(host.textContent).toContain('Asked 4 times today.');
      await press('Make the link for 1 thing');
      expect(api.createProofRequest).not.toHaveBeenCalled();
      await press('Send anyway');
      expect(api.createProofRequest.mock.calls[0][0].items).toEqual(onlyMissing(parsed()));
   });
   it.each([
      ['an error', () => Promise.resolve({ data: null, error: { message: 'no such function' } })],
      ['another shape', () => Promise.resolve({ data: [], error: null })]
   ])('%s: the form of before', async (_, answer) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      rpc.mockImplementation(answer);
      await open();
      expect(host.textContent).not.toContain('Before you ask');
      await press('GCash or Maya history');
      await press('Make the link for 1 thing');
      expect(api.createProofRequest).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);
   });
});

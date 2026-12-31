import { act, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bettingOf, type RawBetting } from '@/app/admin/bettingFacts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
const { default: RequestBetting } = await import('@/app/admin/RequestBetting');

// Made-up amounts and days.
const paper = (at: string, php: number | null, days: Array<{ d: string; php: number }>, more: object = {}) => ({
   src: 'paper',
   at,
   php,
   open: 0,
   names: [],
   type: 'bank_statement',
   days,
   ...more
});
const raw: RawBetting = {
   limit: 1000,
   repaid: 2,
   whose: null,
   papers: [
      paper('2026-11-30T05:00:00Z', 700, [
         { d: '2026-11-20', php: 300 },
         { d: '2026-11-21', php: 250 }
      ]),
      paper('2026-11-30T04:00:00Z', 600, [
         { d: '2026-11-08', php: 300 },
         { d: '2026-11-20', php: 300 }
      ])
   ]
};

describe('the betting a request waits for', () => {
   it('a day in two papers counts once; what has no day is said apart', () => {
      const b = bettingOf(raw);
      expect([b.biggest, b.daySum, b.undated, b.days.map((x) => x.d)]).toEqual([700, 850, 150, ['2026-11-08', '2026-11-20', '2026-11-21']]);
   });
   it('an amount nobody could read is never nothing', () => {
      const b = bettingOf({ limit: null, repaid: 0, whose: null, papers: [paper('2026-11-30T05:00:00Z', null, [], { open: 2 })] });
      expect([b.biggest, b.open, b.limit]).toEqual([0, 2, 1000]);
   });
});

describe('the box', () => {
   let unmount = () => {};
   afterEach(() => unmount());
   const show = async (answer: unknown) => {
      rpc.mockReset().mockResolvedValue(answer);
      const host = document.createElement('div');
      const root = createRoot(host);
      unmount = () => act(() => root.unmount());
      await act(async () => root.render(createElement(MemoryRouter, null, createElement(RequestBetting, { userId: 'u1', name: 'Ana' }))));
      return host;
   };
   it('says how much, on which days, in which papers, and that they paid us back', async () => {
      const text = (await show({ data: raw, error: null })).textContent ?? '';
      for (const words of ['₱850', 'on 3 days, Nov 8 to Nov 21', 'Most in one paper: ₱700, under ₱1,000 is a little', 'Up to ₱150 more has no day on it', 'Paid us back 2 times', 'Bank history, sent Nov 30'])
         expect(text).toContain(words);
      expect(text).not.toContain('are over');
   });
   it('together over the line while no single paper is: says so', async () => {
      const more = { ...raw, papers: [...raw.papers!, paper('2026-11-29T04:00:00Z', 400, [{ d: '2026-11-25', php: 400 }])] };
      expect((await show({ data: more, error: null })).textContent).toContain('All their papers together are over ₱1,000');
   });
   it('not loaded is never "no betting"', async () => {
      const host = await show({ data: null, error: { message: 'timeout' } });
      expect(host.textContent).toContain('Could not load the betting');
      expect(host.textContent).not.toContain('No paper shows betting');
   });
});

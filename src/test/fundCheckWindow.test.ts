import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FundCheck from '@/components/funding/FundCheck';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// What the Fund window says about a good borrower the team let through without papers. Made-up person.
const risk = {
   stage: 'pre_fund' as const,
   verdict: 'careful' as const,
   rule_verdict: 'go' as const,
   at: '2026-12-01T00:00:00Z',
   ai: { verdict: 'careful', summary: 'The AI wrote this.', worries: ['5 devices and a subnet cluster alert'] },
   checks: [
      { key: 'device', title: 'Phone & internet', status: 'ok' as const, lines: [] },
      { key: 'income', title: 'Proof of income (AI history)', status: 'none' as const, lines: ['no papers needed for this loan'] }
   ]
};
const review = {
   tier_suggested: null,
   repay_chance: 68,
   verdict: 'careful',
   summary: 'Old read.',
   reasons: [],
   flags: ['Open loan of $35'],
   at: '2026-12-01'
};
const input = (limit: number) => ({
   limit_usd: limit,
   tier: { group: 'g2' },
   loan_history: { funded: 3, repaid_on_time: 3, repaid_late: 0 }
});
const tiers = [{ id: 'g2', name: 'Starter', cap: 25, band: '' }];

describe('Fund window: what it says about them', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      box = document.createElement('div');
      root = createRoot(box);
   });
   afterEach(() => act(() => root.unmount()));
   const show = (over: Record<string, unknown> = {}, limit = 40, props: Record<string, unknown> = {}) =>
      act(() =>
         root.render(
            createElement(FundCheck, {
               risk,
               links: [],
               linksFailed: false,
               read: {
                  panel: { input: input(limit), tiers, review: { ...review, ...over } },
                  asking: false,
                  askError: null,
                  ask: vi.fn(),
                  reload: vi.fn(),
                  ...(props.read as object)
               },
               userId: 'u1',
               compact: false,
               rerunning: false,
               onRerun: vi.fn(),
               ...(props.window as object)
            } as never)
         )
      );

   it('an AI worry is no warning: green, with the facts', () => {
      show();
      expect(box.textContent).toContain('Looks good');
      expect(box.textContent).toContain('3 loans paid on time');
      expect(box.textContent).toContain('No papers needed for this loan');
      expect(box.textContent).not.toMatch(/subnet|Open loan|The AI wrote this/);
      const details = [...box.querySelectorAll('button')].find((b) => b.textContent?.includes('Everything we checked'));
      act(() => details?.click());
      expect(box.textContent).toContain('subnet');
   });

   it('an old AI read is not shown while the new one is made, and its chance not even when that fails', () => {
      show({ stale: true });
      expect(box.textContent).toContain('AI is reading them again');
      expect(box.textContent).not.toContain('68%');
      show({ stale: true }, 40, { read: { askError: 'down' } });
      expect(box.textContent).not.toContain('68%');
      expect(box.textContent).toContain('last saved read');
      show();
      expect(box.textContent).toContain('68%');
   });

   it('"can grow to" only when it is more than they have', () => {
      show();
      expect(box.textContent).not.toContain('can grow to');
      show({}, 20);
      expect(box.textContent).toContain('Limit $20, can grow to $25');
   });

   it('without our own checks it is never green', () => {
      show({ verdict: 'lend' }, 40, { window: { risk: null } });
      expect(box.textContent).toContain('Not fully checked');
   });
});

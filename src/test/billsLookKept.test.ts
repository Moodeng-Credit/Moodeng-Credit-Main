// @vitest-environment jsdom
import { createElement } from 'react';
import { act } from 'react';

import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Money → Bills in the bento look: what must not get lost. The warning about paying from our own money and the
// one about paying twice stay on the page without a tap; the pay button still asks first and pays the ticked bills.
// Made-up people and round amounts only.

const WALLET = '0x1111111111111111111111111111111111111111';
const due = {
   today: '2026-11-30',
   cover_after_days: 7,
   affiliates: [
      {
         user_id: 'u-partner',
         username: 'samplepartner',
         display_name: 'Sample Partner',
         wallet_address: '0x2222222222222222222222222222222222222222',
         ahead: 0,
         owed: 5,
         items: [{ source: 'code', id: 'i1', amount: 5, label: 'Sample friend', created_at: '2026-11-01T00:00:00Z', pay_on: '2026-11-20' }]
      }
   ],
   lender_covers: [],
   vault_loans: [
      {
         id: 'v-unpaid',
         tracking_id: 'LOAN-SAMPLE-1',
         loan_amount: 20,
         total_repayment_amount: 23,
         repaid_amount: 0,
         due_date: '2026-11-20T00:00:00Z',
         lender_wallet: WALLET
      }
   ]
};

const payBills = vi.fn();
const markPayoutsPaid = vi.fn();

vi.mock('wagmi', () => ({ useAccount: () => ({ address: WALLET }) }));
vi.mock('@rainbow-me/rainbowkit', () => ({ useConnectModal: () => ({ openConnectModal: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: vi.fn(async () => ({ data: due, error: null })) })
}));
vi.mock('@/lib/web3/bitrepoVault', () => ({
   readVaultLoan: vi.fn(async () => ({
      principal: 20_000_000n,
      interest: 0n,
      dueDate: 0,
      pastDue: true,
      totalDueLeft: 23_000_000n,
      payoff: 23_000_000n
   })),
   readVaultStatus: vi.fn(async () => ({ canDraw: true }))
}));
vi.mock('@/lib/web3/payBills', () => ({
   payBills: (...args: unknown[]) => payBills(...args),
   usdcBalanceOf: vi.fn(async () => 500_000_000n)
}));
vi.mock('@/app/admin/affiliatePayouts', () => ({ markPayoutsPaid: (...args: unknown[]) => markPayoutsPaid(...args) }));
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: vi.fn() }));

describe('Bills, what must not get lost', () => {
   let container: HTMLDivElement;
   beforeEach(() => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      payBills.mockReset();
      markPayoutsPaid.mockReset();
   });
   afterEach(() => {
      container.remove();
      vi.restoreAllMocks();
   });

   const settle = async () => {
      for (let i = 0; i < 6; i += 1) {
         await act(async () => {
            await new Promise((r) => setTimeout(r, 0));
         });
      }
   };
   const open = async () => {
      const { default: BillsSection } = await import('@/app/admin/BillsSection');
      const root = createRoot(container);
      await act(async () => {
         root.render(createElement(MemoryRouter, null, createElement(BillsSection)));
      });
      await settle();
      return root;
   };
   const payButton = () => [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Pay $'));

   it('names who is paid, and says without a tap that an unpaid vault loan comes from our own money', { timeout: 20000 }, async () => {
      const root = await open();
      const text = container.textContent ?? '';
      expect(text).toContain('Sample Partner');
      expect(text).toContain('Paying covers it from our own money.');
      // The one that would cost our own money is not ticked by itself; the partner's payout is.
      const ticks = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      expect(ticks).toHaveLength(2);
      expect(ticks.filter((t) => t.checked)).toHaveLength(1);
      expect(payButton()?.textContent).toContain('$5.00');
      act(() => root.unmount());
   });

   it('asks first, pays only the ticked bills, and warns not to pay again when saving it fails', { timeout: 20000 }, async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      payBills.mockResolvedValue({ 'affiliate:u-partner': '0xfeed' });
      markPayoutsPaid.mockRejectedValue(new Error('could not save'));
      const root = await open();
      await act(async () => {
         payButton()?.click();
      });
      await settle();
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(String(confirm.mock.calls[0][0])).toContain('Pay $5.00 USDC on Base');
      expect(payBills).toHaveBeenCalledTimes(1);
      const sent = payBills.mock.calls[0][1] as Array<{ kind: string }>;
      expect(sent.map((b) => b.kind)).toEqual(['affiliate']);
      const warning = container.querySelector('[data-testid="bills-unrecorded"]');
      expect(warning?.textContent).toContain('Don’t pay again');
      act(() => root.unmount());
   });

   it('pays nothing when the question is answered with no', { timeout: 20000 }, async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const root = await open();
      await act(async () => {
         payButton()?.click();
      });
      await settle();
      expect(payBills).not.toHaveBeenCalled();
      act(() => root.unmount());
   });
});

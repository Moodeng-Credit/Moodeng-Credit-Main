import { describe, expect, it } from 'vitest';

import { type BillsDue, billsTotal, buildBills, usdcBase, vaultToPassOn } from '@/lib/bills';
import type { VaultLoan } from '@/lib/web3/bitrepoVault';

import { buildBillsText, passOn } from '../../supabase/functions/_shared/billsDigest';

const vault = (over: Partial<VaultLoan>): VaultLoan => ({
   principal: 15_000_000n,
   interest: 100_000n,
   dueDate: 0,
   pastDue: false,
   totalDueLeft: 17_000_000n,
   payoff: 17_000_000n,
   ...over
});

const base: BillsDue = {
   today: '2026-11-30',
   cover_after_days: 7,
   affiliates: [],
   lender_covers: [],
   vault_loans: []
};

const vaultRow = (id: string, repaid: number, total = 17) => ({
   id,
   tracking_id: null,
   loan_amount: 15,
   total_repayment_amount: total,
   repaid_amount: repaid,
   due_date: '2026-11-21T00:00:00Z',
   lender_wallet: '0x0000000000000000000000000000000000000001'
});

describe('vaultToPassOn', () => {
   it('passes on what the borrower paid us when the vault has had nothing', () => {
      expect(vaultToPassOn({ repaid_amount: 17, total_repayment_amount: 17 }, vault({}))).toBe(17_000_000n);
   });
   it('is 0 when the borrower has not paid', () => {
      expect(vaultToPassOn({ repaid_amount: 0, total_repayment_amount: 17 }, vault({}))).toBe(0n);
   });
   it('subtracts what the vault already took', () => {
      expect(
         vaultToPassOn({ repaid_amount: 17, total_repayment_amount: 17 }, vault({ totalDueLeft: 7_000_000n, payoff: 7_000_000n }))
      ).toBe(7_000_000n);
   });
   it('matches the Deno copy used by the Sunday ping', () => {
      const v = vault({ totalDueLeft: 12_000_000n, payoff: 12_000_000n });
      expect(passOn({ repaid_amount: 17, total_repayment_amount: 17 }, v)).toBe(
         vaultToPassOn({ repaid_amount: 17, total_repayment_amount: 17 }, v)
      );
   });
});

describe('buildBills', () => {
   it('ticks overdue vault loans, leaves early repaid and borrower-unpaid late ones unticked', () => {
      const data = { ...base, vault_loans: [vaultRow('late', 17), vaultRow('early', 17), vaultRow('unpaid', 0), vaultRow('settled', 17)] };
      const bills = buildBills(data, {
         late: vault({ pastDue: true }),
         early: vault({}),
         unpaid: vault({ pastDue: true }),
         settled: vault({ principal: 0n, interest: 0n, totalDueLeft: 0n, payoff: 0n })
      });
      const by = Object.fromEntries(bills.map((b) => [b.key, b]));
      expect(by['vault:late'].due).toBe(true);
      expect(by['vault:late'].amount).toBe(17_000_000n);
      expect(by['vault:early'].due).toBe(false);
      expect(by['vault:unpaid'].due).toBe(false);
      expect(by['vault:settled']).toBeUndefined();
      expect(bills[0].key).toBe('vault:late');
   });

   it('blocks affiliates with no wallet or money paid ahead', () => {
      const aff = (user_id: string, wallet: string | null, ahead: number) => ({
         user_id,
         username: user_id,
         display_name: null,
         wallet_address: wallet,
         ahead,
         owed: 10,
         items: [
            {
               source: 'code' as const,
               id: `${user_id}-1`,
               amount: 10,
               label: 'CODE: a friend funded',
               created_at: '',
               pay_on: '2026-11-30'
            }
         ]
      });
      const bills = buildBills(
         {
            ...base,
            affiliates: [
               aff('ok', '0x0000000000000000000000000000000000000002', 0),
               aff('nowallet', null, 0),
               aff('ahead', '0x0000000000000000000000000000000000000003', 5)
            ]
         },
         {}
      );
      const by = Object.fromEntries(bills.map((b) => [b.key, b]));
      expect(by['affiliate:ok'].due).toBe(true);
      expect(by['affiliate:nowallet'].blocked).toMatch(/wallet/);
      expect(by['affiliate:ahead'].blocked).toMatch(/paid ahead/);
      expect(billsTotal(bills.filter((b) => b.due && !b.blocked))).toBe(usdcBase(10));
   });

   it('pays a late lender what the borrower still owes, to the lender wallet', () => {
      const bills = buildBills(
         {
            ...base,
            lender_covers: [
               {
                  loan_id: 'loan-1',
                  tracking_id: null,
                  lender_user_id: 'lender-1',
                  lender_username: 'sample_lender',
                  lender_name: null,
                  lender_wallet: '0x0000000000000000000000000000000000000004',
                  owed: 20,
                  loan_amount: 15,
                  total_repayment_amount: 20,
                  due_date: '2026-11-20',
                  days_late: 10
               }
            ]
         },
         {}
      );
      expect(bills).toHaveLength(1);
      expect(bills[0].amount).toBe(20_000_000n);
      expect(bills[0].to).toBe('0x0000000000000000000000000000000000000004');
      expect(bills[0].due).toBe(true);
   });
});

describe('buildBillsText', () => {
   it('is null when nothing is due', () => {
      expect(buildBillsText(base, {})).toBeNull();
   });
   it('totals vault, affiliates and lenders', () => {
      const text = buildBillsText(
         {
            ...base,
            vault_loans: [vaultRow('late', 17), vaultRow('early', 17)],
            affiliates: [{ username: 'sample_aff', display_name: null, wallet_address: '0x1', ahead: 0, owed: 60, items: [1, 2] }],
            lender_covers: [
               { lender_username: 'sample_lender', lender_name: null, owed: 20, days_late: 7, tracking_id: null, loan_id: 'x' }
            ]
         },
         { late: vault({ pastDue: true }), early: vault({}) }
      );
      expect(text).toContain('Bills due this week: $97.00');
      expect(text).toContain('BitRepo vault: $17.00');
      expect(text).toContain('@sample_aff: $60.00');
      expect(text).toContain('@sample_lender: $20.00');
      expect(text).toContain('$17.00 repaid early');
   });
});

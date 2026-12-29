import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { repaySenderIsProven, trustedVault } from '../../supabase/functions/_shared/repaySender';
import { VAULT_ADDRESS } from '../../supabase/functions/_shared/vaultWatch';

const PAYOUT = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';

describe('which vault may prove a repayment', () => {
   it('takes our real vault in any letter case', () => {
      expect(trustedVault(VAULT_ADDRESS)).toBe(VAULT_ADDRESS.toLowerCase());
      expect(trustedVault(VAULT_ADDRESS.toLowerCase())).toBe(VAULT_ADDRESS.toLowerCase());
   });

   it('refuses any other address on the loan row, and none', () => {
      for (const stored of [OTHER, '', null, undefined, `${VAULT_ADDRESS}0`]) expect(trustedVault(stored)).toBeNull();
   });
});

describe('whose payment is it', () => {
   it('is proven from the wallet the loan was paid out to, in any letter case', () => {
      expect(repaySenderIsProven({ viaVault: false, from: PAYOUT, payoutWallet: PAYOUT.toUpperCase().replace('0X', '0x') })).toBe(true);
   });

   it('is proven by the vault event that names the loan, whoever paid', () => {
      expect(repaySenderIsProven({ viaVault: true, from: OTHER, payoutWallet: PAYOUT })).toBe(true);
   });

   it('is not proven from another wallet, or when the loan has no payout wallet', () => {
      expect(repaySenderIsProven({ viaVault: false, from: OTHER, payoutWallet: PAYOUT })).toBe(false);
      expect(repaySenderIsProven({ viaVault: false, from: '', payoutWallet: '' })).toBe(false);
      expect(repaySenderIsProven({ viaVault: false, from: OTHER, payoutWallet: null })).toBe(false);
   });
});

describe('confirm-loan-payment uses both rules', () => {
   const source = readFileSync('supabase/functions/confirm-loan-payment/index.ts', 'utf8');

   it('never hands the stored vault address to the event check', () => {
      expect(source).toContain('findVaultRepay(hash, vault, loan.id');
      expect(source).not.toMatch(/findVaultRepay\(hash, loan\.vault_address/);
   });

   it('holds on the proven sender, not on wallets the borrower typed in', () => {
      expect(source).toContain('!presentedAdminToken && (isUnclear || !senderIsProven)');
      expect(source).not.toMatch(/!presentedAdminToken && \(?[^)]*!senderIsKnown/);
   });
});

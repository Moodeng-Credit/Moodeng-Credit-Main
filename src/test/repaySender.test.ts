import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { fundingIsAboveRequest, isOwnFundingRecord, isVault, lenderSender, repaySenderIsProven, trustedVault } from '../../supabase/functions/_shared/repaySender';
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

describe('whose wallet sent a funding', () => {
   const sent = (from: string, callerFundedFromIt = false, othersFundedFromIt = false) =>
      lenderSender({ from, payoutWallet: PAYOUT, callerFundedFromIt, othersFundedFromIt });

   it('knows the vault and the payout wallet, whatever the history says', () => {
      expect(isVault(VAULT_ADDRESS.toLowerCase())).toBe(true);
      expect(isVault(OTHER)).toBe(false);
      expect(sent(PAYOUT, true)).toBe('borrower');
   });

   it('takes a new wallet and a wallet two lenders share', () => {
      expect(sent(OTHER)).toBe('new');
      expect(sent(OTHER, true)).toBe('caller');
      expect(sent(OTHER, true, true)).toBe('caller');
   });

   it('names a wallet only other lenders funded from', () => {
      expect(sent(OTHER, false, true)).toBe('other_lender');
   });
});

describe('a funding recorded a second time by the same admin', () => {
   const vault = VAULT_ADDRESS.toLowerCase();
   const own = (p: Partial<Parameters<typeof isOwnFundingRecord>[0]>) =>
      isOwnFundingRecord({ fundingMethod: 'credit_line', callerId: 'admin', lenderUserId: 'admin', vaultAddress: VAULT_ADDRESS, vault, ...p });

   it('a vault draw needs this admin as the lender and the vault on the loan', () => {
      expect(own({})).toBe(true);
      expect(own({ lenderUserId: 'somebody' })).toBe(false);
      expect(own({ lenderUserId: null })).toBe(false);
      expect(own({ vaultAddress: null })).toBe(false);
   });

   it('the other two ways save no lender at first', () => {
      for (const fundingMethod of ['direct', 'smart_contract'] as const) {
         expect(own({ fundingMethod, lenderUserId: null, vaultAddress: null })).toBe(true);
         expect(own({ fundingMethod, lenderUserId: 'somebody', vaultAddress: null })).toBe(false);
      }
   });
});

describe('a payment a closed loan cannot take', () => {
   const source = readFileSync('supabase/functions/confirm-loan-payment/index.ts', 'utf8');

   it('is refused for every action when the vault sent it, before anything else is looked at', () => {
      const refusal = source.indexOf('if (isVault(transfer.from))');
      expect(refusal).toBeGreaterThan(0);
      expect(refusal).toBeLessThan(source.indexOf('const sentBy ='));
      expect(refusal).toBeLessThan(source.indexOf('if (closedReason) return'));
   });

   it('is never spent: only record_loan_payment spends', () => {
      expect(source).not.toMatch(/from\('used_payment_hashes'\)\s*\.insert/);
   });

   it('waits for the team when a first funding went to a wallet that loans are repaid into', () => {
      expect(source).toContain("sentBy === 'new' && (await receivesRepayments(admin, expectedRecipient))");
      expect(source.indexOf('if (heldBecause && !presentedAdminToken)')).toBeLessThan(source.indexOf("rpc('record_loan_payment'"));
   });

   it('keeps the words the app stops retrying on', () => {
      expect(source).toContain('Contact support for a refund.` }, 409)');
   });
});

describe('the refund email', () => {
   it('escapes the text before it becomes HTML', () => {
      const source = readFileSync('supabase/functions/admin-refund-loan/index.ts', 'utf8');
      const html = source.slice(source.indexOf('const emailHtml'), source.indexOf('await sendEmail('));
      expect(html).toContain("escapeHtml(lender.username ?? 'there')");
      expect(html).toContain('escapeHtml(bodyText).replace');
      expect(html.match(/\$\{/g)).toHaveLength(2);
   });
});

describe('a funding above the request', () => {
   const usdc = (amount: number) => BigInt(Math.round(amount * 1e6));

   it('is not one when the amount is the request, or a cent off', () => {
      expect(fundingIsAboveRequest(usdc(25), usdc(25))).toBe(false);
      expect(fundingIsAboveRequest(usdc(25.01), usdc(25))).toBe(false);
   });

   it('is one from more than a cent above', () => {
      expect(fundingIsAboveRequest(usdc(25.02), usdc(25))).toBe(true);
      expect(fundingIsAboveRequest(usdc(25), usdc(0.01))).toBe(true);
   });

   it('is how the function decides to hold a funding', () => {
      const source = readFileSync('supabase/functions/confirm-loan-payment/index.ts', 'utf8');
      expect(source).toContain("action === 'fund' && fundingIsAboveRequest(transfer.micros, requiredMicros)");
   });
});

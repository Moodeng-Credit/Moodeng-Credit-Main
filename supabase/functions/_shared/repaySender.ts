// Which proof counts when a borrower says "this transaction is my repayment", and when a lender says "this one is
// my funding" (confirm-loan-payment).
// Pure (no Deno.* or npm: imports) so vitest covers it.
import { VAULT_ADDRESS } from './vaultWatch.ts';

const same = (a: string | null | undefined, b: string | null | undefined): boolean => {
   const left = (a ?? '').trim().toLowerCase();
   return left !== '' && left === (b ?? '').trim().toLowerCase();
};

/**
 * The vault whose Repaid event may prove a repayment: our real one, or null. The address on the loan row is only a
 * label. A contract at any other address can emit a Repaid event without a single dollar moving.
 */
export const trustedVault = (stored: string | null | undefined): string | null => (same(stored, VAULT_ADDRESS) ? VAULT_ADDRESS.toLowerCase() : null);

/**
 * True when the payment is proven to be this borrower's. Two things prove it: the vault's event names this loan, or
 * the money came from the wallet THIS loan was paid out to (it cannot change after the request is made). A profile
 * wallet, an earlier request's wallet or the wallet log do not: the borrower can type any address into those.
 */
export const repaySenderIsProven = (p: { viaVault: boolean; from: string; payoutWallet: string | null | undefined }): boolean =>
   p.viaVault || same(p.from, p.payoutWallet);

/** Did BitRepo's vault send it? No person's payment does: a draw is recorded from admin only. */
export const isVault = (from: string): boolean => same(from, VAULT_ADDRESS);

/**
 * Whose wallet sent a funding payment (or returned interest), as far as earlier funded loans tell:
 *   'borrower'      the wallet the loan pays out to: not a lender's money
 *   'caller'        the person confirming it has funded from this wallet before (others may have too: shared wallets)
 *   'other_lender'  only other lenders have funded from it: the team looks first
 *   'new'           no loan was funded from it yet: a new lender, a new wallet, an exchange. Recorded as always
 */
export type LenderSender = 'borrower' | 'caller' | 'other_lender' | 'new';
export const lenderSender = (p: {
   from: string;
   payoutWallet: string | null | undefined;
   callerFundedFromIt: boolean;
   othersFundedFromIt: boolean;
}): LenderSender => {
   if (same(p.from, p.payoutWallet)) return 'borrower';
   if (p.callerFundedFromIt) return 'caller';
   return p.othersFundedFromIt ? 'other_lender' : 'new';
};

/** One cent, in millionths of a USDC: rounding of the amount on the way. */
const FUNDING_SLACK_MICROS = 10_000n;
/**
 * Was more sent than the request asks for? A lender sends the amount of the request, so more than a cent above it
 * means the request changed after the money left. Less than the request is refused before this is asked.
 */
export const fundingIsAboveRequest = (sentMicros: bigint, askedMicros: bigint): boolean => sentMicros > askedMicros + FUNDING_SLACK_MICROS;

/**
 * Is the saved loan the funding this admin is recording again (admin-fund-loan, a retry after a lost answer)? A vault
 * draw is saved with the admin as the lender and the vault's address. The other two ways save no lender at first.
 */
export const isOwnFundingRecord = (p: {
   fundingMethod: 'direct' | 'smart_contract' | 'credit_line';
   callerId: string;
   lenderUserId: string | null | undefined;
   vaultAddress: string | null | undefined;
   vault: string;
}): boolean =>
   p.fundingMethod === 'credit_line' ? p.lenderUserId === p.callerId && same(p.vaultAddress, p.vault) : !p.lenderUserId || p.lenderUserId === p.callerId;

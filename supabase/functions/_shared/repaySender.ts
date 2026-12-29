// Which proof counts when a borrower says "this transaction is my repayment" (confirm-loan-payment).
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
